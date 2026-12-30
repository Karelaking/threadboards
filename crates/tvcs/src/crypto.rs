use std::fs;
use std::io::Cursor;
use std::path::Path;

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use hkdf::Hkdf;
use sha2::Sha256;

use crate::error::{TvcsError, TvcsResult};

const ENVELOPE_MAGIC: &[u8; 4] = b"TVCS";
const ENVELOPE_VERSION: u8 = 1;
const FLAG_ZSTD: u8 = 0b0000_0001;
const FLAG_ENCRYPTED: u8 = 0b0000_0010;
const NONCE_LEN: usize = 12;
const KEY_LEN: usize = 32;
const HKDF_INFO: &[u8] = b"ThreadboardTvcsObjectKey:v1";

/// Computes a 256-bit BLAKE3 hex hash for content addressing.
pub fn blake3_hex(data: &[u8]) -> String {
    blake3::hash(data).to_hex().to_string()
}

/// Validates that a hash string is a 64-character lowercase hex digest.
pub fn is_valid_hash(hash: &str) -> bool {
    hash.len() == 64
        && hash
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// Per-store symmetric encryption key derived with HKDF-SHA256.
#[derive(Clone)]
pub struct StoreCipher {
    derived_key: [u8; KEY_LEN],
}

impl StoreCipher {
    /// Loads the existing 32-byte key from `key_path` or creates a new random one.
    pub fn load_or_create(key_path: &Path, salt: &[u8]) -> TvcsResult<Self> {
        let secret = if key_path.exists() {
            let raw = fs::read_to_string(key_path)?;
            let decoded = hex::decode(raw.trim())
                .map_err(|e| TvcsError::Crypto(format!("Invalid key hex: {e}")))?;
            if decoded.len() != KEY_LEN {
                return Err(TvcsError::Crypto("Key file must be 32 bytes".into()));
            }
            let mut key = [0u8; KEY_LEN];
            key.copy_from_slice(&decoded);
            key
        } else {
            let mut key = [0u8; KEY_LEN];
            getrandom::getrandom(&mut key)
                .map_err(|e| TvcsError::Crypto(format!("RNG failure: {e}")))?;
            if let Some(parent) = key_path.parent() {
                fs::create_dir_all(parent)?;
            }
            let tmp = key_path.with_extension("key.tmp");
            fs::write(&tmp, hex::encode(key))?;
            fs::rename(&tmp, key_path)?;
            key
        };

        Self::from_secret(&secret, salt)
    }

    pub fn from_secret(secret: &[u8; KEY_LEN], salt: &[u8]) -> TvcsResult<Self> {
        let hk = Hkdf::<Sha256>::new(Some(salt), secret);
        let mut derived_key = [0u8; KEY_LEN];
        hk.expand(HKDF_INFO, &mut derived_key)
            .map_err(|_| TvcsError::Crypto("HKDF expansion failed".into()))?;
        Ok(Self { derived_key })
    }

    fn encrypt(&self, plaintext: &[u8]) -> TvcsResult<([u8; NONCE_LEN], Vec<u8>)> {
        let mut nonce_bytes = [0u8; NONCE_LEN];
        getrandom::getrandom(&mut nonce_bytes)
            .map_err(|e| TvcsError::Crypto(format!("RNG failure: {e}")))?;
        let cipher = Aes256Gcm::new_from_slice(&self.derived_key)
            .map_err(|_| TvcsError::Crypto("Invalid derived key length".into()))?;
        let ciphertext = cipher
            .encrypt(Nonce::from_slice(&nonce_bytes), plaintext)
            .map_err(|_| TvcsError::Crypto("AES-GCM encryption failed".into()))?;
        Ok((nonce_bytes, ciphertext))
    }

    fn decrypt(&self, nonce_bytes: &[u8], ciphertext: &[u8]) -> TvcsResult<Vec<u8>> {
        let cipher = Aes256Gcm::new_from_slice(&self.derived_key)
            .map_err(|_| TvcsError::Crypto("Invalid derived key length".into()))?;
        cipher
            .decrypt(Nonce::from_slice(nonce_bytes), ciphertext)
            .map_err(|_| TvcsError::Crypto("AES-GCM decryption failed".into()))
    }
}

/// Encodes a typed object into the `TVCS` envelope format:
/// `[magic:4][version:1][flags:1][kind:1][optional nonce:12][payload...]`.
pub fn encode_envelope(
    kind: u8,
    raw: &[u8],
    zstd_level: i32,
    cipher: Option<&StoreCipher>,
) -> TvcsResult<Vec<u8>> {
    let mut flags: u8 = 0;
    let compressed = zstd::stream::encode_all(Cursor::new(raw), zstd_level)
        .map_err(|e| TvcsError::Compression(e.to_string()))?;

    let body: &[u8] = if compressed.len() < raw.len() {
        flags |= FLAG_ZSTD;
        &compressed
    } else {
        raw
    };

    let mut out = Vec::with_capacity(7 + NONCE_LEN + body.len() + 16);
    out.extend_from_slice(ENVELOPE_MAGIC);
    out.push(ENVELOPE_VERSION);

    if let Some(c) = cipher {
        flags |= FLAG_ENCRYPTED;
        let (nonce, ciphertext) = c.encrypt(body)?;
        out.push(flags);
        out.push(kind);
        out.extend_from_slice(&nonce);
        out.extend_from_slice(&ciphertext);
    } else {
        out.push(flags);
        out.push(kind);
        out.extend_from_slice(body);
    }

    Ok(out)
}

/// Decodes and verifies a `TVCS` envelope, returning `(kind, raw_plaintext)`.
pub fn decode_envelope(envelope: &[u8], cipher: Option<&StoreCipher>) -> TvcsResult<(u8, Vec<u8>)> {
    if envelope.len() < 7 {
        return Err(TvcsError::InvalidEnvelope("Envelope too short".into()));
    }
    if &envelope[0..4] != ENVELOPE_MAGIC {
        return Err(TvcsError::InvalidEnvelope("Bad magic header".into()));
    }
    if envelope[4] != ENVELOPE_VERSION {
        return Err(TvcsError::InvalidEnvelope(format!(
            "Unsupported envelope version: {}",
            envelope[4]
        )));
    }

    let flags = envelope[5];
    let kind = envelope[6];
    let compressed = (flags & FLAG_ZSTD) != 0;
    let encrypted = (flags & FLAG_ENCRYPTED) != 0;

    let body = if encrypted {
        if envelope.len() < 7 + NONCE_LEN + 16 {
            return Err(TvcsError::InvalidEnvelope(
                "Truncated encrypted envelope".into(),
            ));
        }
        let c = cipher.ok_or_else(|| {
            TvcsError::Crypto("Object is encrypted but no encryption key was provided".into())
        })?;
        let nonce = &envelope[7..7 + NONCE_LEN];
        let ciphertext = &envelope[7 + NONCE_LEN..];
        c.decrypt(nonce, ciphertext)?
    } else {
        envelope[7..].to_vec()
    };

    let plaintext = if compressed {
        zstd::stream::decode_all(Cursor::new(body))
            .map_err(|e| TvcsError::Compression(e.to_string()))?
    } else {
        body
    };

    Ok((kind, plaintext))
}
