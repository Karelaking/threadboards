//! Native Rust LAN device-to-device vault sync engine.
//!
//! Architecture:
//! - Zero-config LAN discovery via `mdns-sd` (`_threadboard._tcp.local.`), advertising
//!   only a truncated BLAKE3 hash of `vault_id` (no plaintext vault names or secrets).
//! - One-time pairing via either a 6-digit PIN (5-attempt lockout, 5-min TTL) or a
//!   compact QR code carrying a 256-bit ephemeral secret (`TB2:...`).
//! - Per-peer 256-bit shared key persisted inside `app_data_dir/lan-sync/state.json`
//!   (outside the vault folder, never synced or committed to git).
//! - Every TCP session runs a mutual HMAC-SHA256 challenge-response handshake, derives
//!   directional AES-256-GCM session keys via HKDF-SHA256, and exchanges Zstd-compressed
//!   frames protected by strictly monotonic 64-bit sequence nonces (replay/tamper-proof).
//! - 3-way BLAKE3 delta sync reusing `tvcs` atomic writes & safety snapshots.
//!   Concurrent edits to the same file always produce a conflict copy so user data is
//!   never silently overwritten or lost.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::{Cursor, Read, Write};
use std::net::{IpAddr, SocketAddr, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use hkdf::Hkdf;
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use tauri::async_runtime::JoinHandle;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Notify;
use tvcs::crypto::blake3_hex;
use tvcs::fs_ops::{
    resolve_safe_path, validate_rel_path, vault_delete_entry, vault_write_file, VaultWriteOptions,
};

type HmacSha256 = Hmac<Sha256>;

const PROTOCOL_VERSION: u8 = 2;
const DISCOVERY_UDP_PORT: u16 = 47891;
const DISCOVERY_INTERVAL_MS: u64 = 3_000;
const DISCOVERY_TTL_MS: u64 = 20_000;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
const MDNS_SERVICE_TYPE: &str = "_threadboard._tcp.local.";
const HKDF_SESSION_INFO: &[u8] = b"threadboard-lan-sync-session-v2";
const HKDF_PAIR_PIN_INFO: &[u8] = b"threadboard-lan-sync-pin-v2";
const MAX_FRAME_BYTES: usize = 32 * 1024 * 1024;
const MAX_FILE_BYTES: u64 = 25 * 1024 * 1024;
const MAX_CONFLICTS_REPORTED: usize = 30;
const MAX_PEERS: usize = 16;
const PAIRING_TTL_MS: u64 = 5 * 60 * 1000;
const PAIRING_MAX_ATTEMPTS: u8 = 5;
const SYNC_INTERVAL_SECS: u64 = 15;
const IO_TIMEOUT_SECS: u64 = 20;
const FLAG_ZSTD: u8 = 1;
const SKIP_DIRS: &[&str] = &[".threadboard", ".modus", ".git", "node_modules", "target"];

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn now_iso() -> String {
    // Compact UTC-ish numeric ISO timestamp without adding a chrono dependency.
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    format_unix_iso(secs)
}

fn format_unix_iso(secs: u64) -> String {
    // Civil date conversion (Howard Hinnant's algorithm).
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    let hour = rem / 3_600;
    let min = (rem % 3_600) / 60;
    let sec = rem % 60;

    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let mut y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    if m <= 2 {
        y += 1;
    }
    format!("{y:04}-{m:02}-{d:02}T{hour:02}:{min:02}:{sec:02}Z")
}

fn random_bytes<const N: usize>() -> Result<[u8; N], String> {
    let mut out = [0u8; N];
    getrandom::getrandom(&mut out).map_err(|e| format!("RNG failure: {e}"))?;
    Ok(out)
}

fn random_pin() -> Result<String, String> {
    let mut raw = [0u8; 4];
    getrandom::getrandom(&mut raw).map_err(|e| format!("RNG failure: {e}"))?;
    let val = u32::from_be_bytes(raw) % 1_000_000;
    Ok(format!("{val:06}"))
}

fn vault_hash(vault_id: &str) -> String {
    let mut input = Vec::with_capacity(18 + vault_id.len());
    input.extend_from_slice(b"threadboard-vault:");
    input.extend_from_slice(vault_id.as_bytes());
    let hex = blake3_hex(&input);
    hex[..32].to_string()
}

fn device_fingerprint(device_id: &str) -> String {
    let hex = blake3_hex(device_id.as_bytes());
    hex[..16].to_string()
}

fn default_device_name() -> String {
    for key in ["COMPUTERNAME", "HOSTNAME", "HOST"] {
        if let Ok(val) = std::env::var(key) {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                return trimmed.chars().take(48).collect();
            }
        }
    }
    if cfg!(target_os = "windows") {
        "Windows PC".to_string()
    } else if cfg!(target_os = "macos") {
        "Mac".to_string()
    } else if cfg!(target_os = "android") {
        "Android device".to_string()
    } else if cfg!(target_os = "ios") {
        "iPhone / iPad".to_string()
    } else {
        "Linux PC".to_string()
    }
}

/// Detects the primary outbound LAN IPv4 address using a zero-packet UDP connect.
fn detect_local_ip() -> IpAddr {
    for target in ["192.0.2.1:80", "10.255.255.1:80", "8.8.8.8:80"] {
        if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
            if sock.connect(target).is_ok() {
                if let Ok(local) = sock.local_addr() {
                    let ip = local.ip();
                    if !ip.is_unspecified() && !ip.is_loopback() {
                        return ip;
                    }
                }
            }
        }
    }
    IpAddr::from([127, 0, 0, 1])
}

fn decode_key_hex(hex_str: &str) -> Result<[u8; 32], String> {
    let raw = hex::decode(hex_str.trim()).map_err(|e| format!("Invalid key hex: {e}"))?;
    if raw.len() != 32 {
        return Err("Key must be exactly 32 bytes".to_string());
    }
    let mut out = [0u8; 32];
    out.copy_from_slice(&raw);
    Ok(out)
}

fn derive_pin_key(pin: &str) -> Result<[u8; 32], String> {
    let normalized: String = pin.chars().filter(|c| c.is_ascii_digit()).collect();
    if normalized.len() != 6 {
        return Err("Pairing PIN must be 6 digits.".to_string());
    }
    let hk = Hkdf::<Sha256>::new(Some(HKDF_PAIR_PIN_INFO), normalized.as_bytes());
    let mut key = [0u8; 32];
    hk.expand(HKDF_PAIR_PIN_INFO, &mut key)
        .map_err(|_| "HKDF derivation failed".to_string())?;
    Ok(key)
}

fn subnet_broadcast_addr(ip: IpAddr) -> Option<SocketAddr> {
    match ip {
        IpAddr::V4(v4) if !v4.is_loopback() && !v4.is_unspecified() => {
            let [a, b, c, _] = v4.octets();
            Some(SocketAddr::from(([a, b, c, 255], DISCOVERY_UDP_PORT)))
        }
        _ => None,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct UdpBeacon {
    v: u8,
    id: String,
    n: String,
    p: u16,
    vh: String,
}

fn derive_session_keys(
    shared_key: &[u8; 32],
    initiator_nonce: &[u8; 32],
    responder_nonce: &[u8; 32],
) -> Result<([u8; 32], [u8; 32]), String> {
    let mut salt = [0u8; 64];
    salt[..32].copy_from_slice(initiator_nonce);
    salt[32..].copy_from_slice(responder_nonce);
    let hk = Hkdf::<Sha256>::new(Some(&salt), shared_key);
    let mut okm = [0u8; 64];
    hk.expand(HKDF_SESSION_INFO, &mut okm)
        .map_err(|_| "HKDF expansion failed".to_string())?;
    let mut c2s = [0u8; 32];
    let mut s2c = [0u8; 32];
    c2s.copy_from_slice(&okm[..32]);
    s2c.copy_from_slice(&okm[32..]);
    Ok((c2s, s2c))
}

fn hmac_sha256(key: &[u8; 32], parts: &[&[u8]]) -> Result<[u8; 32], String> {
    let mut mac =
        <HmacSha256 as Mac>::new_from_slice(key).map_err(|_| "Invalid HMAC key".to_string())?;
    for part in parts {
        mac.update(part);
    }
    let bytes = mac.finalize().into_bytes();
    let mut out = [0u8; 32];
    out.copy_from_slice(&bytes);
    Ok(out)
}

fn verify_hmac_sha256(key: &[u8; 32], parts: &[&[u8]], expected: &[u8]) -> bool {
    let Ok(mut mac) = <HmacSha256 as Mac>::new_from_slice(key) else {
        return false;
    };
    for part in parts {
        mac.update(part);
    }
    mac.verify_slice(expected).is_ok()
}

fn seq_to_nonce(seq: u64) -> [u8; 12] {
    let mut nonce = [0u8; 12];
    nonce[4..].copy_from_slice(&seq.to_be_bytes());
    nonce
}

fn compress_payload(raw: &[u8]) -> (u8, Vec<u8>) {
    if raw.len() < 128 {
        return (0, raw.to_vec());
    }
    match zstd::stream::encode_all(Cursor::new(raw), 3) {
        Ok(compressed) if compressed.len() + 1 < raw.len() => (FLAG_ZSTD, compressed),
        _ => (0, raw.to_vec()),
    }
}

fn decompress_payload(flag: u8, body: &[u8]) -> Result<Vec<u8>, String> {
    if (flag & FLAG_ZSTD) == 0 {
        if body.len() > MAX_FRAME_BYTES {
            return Err("Payload exceeds size limit".to_string());
        }
        return Ok(body.to_vec());
    }
    let decoder = zstd::stream::Decoder::new(Cursor::new(body))
        .map_err(|e| format!("Zstd decoder error: {e}"))?;
    let mut out = Vec::new();
    decoder
        .take((MAX_FRAME_BYTES + 1) as u64)
        .read_to_end(&mut out)
        .map_err(|e| format!("Zstd decode error: {e}"))?;
    if out.len() > MAX_FRAME_BYTES {
        return Err("Decompressed frame exceeds limit".to_string());
    }
    Ok(out)
}

/// Authenticated encrypted stream codec with strict monotonic nonces.
struct SecureChannel {
    stream: TcpStream,
    tx_cipher: Aes256Gcm,
    rx_cipher: Aes256Gcm,
    tx_seq: u64,
    rx_seq: u64,
}

impl SecureChannel {
    fn new(stream: TcpStream, tx_key: &[u8; 32], rx_key: &[u8; 32]) -> Result<Self, String> {
        let tx_cipher =
            Aes256Gcm::new_from_slice(tx_key).map_err(|_| "Invalid transmit key".to_string())?;
        let rx_cipher =
            Aes256Gcm::new_from_slice(rx_key).map_err(|_| "Invalid receive key".to_string())?;
        Ok(Self {
            stream,
            tx_cipher,
            rx_cipher,
            tx_seq: 0,
            rx_seq: 0,
        })
    }

    async fn send_json<T: Serialize>(&mut self, msg: &T) -> Result<(), String> {
        let json = serde_json::to_vec(msg).map_err(|e| format!("Serialize error: {e}"))?;
        let (flag, body) = compress_payload(&json);
        let mut plaintext = Vec::with_capacity(1 + body.len());
        plaintext.push(flag);
        plaintext.extend_from_slice(&body);

        let seq = self.tx_seq;
        self.tx_seq = self
            .tx_seq
            .checked_add(1)
            .ok_or_else(|| "Sequence counter overflow".to_string())?;
        let nonce_bytes = seq_to_nonce(seq);
        let aad = seq.to_be_bytes();
        let ciphertext = self
            .tx_cipher
            .encrypt(
                Nonce::from_slice(&nonce_bytes),
                Payload {
                    msg: &plaintext,
                    aad: &aad,
                },
            )
            .map_err(|_| "Frame encryption failed".to_string())?;

        if ciphertext.len() > MAX_FRAME_BYTES {
            return Err("Encrypted frame exceeds limit".to_string());
        }
        let len = (ciphertext.len() as u32).to_be_bytes();
        let io = tokio::time::timeout(Duration::from_secs(IO_TIMEOUT_SECS), async {
            self.stream.write_all(&len).await?;
            self.stream.write_all(&aad).await?;
            self.stream.write_all(&ciphertext).await?;
            self.stream.flush().await
        })
        .await;
        match io {
            Ok(Ok(())) => Ok(()),
            Ok(Err(e)) => Err(format!("Socket write failed: {e}")),
            Err(_) => Err("Socket write timed out".to_string()),
        }
    }

    async fn recv_json<T: for<'de> Deserialize<'de>>(&mut self) -> Result<T, String> {
        let mut len_buf = [0u8; 4];
        let mut seq_buf = [0u8; 8];
        let read_hdr = tokio::time::timeout(Duration::from_secs(IO_TIMEOUT_SECS), async {
            self.stream.read_exact(&mut len_buf).await?;
            self.stream.read_exact(&mut seq_buf).await
        })
        .await;
        match read_hdr {
            Ok(Ok(_)) => {}
            Ok(Err(e)) => return Err(format!("Socket read failed: {e}")),
            Err(_) => return Err("Socket read timed out".to_string()),
        }
        let frame_len = u32::from_be_bytes(len_buf) as usize;
        if frame_len < 17 || frame_len > MAX_FRAME_BYTES {
            return Err(format!("Invalid encrypted frame length: {frame_len}"));
        }
        let seq = u64::from_be_bytes(seq_buf);
        if seq != self.rx_seq {
            return Err("Unexpected frame sequence number (possible replay)".to_string());
        }
        self.rx_seq = self
            .rx_seq
            .checked_add(1)
            .ok_or_else(|| "Sequence counter overflow".to_string())?;

        let mut ciphertext = vec![0u8; frame_len];
        let read_body = tokio::time::timeout(
            Duration::from_secs(IO_TIMEOUT_SECS),
            self.stream.read_exact(&mut ciphertext),
        )
        .await;
        match read_body {
            Ok(Ok(_)) => {}
            Ok(Err(e)) => return Err(format!("Socket body read failed: {e}")),
            Err(_) => return Err("Socket body read timed out".to_string()),
        }

        let nonce_bytes = seq_to_nonce(seq);
        let plaintext = self
            .rx_cipher
            .decrypt(
                Nonce::from_slice(&nonce_bytes),
                Payload {
                    msg: &ciphertext,
                    aad: &seq_buf,
                },
            )
            .map_err(|_| "Frame authentication failed".to_string())?;
        if plaintext.is_empty() {
            return Err("Empty decrypted frame".to_string());
        }
        let raw = decompress_payload(plaintext[0], &plaintext[1..])?;
        serde_json::from_slice(&raw).map_err(|e| format!("Invalid message payload: {e}"))
    }
}

async fn write_plain_json<T: Serialize>(stream: &mut TcpStream, msg: &T) -> Result<(), String> {
    let bytes = serde_json::to_vec(msg).map_err(|e| format!("Serialize error: {e}"))?;
    if bytes.len() > 64 * 1024 {
        return Err("Handshake frame too large".to_string());
    }
    let len = (bytes.len() as u32).to_be_bytes();
    match tokio::time::timeout(Duration::from_secs(10), async {
        stream.write_all(&len).await?;
        stream.write_all(&bytes).await?;
        stream.flush().await
    })
    .await
    {
        Ok(Ok(())) => Ok(()),
        Ok(Err(e)) => Err(format!("Handshake write failed: {e}")),
        Err(_) => Err("Handshake write timed out".to_string()),
    }
}

async fn read_plain_json<T: for<'de> Deserialize<'de>>(
    stream: &mut TcpStream,
) -> Result<T, String> {
    let mut len_buf = [0u8; 4];
    match tokio::time::timeout(Duration::from_secs(10), stream.read_exact(&mut len_buf)).await {
        Ok(Ok(_)) => {}
        Ok(Err(e)) => return Err(format!("Handshake read failed: {e}")),
        Err(_) => return Err("Handshake read timed out".to_string()),
    }
    let len = u32::from_be_bytes(len_buf) as usize;
    if len == 0 || len > 64 * 1024 {
        return Err("Invalid handshake frame size".to_string());
    }
    let mut buf = vec![0u8; len];
    match tokio::time::timeout(Duration::from_secs(10), stream.read_exact(&mut buf)).await {
        Ok(Ok(_)) => {}
        Ok(Err(e)) => return Err(format!("Handshake body read failed: {e}")),
        Err(_) => return Err("Handshake body read timed out".to_string()),
    }
    serde_json::from_slice(&buf).map_err(|e| format!("Invalid handshake JSON: {e}"))
}

// ---------------------------------------------------------------------------
// Wire protocol messages
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
enum HandshakeMsg {
    PairReq {
        v: u8,
        mode: String, // "qr" or "pin"
        device_id: String,
        device_name: String,
        vault_hash: String,
        client_nonce: String,
        mac: String,
    },
    PairResp {
        v: u8,
        ok: bool,
        error: Option<String>,
        ciphertext_hex: Option<String>,
        nonce_hex: Option<String>,
    },
    AuthInit {
        v: u8,
        device_id: String,
        device_name: String,
        vault_hash: String,
        nonce: String,
    },
    AuthResp {
        v: u8,
        ok: bool,
        error: Option<String>,
        device_id: String,
        device_name: String,
        nonce: String,
        mac: String,
    },
    AuthConfirm {
        mac: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PairGrantPayload {
    server_device_id: String,
    server_device_name: String,
    peer_key_hex: String,
    server_nonce: String,
    #[serde(default)]
    pair_vault_hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SyncFileEntry {
    path: String,
    hash: String,
    mtime_ms: u64,
    size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "t", rename_all = "snake_case")]
enum SyncMsg {
    Manifest {
        files: Vec<SyncFileEntry>,
    },
    NeedFiles {
        paths: Vec<String>,
    },
    FileData {
        path: String,
        hash: String,
        mtime_ms: u64,
        content: String,
    },
    DeleteFiles {
        paths: Vec<String>,
        /// Hashes the sender believes were previously shared, guarding against clobbering edits.
        base_hashes: HashMap<String, String>,
    },
    Done {
        applied: usize,
        conflicts: Vec<String>,
    },
}

// ---------------------------------------------------------------------------
// Persisted state & public IPC snapshots
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PeerRecord {
    device_id: String,
    device_name: String,
    /// Shared pairing vault hash agreed upon during pairing (used for mutual auth).
    vault_hash: String,
    /// Local vault hash this peer belongs to (defaults to `vault_hash` for older records).
    #[serde(default)]
    local_vault_hash: String,
    peer_key_hex: String,
    last_addr: Option<String>,
    paired_at: String,
    last_sync_at: Option<String>,
    #[serde(default)]
    base_hashes: HashMap<String, String>,
}

impl PeerRecord {
    fn belongs_to_local_vault(&self, active_vh: &str) -> bool {
        if self.local_vault_hash.is_empty() {
            self.vault_hash == active_vh
        } else {
            self.local_vault_hash == active_vh
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PersistedState {
    device_id: String,
    device_name: String,
    #[serde(default)]
    peers: HashMap<String, PeerRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanSyncPeerSnapshot {
    pub device_id: String,
    pub device_name: String,
    pub fingerprint: String,
    pub state: String, // "connected" | "syncing" | "paired" | "offline"
    pub addr: Option<String>,
    pub last_sync_at: Option<String>,
    pub files_synced: usize,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanSyncDiscoveredPeer {
    pub device_id: String,
    pub device_name: String,
    pub addr: String,
    pub fingerprint: String,
    pub already_paired: bool,
    pub same_vault: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanSyncPairingInfo {
    pub pin: String,
    pub qr_payload: String,
    pub addr: String,
    pub expires_at_ms: u64,
    pub attempts_left: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanSyncStateSnapshot {
    pub status: String, // "idle" | "running" | "error"
    pub vault_id: Option<String>,
    pub vault_hash: Option<String>,
    pub device_id: String,
    pub device_name: String,
    pub fingerprint: String,
    pub listen_addr: Option<String>,
    pub discovery_active: bool,
    pub peers: Vec<LanSyncPeerSnapshot>,
    pub discovered: Vec<LanSyncDiscoveredPeer>,
    pub active_pairing: Option<LanSyncPairingInfo>,
    pub last_sync_at: Option<String>,
    pub last_error: Option<String>,
    pub conflicts: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PairingQrPayload {
    v: u8,
    a: String,
    p: String,
    s: String,
    v_h: String,
    id: String,
    n: String,
}

#[derive(Debug, Clone)]
struct ActivePairing {
    pin: String,
    secret: [u8; 32],
    qr_payload: String,
    expires_at_ms: u64,
    attempts_left: u8,
}

#[derive(Debug, Clone)]
struct DiscoveredEntry {
    device_id: String,
    device_name: String,
    addr: String,
    vault_hash: String,
    #[allow(dead_code)]
    fullname: String,
    last_seen_ms: u64,
}

#[derive(Debug, Clone)]
struct RuntimePeerStatus {
    state: String,
    last_error: Option<String>,
    files_synced: usize,
}

#[derive(Debug, Clone, Serialize)]
struct VaultChangedBatch {
    root: String,
    updated: Vec<String>,
    removed: Vec<String>,
}

struct HashCacheEntry {
    size: u64,
    mtime_ms: u64,
    hash: String,
}

struct InnerState {
    persisted: PersistedState,
    state_path: PathBuf,
    vault_id: Option<String>,
    vault_hash: Option<String>,
    vault_root: Option<PathBuf>,
    listen_addr: Option<String>,
    discovery_active: bool,
    status: String,
    last_sync_at: Option<String>,
    last_error: Option<String>,
    conflicts: Vec<String>,
    active_pairing: Option<ActivePairing>,
    discovered: HashMap<String, DiscoveredEntry>,
    peer_runtime: HashMap<String, RuntimePeerStatus>,
    in_flight_peers: HashSet<String>,
    hash_cache: HashMap<String, HashCacheEntry>,
    app: Option<AppHandle>,
}

impl InnerState {
    fn snapshot(&self) -> LanSyncStateSnapshot {
        let active_vh = self.vault_hash.as_deref();
        let mut peers: Vec<LanSyncPeerSnapshot> = self
            .persisted
            .peers
            .values()
            .filter(|p| {
                active_vh
                    .map(|vh| p.belongs_to_local_vault(vh))
                    .unwrap_or(false)
            })
            .map(|p| {
                let rt = self.peer_runtime.get(&p.device_id);
                let discovered_addr = self.discovered.get(&p.device_id).map(|d| d.addr.clone());
                LanSyncPeerSnapshot {
                    device_id: p.device_id.clone(),
                    device_name: p.device_name.clone(),
                    fingerprint: device_fingerprint(&p.device_id),
                    state: rt
                        .map(|r| r.state.clone())
                        .unwrap_or_else(|| "paired".to_string()),
                    addr: discovered_addr.or_else(|| p.last_addr.clone()),
                    last_sync_at: p.last_sync_at.clone(),
                    files_synced: rt.map(|r| r.files_synced).unwrap_or(0),
                    last_error: rt.and_then(|r| r.last_error.clone()),
                }
            })
            .collect();
        peers.sort_by(|a, b| {
            a.device_name
                .to_lowercase()
                .cmp(&b.device_name.to_lowercase())
        });

        let now = now_ms();
        let mut discovered: Vec<LanSyncDiscoveredPeer> = self
            .discovered
            .values()
            .filter(|d| {
                d.device_id != self.persisted.device_id
                    && (d.last_seen_ms == 0
                        || now.saturating_sub(d.last_seen_ms) <= DISCOVERY_TTL_MS)
            })
            .map(|d| LanSyncDiscoveredPeer {
                device_id: d.device_id.clone(),
                device_name: d.device_name.clone(),
                addr: d.addr.clone(),
                fingerprint: device_fingerprint(&d.device_id),
                already_paired: self.persisted.peers.contains_key(&d.device_id),
                same_vault: active_vh.map(|vh| d.vault_hash == vh).unwrap_or(false),
            })
            .collect();
        discovered.sort_by(|a, b| {
            b.same_vault.cmp(&a.same_vault).then_with(|| {
                a.device_name
                    .to_lowercase()
                    .cmp(&b.device_name.to_lowercase())
            })
        });

        let active_pairing = self
            .active_pairing
            .as_ref()
            .filter(|p| p.expires_at_ms > now_ms() && p.attempts_left > 0)
            .map(|p| LanSyncPairingInfo {
                pin: p.pin.clone(),
                qr_payload: p.qr_payload.clone(),
                addr: self.listen_addr.clone().unwrap_or_default(),
                expires_at_ms: p.expires_at_ms,
                attempts_left: p.attempts_left,
            });

        LanSyncStateSnapshot {
            status: self.status.clone(),
            vault_id: self.vault_id.clone(),
            vault_hash: self.vault_hash.clone(),
            device_id: self.persisted.device_id.clone(),
            device_name: self.persisted.device_name.clone(),
            fingerprint: device_fingerprint(&self.persisted.device_id),
            listen_addr: self.listen_addr.clone(),
            discovery_active: self.discovery_active,
            peers,
            discovered,
            active_pairing,
            last_sync_at: self.last_sync_at.clone(),
            last_error: self.last_error.clone(),
            conflicts: self.conflicts.clone(),
        }
    }

    fn persist(&self) -> Result<(), String> {
        let json = serde_json::to_vec_pretty(&self.persisted)
            .map_err(|e| format!("Failed to serialize sync state: {e}"))?;
        if let Some(parent) = self.state_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create sync state dir: {e}"))?;
        }
        let tmp = self.state_path.with_extension("json.tmp");
        let write_res = (|| -> std::io::Result<()> {
            let mut f = OpenOptions::new()
                .write(true)
                .create(true)
                .truncate(true)
                .open(&tmp)?;
            f.write_all(&json)?;
            f.sync_all()?;
            Ok(())
        })();
        if let Err(e) = write_res {
            let _ = fs::remove_file(&tmp);
            return Err(format!("Failed to write sync state: {e}"));
        }
        fs::rename(&tmp, &self.state_path).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            format!("Failed to commit sync state: {e}")
        })?;
        Ok(())
    }

    fn emit_snapshot(&self) {
        if let Some(app) = &self.app {
            let _ = app.emit("lan-sync:state", self.snapshot());
        }
    }
}

fn load_or_create_persisted(path: &Path) -> PersistedState {
    if let Ok(raw) = fs::read_to_string(path) {
        if let Ok(state) = serde_json::from_str::<PersistedState>(&raw) {
            if !state.device_id.is_empty() {
                return state;
            }
        }
    }
    let id = random_bytes::<16>()
        .map(|b| hex::encode(b))
        .unwrap_or_else(|_| format!("{:x}", now_ms()));
    PersistedState {
        device_id: id,
        device_name: default_device_name(),
        peers: HashMap::new(),
    }
}

struct RunningTasks {
    server: JoinHandle<()>,
    sync_loop: JoinHandle<()>,
    udp_stop: Arc<AtomicBool>,
    udp_task: Option<std::thread::JoinHandle<()>>,
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    mdns: Option<mdns_sd::ServiceDaemon>,
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    mdns_task: Option<std::thread::JoinHandle<()>>,
}

impl RunningTasks {
    fn stop(self) {
        self.server.abort();
        self.sync_loop.abort();
        self.udp_stop.store(true, Ordering::Relaxed);
        if let Some(t) = self.udp_task {
            let _ = t.join();
        }
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        if let Some(daemon) = self.mdns {
            let _ = daemon.shutdown();
        }
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        if let Some(t) = self.mdns_task {
            let _ = t.join();
        }
    }
}

#[derive(Default)]
pub struct LanSyncState {
    inner: Mutex<Option<Arc<Mutex<InnerState>>>>,
    tasks: Mutex<Option<RunningTasks>>,
    sync_notify: Arc<Notify>,
    draft_pending: Arc<AtomicBool>,
}

impl LanSyncState {
    fn ensure_inner(&self, app: &AppHandle) -> Arc<Mutex<InnerState>> {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(existing) = guard.as_ref() {
            return Arc::clone(existing);
        }
        let base_dir = app
            .path()
            .app_data_dir()
            .unwrap_or_else(|_| std::env::temp_dir().join("threadboard"));
        let state_path = base_dir.join("lan-sync").join("state.json");
        let persisted = load_or_create_persisted(&state_path);
        let arc = Arc::new(Mutex::new(InnerState {
            persisted,
            state_path,
            vault_id: None,
            vault_hash: None,
            vault_root: None,
            listen_addr: None,
            discovery_active: false,
            status: "idle".to_string(),
            last_sync_at: None,
            last_error: None,
            conflicts: Vec::new(),
            active_pairing: None,
            discovered: HashMap::new(),
            peer_runtime: HashMap::new(),
            in_flight_peers: HashSet::new(),
            hash_cache: HashMap::new(),
            app: Some(app.clone()),
        }));
        let _ = arc.lock().ok().map(|s| s.persist());
        *guard = Some(Arc::clone(&arc));
        arc
    }

    fn stop_tasks(&self) {
        let mut tasks_guard = self.tasks.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(tasks) = tasks_guard.take() {
            tasks.stop();
        }
    }
}

// ---------------------------------------------------------------------------
// Pure 3-way sync planning (unit-tested)
// ---------------------------------------------------------------------------

#[derive(Debug, Default, PartialEq, Eq)]
struct SyncPlan {
    pull: Vec<String>,
    push: Vec<String>,
    delete_local: Vec<String>,
    conflicts: Vec<String>,
}

fn is_valid_device_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn sanitize_device_name(name: &str) -> String {
    let trimmed: String = name.trim().chars().take(48).collect();
    if trimmed.is_empty() {
        "Threadboard device".to_string()
    } else {
        trimmed
    }
}

/// Deterministic, symmetric conflict winner between two diverged versions.
///
/// Because `(mtime_ms, hash)` is a strict total order whenever `local.hash != remote.hash`,
/// both peers independently agree on the exact same winner. Only the losing peer creates a
/// conflict copy of its own local edits and advances `base_hashes`, preventing duplicate
/// copies and infinite conflict loops across sync cycles.
fn should_accept_remote_conflict(local: &SyncFileEntry, remote: &SyncFileEntry) -> bool {
    (remote.mtime_ms, remote.hash.as_str()) > (local.mtime_ms, local.hash.as_str())
}

fn compute_sync_plan(
    local: &HashMap<String, SyncFileEntry>,
    remote: &HashMap<String, SyncFileEntry>,
    base_hashes: &HashMap<String, String>,
) -> SyncPlan {
    let mut all_paths = BTreeSet::new();
    for p in local.keys() {
        all_paths.insert(p.as_str());
    }
    for p in remote.keys() {
        all_paths.insert(p.as_str());
    }
    for p in base_hashes.keys() {
        all_paths.insert(p.as_str());
    }

    let mut plan = SyncPlan::default();
    for path in all_paths {
        let l = local.get(path);
        let r = remote.get(path);
        let base = base_hashes.get(path).map(|s| s.as_str());
        let is_conflict_copy = path.contains(".conflict-");

        match (l, r, base) {
            // Identical on both sides.
            (Some(le), Some(re), _) if le.hash == re.hash => {}
            // Absent on both sides.
            (None, None, _) => {}
            // Only remote has it.
            (None, Some(_), None) => plan.pull.push(path.to_string()),
            (None, Some(re), Some(b)) => {
                // Local deleted since base; if remote modified it, pull it back so work isn't lost.
                if re.hash != b {
                    plan.pull.push(path.to_string());
                }
            }
            // Only local has it.
            (Some(_), None, None) => plan.push.push(path.to_string()),
            (Some(le), None, Some(b)) => {
                if le.hash == b && !is_conflict_copy {
                    plan.delete_local.push(path.to_string());
                } else {
                    // Local edited after base while remote deleted: preserve local and push it back!
                    // Remote will pull it cleanly because remote has None and local.hash != base.
                    plan.push.push(path.to_string());
                }
            }
            // Present on both sides with different hashes.
            (Some(le), Some(re), Some(b)) => {
                if le.hash == b {
                    plan.pull.push(path.to_string());
                } else if re.hash == b {
                    plan.push.push(path.to_string());
                } else if is_conflict_copy {
                    // Conflict copies are immutable per device timestamp; never nest conflicts.
                    if re.mtime_ms >= le.mtime_ms {
                        plan.pull.push(path.to_string());
                    } else {
                        plan.push.push(path.to_string());
                    }
                } else {
                    plan.conflicts.push(path.to_string());
                }
            }
            // First time seeing both sides with different contents and no shared base.
            (Some(_), Some(_), None) => {
                if is_conflict_copy {
                    plan.pull.push(path.to_string());
                } else {
                    plan.conflicts.push(path.to_string());
                }
            }
        }
    }
    plan
}

fn build_conflict_path(original_path: &str, peer_device_id: &str) -> String {
    let short: String = peer_device_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(6)
        .collect::<String>()
        .to_lowercase();
    let short = if short.is_empty() {
        "peer".to_string()
    } else {
        short
    };
    let stamp = now_iso().replace(':', "-");
    if let Some(dot) = original_path.rfind('.') {
        let stem = &original_path[..dot];
        let ext = &original_path[dot..];
        format!("{stem}.conflict-{short}-{stamp}{ext}")
    } else {
        format!("{original_path}.conflict-{short}-{stamp}")
    }
}

fn is_syncable_vault_file(rel: &str) -> bool {
    let lower = rel.to_lowercase();
    if lower.ends_with(".tmp") || lower.ends_with(".tvcs-tmp") || lower.ends_with(".part") {
        return false;
    }
    lower.ends_with(".md") || lower.ends_with(".markdown") || lower.ends_with(".txt")
}

fn walk_vault_manifest(
    root: &Path,
    cache: &mut HashMap<String, HashCacheEntry>,
) -> HashMap<String, SyncFileEntry> {
    let mut out = HashMap::new();
    let mut stack = vec![root.to_path_buf()];
    let mut seen = HashSet::new();

    while let Some(dir) = stack.pop() {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if ft.is_symlink() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            if name.is_empty() || name.starts_with('.') {
                continue;
            }
            let path = entry.path();
            if ft.is_dir() {
                if SKIP_DIRS.iter().any(|s| s.eq_ignore_ascii_case(&name)) {
                    continue;
                }
                stack.push(path);
                continue;
            }
            if !ft.is_file() {
                continue;
            }
            let Ok(rel_path) = path.strip_prefix(root) else {
                continue;
            };
            let rel_str = rel_path.to_string_lossy().replace('\\', "/");
            if !is_syncable_vault_file(&rel_str) {
                continue;
            }
            let Ok(clean) = validate_rel_path(&rel_str) else {
                continue;
            };
            let Ok(meta) = fs::metadata(&path) else {
                continue;
            };
            let size = meta.len();
            if size > MAX_FILE_BYTES {
                continue;
            }
            let mtime_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);

            seen.insert(clean.clone());
            let hash = if let Some(cached) = cache.get(&clean) {
                if cached.size == size && cached.mtime_ms == mtime_ms {
                    cached.hash.clone()
                } else if let Ok(bytes) = fs::read(&path) {
                    let h = blake3_hex(&bytes);
                    cache.insert(
                        clean.clone(),
                        HashCacheEntry {
                            size,
                            mtime_ms,
                            hash: h.clone(),
                        },
                    );
                    h
                } else {
                    continue;
                }
            } else if let Ok(bytes) = fs::read(&path) {
                let h = blake3_hex(&bytes);
                cache.insert(
                    clean.clone(),
                    HashCacheEntry {
                        size,
                        mtime_ms,
                        hash: h.clone(),
                    },
                );
                h
            } else {
                continue;
            };

            out.insert(
                clean.clone(),
                SyncFileEntry {
                    path: clean,
                    hash,
                    mtime_ms,
                    size,
                },
            );
        }
    }

    cache.retain(|k, _| seen.contains(k));
    out
}

fn read_manifest_and_hashes(
    inner: &Arc<Mutex<InnerState>>,
) -> Result<(PathBuf, HashMap<String, SyncFileEntry>), String> {
    let (root, mut cache_clone) = {
        let state = inner.lock().unwrap_or_else(|e| e.into_inner());
        let root = state
            .vault_root
            .clone()
            .ok_or_else(|| "No active vault root configured".to_string())?;
        let cache = state
            .hash_cache
            .iter()
            .map(|(k, v)| {
                (
                    k.clone(),
                    HashCacheEntry {
                        size: v.size,
                        mtime_ms: v.mtime_ms,
                        hash: v.hash.clone(),
                    },
                )
            })
            .collect();
        (root, cache)
    };
    let manifest = walk_vault_manifest(&root, &mut cache_clone);
    {
        let mut state = inner.lock().unwrap_or_else(|e| e.into_inner());
        state.hash_cache = cache_clone;
    }
    Ok((root, manifest))
}

fn update_peer_runtime(
    inner: &Arc<Mutex<InnerState>>,
    peer_id: &str,
    status: &str,
    files_synced: Option<usize>,
    last_error: Option<String>,
) {
    let mut state = inner.lock().unwrap_or_else(|e| e.into_inner());
    let entry = state
        .peer_runtime
        .entry(peer_id.to_string())
        .or_insert_with(|| RuntimePeerStatus {
            state: status.to_string(),
            last_error: None,
            files_synced: 0,
        });
    entry.state = status.to_string();
    if let Some(count) = files_synced {
        entry.files_synced = count;
    }
    entry.last_error = last_error;
    state.emit_snapshot();
}

// ---------------------------------------------------------------------------
// Sync session execution (symmetric after authenticated SecureChannel setup)
// ---------------------------------------------------------------------------

async fn run_sync_session(
    channel: &mut SecureChannel,
    inner: &Arc<Mutex<InnerState>>,
    draft_pending: &Arc<AtomicBool>,
    peer_id: &str,
    peer_addr: Option<String>,
) -> Result<(), String> {
    // Guard against overlapping sync sessions with the same peer (inbound + outbound race).
    {
        let mut state = inner.lock().unwrap_or_else(|e| e.into_inner());
        if !state.in_flight_peers.insert(peer_id.to_string()) {
            return Ok(());
        }
    }
    struct InFlightGuard<'a> {
        inner: &'a Arc<Mutex<InnerState>>,
        peer_id: String,
    }
    impl Drop for InFlightGuard<'_> {
        fn drop(&mut self) {
            let mut state = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            state.in_flight_peers.remove(&self.peer_id);
        }
    }
    let _in_flight = InFlightGuard {
        inner,
        peer_id: peer_id.to_string(),
    };

    update_peer_runtime(inner, peer_id, "syncing", None, None);

    let inner_for_scan = Arc::clone(inner);
    let (vault_root, local_map) =
        tokio::task::spawn_blocking(move || read_manifest_and_hashes(&inner_for_scan))
            .await
            .map_err(|e| format!("Manifest task failed: {e}"))??;

    let (self_id, base_hashes) = {
        let state = inner.lock().unwrap_or_else(|e| e.into_inner());
        let self_id = state.persisted.device_id.clone();
        let base = state
            .persisted
            .peers
            .get(peer_id)
            .map(|p| p.base_hashes.clone())
            .unwrap_or_default();
        (self_id, base)
    };

    // Exchange manifests.
    let local_entries: Vec<SyncFileEntry> = local_map.values().cloned().collect();
    channel
        .send_json(&SyncMsg::Manifest {
            files: local_entries,
        })
        .await?;

    let remote_entries = match channel.recv_json::<SyncMsg>().await? {
        SyncMsg::Manifest { files } => files,
        _ => return Err("Expected manifest from peer".to_string()),
    };
    let mut remote_map = HashMap::with_capacity(remote_entries.len());
    for entry in remote_entries {
        if validate_rel_path(&entry.path).is_ok() && is_syncable_vault_file(&entry.path) {
            remote_map.insert(entry.path.clone(), entry);
        }
    }

    let plan = compute_sync_plan(&local_map, &remote_map, &base_hashes);

    // Ask peer for files we need to pull (including conflict copies for true conflicts).
    let mut request_paths: Vec<String> = plan.pull.clone();
    for c in &plan.conflicts {
        if remote_map.contains_key(c) && !request_paths.contains(c) {
            request_paths.push(c.clone());
        }
    }
    let conflict_set: HashSet<String> = plan.conflicts.iter().cloned().collect();

    channel
        .send_json(&SyncMsg::NeedFiles {
            paths: request_paths,
        })
        .await?;

    // Receive peer's NeedFiles request so we can push what they asked for.
    let peer_wants = match channel.recv_json::<SyncMsg>().await? {
        SyncMsg::NeedFiles { paths } => paths,
        _ => return Err("Expected file request from peer".to_string()),
    };

    // Send every requested file (with BLAKE3 verification hash).
    for rel in peer_wants {
        let Ok(clean) = validate_rel_path(&rel) else {
            continue;
        };
        if !is_syncable_vault_file(&clean) {
            continue;
        }
        let Ok((_, abs)) = resolve_safe_path(&vault_root, &clean) else {
            continue;
        };
        let Ok(meta) = fs::metadata(&abs) else {
            continue;
        };
        if !meta.is_file() || meta.len() > MAX_FILE_BYTES {
            continue;
        }
        let Ok(bytes) = fs::read(&abs) else {
            continue;
        };
        let Ok(content) = String::from_utf8(bytes) else {
            continue;
        };
        let hash = blake3_hex(content.as_bytes());
        let mtime_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        channel
            .send_json(&SyncMsg::FileData {
                path: clean,
                hash,
                mtime_ms,
                content,
            })
            .await?;
    }

    // Also inform peer about deletions (safe only if peer hasn't edited since base).
    channel
        .send_json(&SyncMsg::DeleteFiles {
            paths: Vec::new(),
            base_hashes: HashMap::new(),
        })
        .await?;

    // Apply incoming files & deletes (deferring writes if the user has unsaved typing!).
    let defer_writes = draft_pending.load(Ordering::Relaxed);
    let mut updated_paths = Vec::new();
    let mut removed_paths = Vec::new();
    let mut written_conflicts = Vec::new();
    let mut new_base = base_hashes.clone();

    // Update base for files already identical on both sides, and prune entries deleted on both.
    new_base.retain(|p, _| local_map.contains_key(p) || remote_map.contains_key(p));
    for (p, le) in &local_map {
        if let Some(re) = remote_map.get(p) {
            if le.hash == re.hash {
                new_base.insert(p.clone(), le.hash.clone());
            }
        }
    }

    loop {
        match channel.recv_json::<SyncMsg>().await? {
            SyncMsg::FileData {
                path,
                hash,
                mtime_ms: remote_mtime_ms,
                content,
            } => {
                if defer_writes {
                    continue;
                }
                let Ok(clean) = validate_rel_path(&path) else {
                    continue;
                };
                if !is_syncable_vault_file(&clean) {
                    continue;
                }
                // Integrity check: verify received bytes match advertised BLAKE3 hash.
                let actual_hash = blake3_hex(content.as_bytes());
                if actual_hash != hash {
                    return Err(format!("Integrity check failed for {clean}"));
                }

                let is_conflict = conflict_set.contains(&clean) && local_map.contains_key(&clean);
                if is_conflict {
                    let Some(local_entry) = local_map.get(&clean) else {
                        continue;
                    };
                    let remote_entry = remote_map.get(&clean).cloned().unwrap_or(SyncFileEntry {
                        path: clean.clone(),
                        hash: actual_hash.clone(),
                        mtime_ms: remote_mtime_ms,
                        size: content.len() as u64,
                    });
                    if !should_accept_remote_conflict(local_entry, &remote_entry) {
                        // Local version wins deterministically; wait for peer to converge to it.
                        continue;
                    }
                    // Preserve local edits in a conflict copy before applying the winning version.
                    let Ok((_, local_abs)) = resolve_safe_path(&vault_root, &clean) else {
                        continue;
                    };
                    let Ok(local_bytes) = fs::read(&local_abs) else {
                        continue;
                    };
                    let Ok(local_content) = String::from_utf8(local_bytes) else {
                        continue;
                    };
                    let conflict_path = build_conflict_path(&clean, &self_id);
                    let conflict_opts = VaultWriteOptions {
                        snapshot_before_overwrite: false,
                        encrypt_history: true,
                        label: Some("LAN sync conflict copy".to_string()),
                        ..Default::default()
                    };
                    if vault_write_file(&vault_root, &conflict_path, &local_content, conflict_opts)
                        .is_err()
                    {
                        continue;
                    }
                    updated_paths.push(conflict_path.clone());
                    written_conflicts.push(conflict_path);

                    let winner_opts = VaultWriteOptions {
                        snapshot_before_overwrite: true,
                        encrypt_history: true,
                        label: Some("LAN sync update".to_string()),
                        ..Default::default()
                    };
                    if vault_write_file(&vault_root, &clean, &content, winner_opts).is_ok() {
                        updated_paths.push(clean.clone());
                        new_base.insert(clean, actual_hash);
                    }
                } else {
                    let opts = VaultWriteOptions {
                        snapshot_before_overwrite: true,
                        encrypt_history: true,
                        label: Some("LAN sync update".to_string()),
                        ..Default::default()
                    };
                    if vault_write_file(&vault_root, &clean, &content, opts).is_ok() {
                        updated_paths.push(clean.clone());
                        new_base.insert(clean, actual_hash);
                    }
                }
            }
            SyncMsg::DeleteFiles { .. } => break,
            _ => break,
        }
    }

    if !defer_writes {
        for rel in &plan.delete_local {
            if vault_delete_entry(&vault_root, rel, true).is_ok() {
                removed_paths.push(rel.clone());
                new_base.remove(rel);
            }
        }
    }

    let applied_count = updated_paths.len() + removed_paths.len();
    channel
        .send_json(&SyncMsg::Done {
            applied: applied_count,
            conflicts: written_conflicts.clone(),
        })
        .await?;

    let remote_done = channel.recv_json::<SyncMsg>().await.ok();
    let remote_applied = match remote_done {
        Some(SyncMsg::Done { applied, .. }) => applied,
        _ => 0,
    };

    let sync_ts = now_iso();
    let app_handle = {
        let mut state = inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(peer) = state.persisted.peers.get_mut(peer_id) {
            peer.last_sync_at = Some(sync_ts.clone());
            if let Some(addr) = peer_addr {
                peer.last_addr = Some(addr);
            }
            peer.base_hashes = new_base;
        }
        state.last_sync_at = Some(sync_ts);
        if !written_conflicts.is_empty() {
            let mut merged = state.conflicts.clone();
            for c in written_conflicts {
                merged.retain(|existing| existing != &c);
                merged.insert(0, c);
            }
            merged.truncate(MAX_CONFLICTS_REPORTED);
            state.conflicts = merged;
        }
        let rt = state
            .peer_runtime
            .entry(peer_id.to_string())
            .or_insert_with(|| RuntimePeerStatus {
                state: "connected".to_string(),
                last_error: None,
                files_synced: 0,
            });
        rt.state = "connected".to_string();
        rt.last_error = None;
        rt.files_synced += applied_count + remote_applied;
        let _ = state.persist();
        let app = state.app.clone();
        state.emit_snapshot();
        app
    };

    if !updated_paths.is_empty() || !removed_paths.is_empty() {
        if let Some(app) = app_handle {
            let _ = app.emit(
                "vault:changed",
                VaultChangedBatch {
                    root: vault_root.to_string_lossy().to_string(),
                    updated: updated_paths,
                    removed: removed_paths,
                },
            );
        }
    }

    Ok(())
}

// ---------------------------------------------------------------------------
// Inbound TCP server handler (pairing + authenticated reconnect)
// ---------------------------------------------------------------------------

async fn handle_inbound_connection(
    mut stream: TcpStream,
    peer_addr: SocketAddr,
    inner: Arc<Mutex<InnerState>>,
    draft_pending: Arc<AtomicBool>,
) {
    let Ok(first) = read_plain_json::<HandshakeMsg>(&mut stream).await else {
        return;
    };

    match first {
        HandshakeMsg::PairReq {
            v,
            mode,
            device_id,
            device_name,
            vault_hash: req_vh,
            client_nonce,
            mac,
        } => {
            if v != PROTOCOL_VERSION {
                let _ = write_plain_json(
                    &mut stream,
                    &HandshakeMsg::PairResp {
                        v: PROTOCOL_VERSION,
                        ok: false,
                        error: Some("Protocol version mismatch".to_string()),
                        ciphertext_hex: None,
                        nonce_hex: None,
                    },
                )
                .await;
                return;
            }
            if mode != "qr" && mode != "pin" {
                let _ = write_plain_json(
                    &mut stream,
                    &HandshakeMsg::PairResp {
                        v: PROTOCOL_VERSION,
                        ok: false,
                        error: Some("Unsupported pairing mode".to_string()),
                        ciphertext_hex: None,
                        nonce_hex: None,
                    },
                )
                .await;
                return;
            }
            if !is_valid_device_id(&device_id) {
                let _ = write_plain_json(
                    &mut stream,
                    &HandshakeMsg::PairResp {
                        v: PROTOCOL_VERSION,
                        ok: false,
                        error: Some("Invalid device identifier".to_string()),
                        ciphertext_hex: None,
                        nonce_hex: None,
                    },
                )
                .await;
                return;
            }
            let Ok(client_nonce_raw) = decode_key_hex(&client_nonce) else {
                let _ = write_plain_json(
                    &mut stream,
                    &HandshakeMsg::PairResp {
                        v: PROTOCOL_VERSION,
                        ok: false,
                        error: Some("Invalid pairing nonce".to_string()),
                        ciphertext_hex: None,
                        nonce_hex: None,
                    },
                )
                .await;
                return;
            };
            let client_mac = match hex::decode(&mac) {
                Ok(b) if b.len() == 32 => b,
                _ => return,
            };

            let pair_result: Result<
                (String, String, [u8; 32], [u8; 32], [u8; 32], [u8; 32]),
                String,
            > = (|| {
                let mut state = inner.lock().unwrap_or_else(|e| e.into_inner());
                let active_vh = state
                    .vault_hash
                    .clone()
                    .ok_or_else(|| "No active vault on host".to_string())?;
                if device_id == state.persisted.device_id {
                    return Err("Cannot pair a device with itself.".to_string());
                }
                if state.persisted.peers.len() >= MAX_PEERS
                    && !state.persisted.peers.contains_key(&device_id)
                {
                    return Err(format!("Maximum of {MAX_PEERS} paired devices reached."));
                }
                let pairing = state
                    .active_pairing
                    .as_mut()
                    .ok_or_else(|| "Pairing window is not open on this device.".to_string())?;
                if pairing.expires_at_ms <= now_ms() {
                    state.active_pairing = None;
                    state.emit_snapshot();
                    return Err("Pairing code expired. Generate a new code.".to_string());
                }
                if pairing.attempts_left == 0 {
                    state.active_pairing = None;
                    state.emit_snapshot();
                    return Err("Too many wrong attempts. Generate a new pairing code.".to_string());
                }

                let pairing_key = if mode == "qr" {
                    pairing.secret
                } else {
                    derive_pin_key(&pairing.pin)?
                };
                // Authenticate against either the client's vault hash (cross-vault pairing) or host's hash.
                let ok = verify_hmac_sha256(
                    &pairing_key,
                    &[
                        b"pair-req",
                        req_vh.as_bytes(),
                        client_nonce.as_bytes(),
                        device_id.as_bytes(),
                    ],
                    &client_mac,
                );
                if !ok {
                    pairing.attempts_left = pairing.attempts_left.saturating_sub(1);
                    let remaining = pairing.attempts_left;
                    if remaining == 0 {
                        state.active_pairing = None;
                    }
                    state.emit_snapshot();
                    return Err(if mode == "qr" {
                        format!("Invalid pairing QR code ({remaining} attempts remaining).")
                    } else {
                        format!("Incorrect pairing PIN ({remaining} attempts remaining).")
                    });
                }

                let peer_key = random_bytes::<32>()?;
                let server_nonce_bytes = random_bytes::<32>()?;
                let grant = PairGrantPayload {
                    server_device_id: state.persisted.device_id.clone(),
                    server_device_name: state.persisted.device_name.clone(),
                    peer_key_hex: hex::encode(peer_key),
                    server_nonce: hex::encode(server_nonce_bytes),
                    pair_vault_hash: active_vh.clone(),
                };
                let grant_bytes =
                    serde_json::to_vec(&grant).map_err(|e| format!("Serialize error: {e}"))?;
                let resp_nonce = random_bytes::<12>()?;
                let cipher = Aes256Gcm::new_from_slice(&pairing_key)
                    .map_err(|_| "Invalid pairing key".to_string())?;
                let ciphertext = cipher
                    .encrypt(Nonce::from_slice(&resp_nonce), grant_bytes.as_slice())
                    .map_err(|_| "Pairing encryption failed".to_string())?;

                state.persisted.peers.insert(
                    device_id.clone(),
                    PeerRecord {
                        device_id: device_id.clone(),
                        device_name: sanitize_device_name(&device_name),
                        vault_hash: active_vh.clone(),
                        local_vault_hash: active_vh,
                        peer_key_hex: hex::encode(peer_key),
                        last_addr: Some(peer_addr.to_string()),
                        paired_at: now_iso(),
                        last_sync_at: None,
                        base_hashes: HashMap::new(),
                    },
                );
                // Close one-time pairing window after successful pair.
                state.active_pairing = None;
                state.persist()?;
                state.emit_snapshot();

                let (c2s, s2c) =
                    derive_session_keys(&peer_key, &client_nonce_raw, &server_nonce_bytes)?;
                Ok((
                    hex::encode(ciphertext),
                    hex::encode(resp_nonce),
                    c2s,
                    s2c,
                    peer_key,
                    server_nonce_bytes,
                ))
            })();

            match pair_result {
                Ok((ct_hex, nonce_hex, c2s, s2c, _pk, _sn)) => {
                    if write_plain_json(
                        &mut stream,
                        &HandshakeMsg::PairResp {
                            v: PROTOCOL_VERSION,
                            ok: true,
                            error: None,
                            ciphertext_hex: Some(ct_hex),
                            nonce_hex: Some(nonce_hex),
                        },
                    )
                    .await
                    .is_ok()
                    {
                        if let Ok(mut ch) = SecureChannel::new(stream, &s2c, &c2s) {
                            let res = run_sync_session(
                                &mut ch,
                                &inner,
                                &draft_pending,
                                &device_id,
                                Some(peer_addr.to_string()),
                            )
                            .await;
                            if let Err(err) = res {
                                update_peer_runtime(&inner, &device_id, "offline", None, Some(err));
                            }
                        }
                    }
                }
                Err(err) => {
                    let _ = write_plain_json(
                        &mut stream,
                        &HandshakeMsg::PairResp {
                            v: PROTOCOL_VERSION,
                            ok: false,
                            error: Some(err),
                            ciphertext_hex: None,
                            nonce_hex: None,
                        },
                    )
                    .await;
                }
            }
        }
        HandshakeMsg::AuthInit {
            v,
            device_id,
            device_name,
            vault_hash: req_vh,
            nonce: client_nonce_hex,
        } => {
            if v != PROTOCOL_VERSION {
                return;
            }
            let Ok(client_nonce) = decode_key_hex(&client_nonce_hex) else {
                return;
            };
            let auth_prep = (|| -> Result<(String, String, [u8; 32], [u8; 32], [u8; 32], String, [u8; 32], [u8; 32]), String> {
                let state = inner.lock().unwrap_or_else(|e| e.into_inner());
                let active_vh = state
                    .vault_hash
                    .clone()
                    .ok_or_else(|| "No active vault".to_string())?;
                let self_id = state.persisted.device_id.clone();
                let self_name = state.persisted.device_name.clone();
                let peer = state
                    .persisted
                    .peers
                    .get(&device_id)
                    .ok_or_else(|| "Unknown device".to_string())?;
                if !peer.belongs_to_local_vault(&active_vh) {
                    return Err("Peer belongs to another vault".to_string());
                }
                if req_vh != peer.vault_hash {
                    return Err("Vault mismatch".to_string());
                }
                let pair_vh = peer.vault_hash.clone();
                let peer_key = decode_key_hex(&peer.peer_key_hex)?;
                let server_nonce = random_bytes::<32>()?;
                let mac = hmac_sha256(
                    &peer_key,
                    &[
                        b"auth-resp",
                        pair_vh.as_bytes(),
                        &client_nonce,
                        &server_nonce,
                        self_id.as_bytes(),
                    ],
                )?;
                let (c2s, s2c) = derive_session_keys(&peer_key, &client_nonce, &server_nonce)?;
                Ok((
                    self_id,
                    self_name,
                    server_nonce,
                    mac,
                    peer_key,
                    pair_vh,
                    c2s,
                    s2c,
                ))
            })();

            let Ok((self_id, self_name, server_nonce, server_mac, peer_key, active_vh, c2s, s2c)) =
                auth_prep
            else {
                let _ = write_plain_json(
                    &mut stream,
                    &HandshakeMsg::AuthResp {
                        v: PROTOCOL_VERSION,
                        ok: false,
                        error: Some("Not paired".to_string()),
                        device_id: String::new(),
                        device_name: String::new(),
                        nonce: String::new(),
                        mac: String::new(),
                    },
                )
                .await;
                return;
            };
            if write_plain_json(
                &mut stream,
                &HandshakeMsg::AuthResp {
                    v: PROTOCOL_VERSION,
                    ok: true,
                    error: None,
                    device_id: self_id,
                    device_name: self_name,
                    nonce: hex::encode(server_nonce),
                    mac: hex::encode(server_mac),
                },
            )
            .await
            .is_err()
            {
                return;
            }
            let Ok(HandshakeMsg::AuthConfirm { mac: confirm_hex }) =
                read_plain_json::<HandshakeMsg>(&mut stream).await
            else {
                return;
            };
            let Ok(confirm_bytes) = hex::decode(&confirm_hex) else {
                return;
            };
            if !verify_hmac_sha256(
                &peer_key,
                &[
                    b"auth-confirm",
                    active_vh.as_bytes(),
                    &client_nonce,
                    &server_nonce,
                    device_id.as_bytes(),
                ],
                &confirm_bytes,
            ) {
                return;
            }
            {
                let mut state = inner.lock().unwrap_or_else(|e| e.into_inner());
                let sanitized = sanitize_device_name(&device_name);
                if let Some(peer) = state.persisted.peers.get_mut(&device_id) {
                    if peer.device_name != sanitized {
                        peer.device_name = sanitized;
                        let _ = state.persist();
                    }
                }
            }

            if let Ok(mut ch) = SecureChannel::new(stream, &s2c, &c2s) {
                let res = run_sync_session(
                    &mut ch,
                    &inner,
                    &draft_pending,
                    &device_id,
                    Some(peer_addr.to_string()),
                )
                .await;
                if let Err(err) = res {
                    update_peer_runtime(&inner, &device_id, "offline", None, Some(err));
                }
            }
        }
        _ => {}
    }
}

// ---------------------------------------------------------------------------
// Outbound sync & pairing clients
// ---------------------------------------------------------------------------

async fn connect_and_sync_peer(
    inner: &Arc<Mutex<InnerState>>,
    draft_pending: &Arc<AtomicBool>,
    peer_id: &str,
) -> Result<(), String> {
    let (addr, peer_key, shared_vh, self_id, self_name) = {
        let state = inner.lock().unwrap_or_else(|e| e.into_inner());
        let vh = state
            .vault_hash
            .clone()
            .ok_or_else(|| "No active vault".to_string())?;
        let peer = state
            .persisted
            .peers
            .get(peer_id)
            .ok_or_else(|| "Peer not found".to_string())?;
        if !peer.belongs_to_local_vault(&vh) {
            return Err("Peer belongs to a different vault".to_string());
        }
        // Use the shared vault hash agreed during pairing (supports cross-device vault IDs).
        let shared_vh = peer.vault_hash.clone();
        let addr = state
            .discovered
            .get(peer_id)
            .map(|d| d.addr.clone())
            .or_else(|| peer.last_addr.clone())
            .ok_or_else(|| "Waiting for device on Wi-Fi".to_string())?;
        let key = decode_key_hex(&peer.peer_key_hex)?;
        (
            addr,
            key,
            shared_vh,
            state.persisted.device_id.clone(),
            state.persisted.device_name.clone(),
        )
    };

    let mut stream =
        match tokio::time::timeout(Duration::from_secs(4), TcpStream::connect(&addr)).await {
            Ok(Ok(s)) => s,
            Ok(Err(e)) => {
                update_peer_runtime(inner, peer_id, "offline", None, Some(e.to_string()));
                return Err(format!("Could not reach {addr}: {e}"));
            }
            Err(_) => {
                update_peer_runtime(
                    inner,
                    peer_id,
                    "offline",
                    None,
                    Some("Timed out".to_string()),
                );
                return Err(format!("Timed out reaching {addr}"));
            }
        };

    let client_nonce = random_bytes::<32>()?;
    write_plain_json(
        &mut stream,
        &HandshakeMsg::AuthInit {
            v: PROTOCOL_VERSION,
            device_id: self_id.clone(),
            device_name: self_name,
            vault_hash: shared_vh.clone(),
            nonce: hex::encode(client_nonce),
        },
    )
    .await?;

    let resp = read_plain_json::<HandshakeMsg>(&mut stream).await?;
    let (server_device_id, server_nonce, server_mac_hex) = match resp {
        HandshakeMsg::AuthResp {
            ok: true,
            device_id,
            nonce,
            mac,
            ..
        } => (device_id, decode_key_hex(&nonce)?, mac),
        HandshakeMsg::AuthResp { error, .. } => {
            let msg = error.unwrap_or_else(|| "Authentication rejected by peer".to_string());
            update_peer_runtime(inner, peer_id, "offline", None, Some(msg.clone()));
            return Err(msg);
        }
        _ => return Err("Unexpected authentication response".to_string()),
    };

    if server_device_id != peer_id {
        return Err("Peer identity mismatch".to_string());
    }
    let server_mac = hex::decode(&server_mac_hex).map_err(|_| "Invalid server MAC".to_string())?;
    if !verify_hmac_sha256(
        &peer_key,
        &[
            b"auth-resp",
            shared_vh.as_bytes(),
            &client_nonce,
            &server_nonce,
            server_device_id.as_bytes(),
        ],
        &server_mac,
    ) {
        return Err("Peer authentication failed".to_string());
    }

    let confirm_mac = hmac_sha256(
        &peer_key,
        &[
            b"auth-confirm",
            shared_vh.as_bytes(),
            &client_nonce,
            &server_nonce,
            self_id.as_bytes(),
        ],
    )?;
    write_plain_json(
        &mut stream,
        &HandshakeMsg::AuthConfirm {
            mac: hex::encode(confirm_mac),
        },
    )
    .await?;

    let (c2s, s2c) = derive_session_keys(&peer_key, &client_nonce, &server_nonce)?;
    let mut channel = SecureChannel::new(stream, &c2s, &s2c)?;
    run_sync_session(&mut channel, inner, draft_pending, peer_id, Some(addr)).await
}

async fn perform_pairing_client(
    inner: Arc<Mutex<InnerState>>,
    draft_pending: Arc<AtomicBool>,
    addr: String,
    pin: Option<String>,
    qr_secret_hex: Option<String>,
) -> Result<LanSyncStateSnapshot, String> {
    let (active_vh, self_id, self_name, peer_count) = {
        let state = inner.lock().unwrap_or_else(|e| e.into_inner());
        let vh = state
            .vault_hash
            .clone()
            .ok_or_else(|| "Open a vault before pairing.".to_string())?;
        (
            vh,
            state.persisted.device_id.clone(),
            state.persisted.device_name.clone(),
            state.persisted.peers.len(),
        )
    };
    if addr.trim().is_empty() {
        return Err("Enter the host device address (for example 192.168.1.42:51234).".to_string());
    }
    if peer_count >= MAX_PEERS {
        return Err(format!("Maximum of {MAX_PEERS} paired devices reached."));
    }

    let (mode, pairing_key) = if let Some(secret_hex) = qr_secret_hex {
        ("qr".to_string(), decode_key_hex(&secret_hex)?)
    } else if let Some(pin_val) = pin {
        ("pin".to_string(), derive_pin_key(&pin_val)?)
    } else {
        return Err("Provide either a 6-digit PIN or a pairing QR code.".to_string());
    };

    let mut stream = tokio::time::timeout(Duration::from_secs(6), TcpStream::connect(&addr))
        .await
        .map_err(|_| {
            format!("Timed out connecting to {addr}. Make sure both devices are on the same Wi-Fi.")
        })?
        .map_err(|e| format!("Could not connect to {addr}: {e}"))?;

    let client_nonce = random_bytes::<32>()?;
    let client_nonce_hex = hex::encode(client_nonce);
    let mac = hmac_sha256(
        &pairing_key,
        &[
            b"pair-req",
            active_vh.as_bytes(),
            client_nonce_hex.as_bytes(),
            self_id.as_bytes(),
        ],
    )?;

    write_plain_json(
        &mut stream,
        &HandshakeMsg::PairReq {
            v: PROTOCOL_VERSION,
            mode,
            device_id: self_id.clone(),
            device_name: self_name,
            vault_hash: active_vh.clone(),
            client_nonce: client_nonce_hex,
            mac: hex::encode(mac),
        },
    )
    .await?;

    let resp = read_plain_json::<HandshakeMsg>(&mut stream).await?;
    let (ct_hex, nonce_hex) = match resp {
        HandshakeMsg::PairResp {
            ok: true,
            ciphertext_hex: Some(ct),
            nonce_hex: Some(n),
            ..
        } => (ct, n),
        HandshakeMsg::PairResp { error, .. } => {
            return Err(error.unwrap_or_else(|| "Pairing rejected by host.".to_string()));
        }
        _ => return Err("Unexpected pairing response.".to_string()),
    };

    let ciphertext = hex::decode(&ct_hex).map_err(|_| "Invalid pairing grant".to_string())?;
    let nonce_bytes = hex::decode(&nonce_hex).map_err(|_| "Invalid pairing nonce".to_string())?;
    if nonce_bytes.len() != 12 {
        return Err("Invalid pairing nonce length".to_string());
    }
    let cipher = Aes256Gcm::new_from_slice(&pairing_key)
        .map_err(|_| "Invalid pairing cipher".to_string())?;
    let grant_plain = cipher
        .decrypt(Nonce::from_slice(&nonce_bytes), ciphertext.as_slice())
        .map_err(|_| "Could not decrypt pairing response.".to_string())?;
    let grant: PairGrantPayload =
        serde_json::from_slice(&grant_plain).map_err(|e| format!("Invalid grant: {e}"))?;

    let peer_key = decode_key_hex(&grant.peer_key_hex)?;
    let server_nonce = decode_key_hex(&grant.server_nonce)?;

    let server_id = grant.server_device_id.clone();
    if !is_valid_device_id(&server_id) {
        return Err("Host returned an invalid device identifier.".to_string());
    }
    if server_id == self_id {
        return Err("Cannot pair a device with itself.".to_string());
    }
    {
        let pair_vh = if grant.pair_vault_hash.is_empty() {
            active_vh.clone()
        } else {
            grant.pair_vault_hash
        };
        let mut state = inner.lock().unwrap_or_else(|e| e.into_inner());
        state.persisted.peers.insert(
            server_id.clone(),
            PeerRecord {
                device_id: server_id.clone(),
                device_name: sanitize_device_name(&grant.server_device_name),
                vault_hash: pair_vh,
                local_vault_hash: active_vh,
                peer_key_hex: grant.peer_key_hex,
                last_addr: Some(addr.clone()),
                paired_at: now_iso(),
                last_sync_at: None,
                base_hashes: HashMap::new(),
            },
        );
        state.persist()?;
        state.emit_snapshot();
    }

    let (c2s, s2c) = derive_session_keys(&peer_key, &client_nonce, &server_nonce)?;
    let mut channel = SecureChannel::new(stream, &c2s, &s2c)?;
    if let Err(err) =
        run_sync_session(&mut channel, &inner, &draft_pending, &server_id, Some(addr)).await
    {
        update_peer_runtime(&inner, &server_id, "offline", None, Some(err));
    }

    let state = inner.lock().unwrap_or_else(|e| e.into_inner());
    Ok(state.snapshot())
}

// ---------------------------------------------------------------------------
// Cross-platform UDP LAN broadcast discovery (Android, iOS, Windows, macOS, Linux)
// ---------------------------------------------------------------------------

fn start_udp_discovery(
    inner: Arc<Mutex<InnerState>>,
    sync_notify: Arc<Notify>,
    stop: Arc<AtomicBool>,
    port: u16,
    device_id: String,
    device_name: String,
    vault_hash: String,
    local_ip: IpAddr,
) -> Option<std::thread::JoinHandle<()>> {
    let sock = UdpSocket::bind(("0.0.0.0", DISCOVERY_UDP_PORT))
        .or_else(|_| UdpSocket::bind("0.0.0.0:0"))
        .ok()?;
    let _ = sock.set_broadcast(true);
    let _ = sock.set_read_timeout(Some(Duration::from_millis(500)));

    let beacon_bytes = serde_json::to_vec(&UdpBeacon {
        v: PROTOCOL_VERSION,
        id: device_id.clone(),
        n: device_name,
        p: port,
        vh: vault_hash,
    })
    .ok()?;

    let targets: Vec<SocketAddr> = {
        let mut list = vec![SocketAddr::from(([255, 255, 255, 255], DISCOVERY_UDP_PORT))];
        if let Some(sub) = subnet_broadcast_addr(local_ip) {
            list.push(sub);
        }
        list
    };

    Some(std::thread::spawn(move || {
        let mut buf = [0u8; 2048];
        let mut last_send_ms: u64 = 0;

        while !stop.load(Ordering::Relaxed) {
            let now = now_ms();
            if now.saturating_sub(last_send_ms) >= DISCOVERY_INTERVAL_MS {
                last_send_ms = now;
                for target in &targets {
                    let _ = sock.send_to(&beacon_bytes, target);
                }
                // Prune peers we have not heard from recently.
                let mut state = inner.lock().unwrap_or_else(|e| e.into_inner());
                let before = state.discovered.len();
                state.discovered.retain(|_, d| {
                    d.last_seen_ms == 0 || now.saturating_sub(d.last_seen_ms) <= DISCOVERY_TTL_MS
                });
                if state.discovered.len() != before {
                    state.emit_snapshot();
                }
            }

            if let Ok((len, src)) = sock.recv_from(&mut buf) {
                if src.ip().is_loopback() || src.ip().is_unspecified() {
                    continue;
                }
                let Ok(beacon) = serde_json::from_slice::<UdpBeacon>(&buf[..len]) else {
                    continue;
                };
                if beacon.v != PROTOCOL_VERSION
                    || beacon.p == 0
                    || !is_valid_device_id(&beacon.id)
                    || beacon.id == device_id
                {
                    continue;
                }
                let addr = SocketAddr::new(src.ip(), beacon.p).to_string();
                let clean_name = sanitize_device_name(&beacon.n);
                let seen_now = now_ms();

                let (changed, should_sync) = {
                    let mut state = inner.lock().unwrap_or_else(|e| e.into_inner());
                    let prev = state.discovered.get(&beacon.id);
                    let changed = match prev {
                        Some(p) => {
                            p.addr != addr
                                || p.device_name != clean_name
                                || p.vault_hash != beacon.vh
                        }
                        None => true,
                    };
                    state.discovered.insert(
                        beacon.id.clone(),
                        DiscoveredEntry {
                            device_id: beacon.id.clone(),
                            device_name: clean_name,
                            addr,
                            vault_hash: beacon.vh,
                            fullname: format!("udp:{}", beacon.id),
                            last_seen_ms: seen_now,
                        },
                    );
                    if changed {
                        state.emit_snapshot();
                    }
                    let should_sync = changed && state.persisted.peers.contains_key(&beacon.id);
                    (changed, should_sync)
                };
                if should_sync {
                    sync_notify.notify_one();
                }
                let _ = changed;
            }
        }
    }))
}

// ---------------------------------------------------------------------------
// mDNS discovery (desktop targets)
// ---------------------------------------------------------------------------

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn start_mdns(
    inner: Arc<Mutex<InnerState>>,
    sync_notify: Arc<Notify>,
    port: u16,
    device_id: String,
    device_name: String,
    vault_hash: String,
) -> Option<(mdns_sd::ServiceDaemon, std::thread::JoinHandle<()>)> {
    let daemon = mdns_sd::ServiceDaemon::new().ok()?;
    let short_id = &device_id[..device_id.len().min(8)];
    let instance_name = format!("tb-{short_id}");
    let host_name = format!("tb-{short_id}.local.");
    let mut props = HashMap::new();
    props.insert("v".to_string(), PROTOCOL_VERSION.to_string());
    props.insert("id".to_string(), device_id.clone());
    props.insert("n".to_string(), device_name);
    props.insert("vh".to_string(), vault_hash.clone());

    if let Ok(service_info) = mdns_sd::ServiceInfo::new(
        MDNS_SERVICE_TYPE,
        &instance_name,
        &host_name,
        "",
        port,
        props,
    ) {
        let _ = daemon.register(service_info.enable_addr_auto());
    }

    let Ok(rx) = daemon.browse(MDNS_SERVICE_TYPE) else {
        let _ = daemon.shutdown();
        return None;
    };

    let thread = std::thread::spawn(move || {
        while let Ok(event) = rx.recv() {
            match event {
                mdns_sd::ServiceEvent::ServiceResolved(resolved) => {
                    let props = resolved.get_properties();
                    let Some(id_prop) = props.get("id") else {
                        continue;
                    };
                    let id = id_prop.val_str().to_string();
                    if id.is_empty() || id == device_id {
                        continue;
                    }
                    let vh = props
                        .get("vh")
                        .map(|p| p.val_str().to_string())
                        .unwrap_or_default();
                    let name = props
                        .get("n")
                        .map(|p| p.val_str().to_string())
                        .filter(|s| !s.is_empty())
                        .unwrap_or_else(|| "Threadboard device".to_string());

                    // Prefer LAN IPv4 over IPv6 / loopback.
                    let mut chosen_ip: Option<IpAddr> = None;
                    for scoped in resolved.get_addresses() {
                        let ip = scoped.to_ip_addr();
                        if ip.is_loopback() || ip.is_unspecified() {
                            continue;
                        }
                        if ip.is_ipv4() {
                            chosen_ip = Some(ip);
                            break;
                        }
                        if chosen_ip.is_none() {
                            chosen_ip = Some(ip);
                        }
                    }
                    let Some(ip) = chosen_ip else {
                        continue;
                    };
                    let addr = SocketAddr::new(ip, resolved.get_port()).to_string();
                    let fullname = resolved.get_fullname().to_string();

                    let should_sync = {
                        let mut state = inner.lock().unwrap_or_else(|e| e.into_inner());
                        state.discovered.insert(
                            id.clone(),
                            DiscoveredEntry {
                                device_id: id.clone(),
                                device_name: name,
                                addr,
                                vault_hash: vh,
                                fullname,
                                last_seen_ms: now_ms(),
                            },
                        );
                        state.emit_snapshot();
                        state.persisted.peers.contains_key(&id)
                    };
                    if should_sync {
                        sync_notify.notify_one();
                    }
                }
                mdns_sd::ServiceEvent::ServiceRemoved(_ty, fullname) => {
                    let mut state = inner.lock().unwrap_or_else(|e| e.into_inner());
                    let before = state.discovered.len();
                    state.discovered.retain(|_, d| d.fullname != fullname);
                    if state.discovered.len() != before {
                        state.emit_snapshot();
                    }
                }
                _ => {}
            }
        }
    });

    Some((daemon, thread))
}

// ---------------------------------------------------------------------------
// Tauri commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn lan_sync_start(
    app: AppHandle,
    state: tauri::State<'_, LanSyncState>,
    vault_id: String,
    vault_root: String,
) -> Result<LanSyncStateSnapshot, String> {
    let root_path = PathBuf::from(&vault_root);
    if !root_path.is_dir() {
        return Err(format!("Vault folder is not accessible: {vault_root}"));
    }
    let inner = state.ensure_inner(&app);
    let vh = vault_hash(&vault_id);

    // If already running for the exact same vault and root, just return current state.
    {
        let s = inner.lock().unwrap_or_else(|e| e.into_inner());
        if s.status == "running"
            && s.vault_id.as_deref() == Some(vault_id.as_str())
            && s.vault_root.as_deref() == Some(root_path.as_path())
        {
            return Ok(s.snapshot());
        }
    }

    state.stop_tasks();

    let listener = TcpListener::bind("0.0.0.0:0")
        .await
        .map_err(|e| format!("Could not open LAN sync port: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Could not read local port: {e}"))?
        .port();
    let local_ip = detect_local_ip();
    let listen_addr = SocketAddr::new(local_ip, port).to_string();

    let (device_id, device_name) = {
        let mut s = inner.lock().unwrap_or_else(|e| e.into_inner());
        s.vault_id = Some(vault_id);
        s.vault_hash = Some(vh.clone());
        s.vault_root = Some(root_path);
        s.listen_addr = Some(listen_addr);
        s.status = "running".to_string();
        s.last_error = None;
        s.active_pairing = None;
        s.conflicts.clear();
        s.hash_cache.clear();
        s.peer_runtime.clear();
        (
            s.persisted.device_id.clone(),
            s.persisted.device_name.clone(),
        )
    };

    // Start cross-platform UDP LAN broadcast discovery (Android, iOS, desktop).
    let udp_stop = Arc::new(AtomicBool::new(false));
    let udp_task = start_udp_discovery(
        Arc::clone(&inner),
        Arc::clone(&state.sync_notify),
        Arc::clone(&udp_stop),
        port,
        device_id.clone(),
        device_name.clone(),
        vh.clone(),
        local_ip,
    );
    let udp_active = udp_task.is_some();

    // Start mDNS discovery on desktop targets as a complementary channel.
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let mdns_pair = start_mdns(
        Arc::clone(&inner),
        Arc::clone(&state.sync_notify),
        port,
        device_id,
        device_name,
        vh,
    );
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let (mdns, mdns_task, discovery_active) = match mdns_pair {
        Some((d, t)) => (Some(d), Some(t), true),
        None => (None, None, udp_active),
    };
    #[cfg(any(target_os = "android", target_os = "ios"))]
    let discovery_active = {
        let _ = (&device_id, &device_name);
        udp_active
    };

    {
        let mut s = inner.lock().unwrap_or_else(|e| e.into_inner());
        s.discovery_active = discovery_active;
        s.emit_snapshot();
    }

    // Inbound TCP accept loop.
    let inner_srv = Arc::clone(&inner);
    let draft_srv = Arc::clone(&state.draft_pending);
    let server = tauri::async_runtime::spawn(async move {
        loop {
            match listener.accept().await {
                Ok((stream, addr)) => {
                    let i = Arc::clone(&inner_srv);
                    let d = Arc::clone(&draft_srv);
                    tauri::async_runtime::spawn(handle_inbound_connection(stream, addr, i, d));
                }
                Err(_) => {
                    tokio::time::sleep(Duration::from_millis(200)).await;
                }
            }
        }
    });

    // Periodic + wakeup outbound auto-reconnect sync loop.
    let inner_loop = Arc::clone(&inner);
    let draft_loop = Arc::clone(&state.draft_pending);
    let notify_loop = Arc::clone(&state.sync_notify);
    let sync_loop = tauri::async_runtime::spawn(async move {
        loop {
            let peer_ids: Vec<String> = {
                let s = inner_loop.lock().unwrap_or_else(|e| e.into_inner());
                let Some(active_vh) = s.vault_hash.as_deref() else {
                    break;
                };
                s.persisted
                    .peers
                    .values()
                    .filter(|p| p.belongs_to_local_vault(active_vh))
                    .map(|p| p.device_id.clone())
                    .collect()
            };
            for peer_id in peer_ids {
                let _ = connect_and_sync_peer(&inner_loop, &draft_loop, &peer_id).await;
            }
            tokio::select! {
                _ = notify_loop.notified() => {}
                _ = tokio::time::sleep(Duration::from_secs(SYNC_INTERVAL_SECS)) => {}
            }
        }
    });

    {
        let mut guard = state.tasks.lock().unwrap_or_else(|e| e.into_inner());
        *guard = Some(RunningTasks {
            server,
            sync_loop,
            udp_stop,
            udp_task,
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            mdns,
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            mdns_task,
        });
    }

    let s = inner.lock().unwrap_or_else(|e| e.into_inner());
    Ok(s.snapshot())
}

#[tauri::command]
pub async fn lan_sync_stop(state: tauri::State<'_, LanSyncState>) -> Result<(), String> {
    state.stop_tasks();
    let guard = state.inner.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(inner) = guard.as_ref() {
        let mut s = inner.lock().unwrap_or_else(|e| e.into_inner());
        s.status = "idle".to_string();
        s.listen_addr = None;
        s.discovery_active = false;
        s.active_pairing = None;
        s.emit_snapshot();
    }
    Ok(())
}

#[tauri::command]
pub async fn lan_sync_get_state(
    app: AppHandle,
    state: tauri::State<'_, LanSyncState>,
) -> Result<LanSyncStateSnapshot, String> {
    let inner = state.ensure_inner(&app);
    let s = inner.lock().unwrap_or_else(|e| e.into_inner());
    Ok(s.snapshot())
}

#[tauri::command]
pub async fn lan_sync_now(state: tauri::State<'_, LanSyncState>) -> Result<(), String> {
    state.sync_notify.notify_one();
    Ok(())
}

#[tauri::command]
pub async fn lan_sync_set_draft_pending(
    state: tauri::State<'_, LanSyncState>,
    pending: bool,
) -> Result<(), String> {
    state.draft_pending.store(pending, Ordering::Relaxed);
    Ok(())
}

#[tauri::command]
pub async fn lan_sync_create_pairing(
    app: AppHandle,
    state: tauri::State<'_, LanSyncState>,
) -> Result<LanSyncPairingInfo, String> {
    let inner = state.ensure_inner(&app);
    let pin = random_pin()?;
    let secret = random_bytes::<32>()?;
    let expires_at_ms = now_ms() + PAIRING_TTL_MS;

    let mut s = inner.lock().unwrap_or_else(|e| e.into_inner());
    let vh = s
        .vault_hash
        .clone()
        .ok_or_else(|| "Open a vault on disk before pairing a device.".to_string())?;
    let addr = s
        .listen_addr
        .clone()
        .ok_or_else(|| "LAN sync listener is not running yet.".to_string())?;

    let qr = PairingQrPayload {
        v: PROTOCOL_VERSION,
        a: addr.clone(),
        p: pin.clone(),
        s: hex::encode(secret),
        v_h: vh,
        id: s.persisted.device_id.clone(),
        n: s.persisted.device_name.clone(),
    };
    let qr_payload = format!(
        "TB2:{}",
        serde_json::to_string(&qr).map_err(|e| format!("QR encode error: {e}"))?
    );

    s.active_pairing = Some(ActivePairing {
        pin: pin.clone(),
        secret,
        qr_payload: qr_payload.clone(),
        expires_at_ms,
        attempts_left: PAIRING_MAX_ATTEMPTS,
    });
    s.emit_snapshot();

    Ok(LanSyncPairingInfo {
        pin,
        qr_payload,
        addr,
        expires_at_ms,
        attempts_left: PAIRING_MAX_ATTEMPTS,
    })
}

#[tauri::command]
pub async fn lan_sync_cancel_pairing(
    app: AppHandle,
    state: tauri::State<'_, LanSyncState>,
) -> Result<(), String> {
    let inner = state.ensure_inner(&app);
    let mut s = inner.lock().unwrap_or_else(|e| e.into_inner());
    s.active_pairing = None;
    s.emit_snapshot();
    Ok(())
}

#[tauri::command]
pub async fn lan_sync_pair(
    app: AppHandle,
    state: tauri::State<'_, LanSyncState>,
    addr: String,
    pin: Option<String>,
    qr_secret_hex: Option<String>,
) -> Result<LanSyncStateSnapshot, String> {
    let inner = state.ensure_inner(&app);
    let draft = Arc::clone(&state.draft_pending);
    perform_pairing_client(inner, draft, addr.trim().to_string(), pin, qr_secret_hex).await
}

#[tauri::command]
pub async fn lan_sync_remove_peer(
    app: AppHandle,
    state: tauri::State<'_, LanSyncState>,
    device_id: String,
) -> Result<LanSyncStateSnapshot, String> {
    let inner = state.ensure_inner(&app);
    let mut s = inner.lock().unwrap_or_else(|e| e.into_inner());
    s.persisted.peers.remove(&device_id);
    s.peer_runtime.remove(&device_id);
    s.persist()?;
    s.emit_snapshot();
    Ok(s.snapshot())
}

#[tauri::command]
pub async fn lan_sync_default_root(app: AppHandle, vault_id: String) -> Result<String, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("App data dir unavailable: {e}"))?;
    let safe_id: String = vault_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(48)
        .collect();
    let folder = if safe_id.is_empty() {
        "default-vault".to_string()
    } else {
        safe_id
    };
    let path = base.join("lan-sync-vaults").join(folder);
    fs::create_dir_all(&path).map_err(|e| format!("Could not prepare sync folder: {e}"))?;
    let canonical = path.canonicalize().unwrap_or(path);
    Ok(canonical.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn lan_sync_rename_device(
    app: AppHandle,
    state: tauri::State<'_, LanSyncState>,
    name: String,
) -> Result<LanSyncStateSnapshot, String> {
    let trimmed: String = name.trim().chars().take(48).collect();
    if trimmed.is_empty() {
        return Err("Device name cannot be empty.".to_string());
    }
    let inner = state.ensure_inner(&app);
    let mut s = inner.lock().unwrap_or_else(|e| e.into_inner());
    s.persisted.device_name = trimmed;
    s.persist()?;
    s.emit_snapshot();
    Ok(s.snapshot())
}

// ---------------------------------------------------------------------------
// Unit tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(path: &str, hash: &str, mtime_ms: u64) -> SyncFileEntry {
        SyncFileEntry {
            path: path.to_string(),
            hash: hash.to_string(),
            mtime_ms,
            size: 10,
        }
    }

    #[test]
    fn compute_sync_plan_covers_pull_push_delete_and_conflicts() {
        let mut local = HashMap::new();
        let mut remote = HashMap::new();
        let mut base = HashMap::new();

        // Identical
        local.insert("same.md".into(), entry("same.md", "h1", 10));
        remote.insert("same.md".into(), entry("same.md", "h1", 10));

        // Remote created
        remote.insert("rnew.md".into(), entry("rnew.md", "r1", 10));

        // Local created
        local.insert("lnew.md".into(), entry("lnew.md", "l1", 10));

        // Remote updated only
        local.insert("rup.md".into(), entry("rup.md", "b1", 10));
        remote.insert("rup.md".into(), entry("rup.md", "b2", 20));
        base.insert("rup.md".into(), "b1".into());

        // Local updated only
        local.insert("lup.md".into(), entry("lup.md", "c2", 20));
        remote.insert("lup.md".into(), entry("lup.md", "c1", 10));
        base.insert("lup.md".into(), "c1".into());

        // Remote deleted, local unchanged -> delete local
        local.insert("del.md".into(), entry("del.md", "d1", 10));
        base.insert("del.md".into(), "d1".into());

        // Remote deleted, local edited -> preserve & push local (plus conflict note)
        local.insert("keep.md".into(), entry("keep.md", "k2", 20));
        base.insert("keep.md".into(), "k1".into());

        // Both edited since base -> conflict copy
        local.insert("both.md".into(), entry("both.md", "x2", 20));
        remote.insert("both.md".into(), entry("both.md", "x3", 25));
        base.insert("both.md".into(), "x1".into());

        let plan = compute_sync_plan(&local, &remote, &base);
        assert_eq!(plan.pull, vec!["rnew.md", "rup.md"]);
        assert_eq!(plan.push, vec!["keep.md", "lnew.md", "lup.md"]);
        assert_eq!(plan.delete_local, vec!["del.md"]);
        assert_eq!(plan.conflicts, vec!["both.md"]);
    }

    #[test]
    fn conflict_resolution_winner_is_symmetric() {
        let older = entry("note.md", "aaa", 100);
        let newer = entry("note.md", "bbb", 200);
        assert!(should_accept_remote_conflict(&older, &newer));
        assert!(!should_accept_remote_conflict(&newer, &older));

        // Same timestamp tie-breaks deterministically by hash.
        let low = entry("note.md", "111", 100);
        let high = entry("note.md", "222", 100);
        assert!(should_accept_remote_conflict(&low, &high));
        assert!(!should_accept_remote_conflict(&high, &low));
    }

    #[test]
    fn device_id_and_name_validation() {
        assert!(is_valid_device_id("ab12CD-34_ef"));
        assert!(!is_valid_device_id(""));
        assert!(!is_valid_device_id("bad id with spaces"));
        assert!(!is_valid_device_id(&"a".repeat(65)));
        assert_eq!(sanitize_device_name("   "), "Threadboard device");
        assert_eq!(sanitize_device_name(&"x".repeat(60)).len(), 48);
    }

    #[test]
    fn zstd_roundtrip_and_skip_small() {
        let small = b"hi";
        let (flag, body) = compress_payload(small);
        assert_eq!(flag, 0);
        assert_eq!(decompress_payload(flag, &body).unwrap(), small);

        let large = "Threadboard note content repeated. ".repeat(100);
        let (flag, body) = compress_payload(large.as_bytes());
        assert_eq!(flag, FLAG_ZSTD);
        assert!(body.len() < large.len());
        assert_eq!(decompress_payload(flag, &body).unwrap(), large.as_bytes());
    }

    #[test]
    fn pin_and_session_key_derivation_deterministic() {
        let k1 = derive_pin_key("482 917").unwrap();
        let k2 = derive_pin_key("482917").unwrap();
        assert_eq!(k1, k2);
        let k3 = derive_pin_key("111111").unwrap();
        assert_ne!(k1, k3);

        let n1 = [1u8; 32];
        let n2 = [2u8; 32];
        let (c2s, s2c) = derive_session_keys(&k1, &n1, &n2).unwrap();
        assert_ne!(c2s, s2c);
        assert_eq!(derive_session_keys(&k1, &n1, &n2).unwrap(), (c2s, s2c));
    }

    #[test]
    fn conflict_path_preserves_extension() {
        let p = build_conflict_path("notes/journal.md", "AB12CD34");
        assert!(p.starts_with("notes/journal.conflict-ab12cd-"));
        assert!(p.ends_with(".md"));
    }

    #[test]
    fn format_unix_iso_known_epoch() {
        assert_eq!(format_unix_iso(0), "1970-01-01T00:00:00Z");
        assert_eq!(format_unix_iso(1_700_000_000), "2023-11-14T22:13:20Z");
    }

    #[tokio::test]
    async fn secure_channel_roundtrip_and_rejects_replay() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let shared = [7u8; 32];
        let n1 = [1u8; 32];
        let n2 = [2u8; 32];
        let (c2s, s2c) = derive_session_keys(&shared, &n1, &n2).unwrap();

        let server = tokio::spawn(async move {
            let (sock, _) = listener.accept().await.unwrap();
            let mut rx = SecureChannel::new(sock, &s2c, &c2s).unwrap();
            let msg: SyncMsg = rx.recv_json().await.unwrap();
            match msg {
                SyncMsg::Done { applied, .. } => assert_eq!(applied, 3),
                _ => panic!("unexpected msg"),
            }
            // Second read with tampered/replayed sequence must fail.
            assert!(rx.recv_json::<SyncMsg>().await.is_err());
        });

        let client_sock = TcpStream::connect(addr).await.unwrap();
        let mut tx = SecureChannel::new(client_sock, &c2s, &s2c).unwrap();
        tx.send_json(&SyncMsg::Done {
            applied: 3,
            conflicts: vec![],
        })
        .await
        .unwrap();
        // Reset sequence to simulate replay of seq=0.
        tx.tx_seq = 0;
        tx.send_json(&SyncMsg::Done {
            applied: 3,
            conflicts: vec![],
        })
        .await
        .unwrap();
        server.await.unwrap();
    }
}
