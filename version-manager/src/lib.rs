//! Standalone encrypted local node version manager for Threadboard vaults.
//!
//! Wire-compatible with `lib/vault-version-manager.ts`:
//! - `.threadboard/history/.key`: 32 random bytes, base64url (no padding)
//! - AES-256-GCM key derived via HKDF-SHA256(salt = vault_id, info = HKDF_INFO)
//! - Envelope: `"TBVH" | version(1) | compression(0|1) | iv(12) | ciphertext||tag`
//! - zlib deflate (level 6) when smaller than plaintext
//! - `index.enc`: sealed JSON `{ schemaVersion: 2, nodes: { path: [entry] } }`
//! - `objects/<sha256-hex>.enc`: sealed UTF-8 snapshot, content-addressed
//!
//! Mirrors Obsidian's `file-recovery` cadence (5-minute auto throttle, 60-second
//! pending resave, exact-content dedup, 7-day retention, `forceAdd` on restore)
//! while storing compressed encrypted blobs instead of raw Markdown.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use anyhow::{anyhow, bail, Context, Result};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use flate2::read::ZlibDecoder;
use flate2::write::ZlibEncoder;
use flate2::Compression;
use hkdf::Hkdf;
use rand::RngExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};

pub const CONFIG_DIR_NAME: &str = ".threadboard";
pub const HISTORY_DIR_NAME: &str = "history";
pub const OBJECTS_DIR_NAME: &str = "objects";
pub const INDEX_FILE_NAME: &str = "index.enc";
pub const KEY_FILE_NAME: &str = ".key";
pub const LEGACY_INDEX_FILE_NAME: &str = "index.json";

pub const AUTO_INTERVAL_MS: i64 = 5 * 60 * 1_000;
pub const RESAVE_INTERVAL_MS: i64 = 60 * 1_000;
pub const CLEANUP_INTERVAL_MS: i64 = 60 * 60 * 1_000;
pub const KEEP_DAYS: u32 = 7;
pub const MAX_PER_NODE: usize = 30;
pub const LABEL_MAX_LENGTH: usize = 60;
pub const MAX_WORD_COUNT_SAMPLE_CHARS: usize = 200_000;

const ENVELOPE_MAGIC: &[u8; 4] = b"TBVH";
const ENVELOPE_VERSION: u8 = 1;
const ENVELOPE_HEADER_BYTES: usize = 4 + 1 + 1 + 12;
const GCM_TAG_BYTES: usize = 16;
const HKDF_INFO: &str = "ThreadboardLocalVersionHistory:v1";

/// One version of a vault node, referenced by the SHA-256 of its plaintext.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NodeVersionEntry {
    pub hash: String,
    pub timestamp: String,
    pub size: u64,
    #[serde(rename = "storedSize", skip_serializing_if = "Option::is_none")]
    pub stored_size: Option<u64>,
    #[serde(rename = "wordCount")]
    pub word_count: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct NodeVersionIndex {
    #[serde(rename = "schemaVersion")]
    pub schema_version: u32,
    pub nodes: BTreeMap<String, Vec<NodeVersionEntry>>,
}

impl Default for NodeVersionIndex {
    fn default() -> Self {
        Self {
            schema_version: 2,
            nodes: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Default)]
pub struct RecordOptions {
    pub manual: bool,
    pub label: Option<String>,
    pub word_count: Option<u64>,
    /// Bypass the auto throttle (used when restoring a version).
    pub force: bool,
    /// Skip the throttle while preserving exact-content dedup (pending resave).
    pub bypass_throttle: bool,
    pub now_ms: Option<i64>,
}

#[derive(Debug)]
pub struct ListResult {
    pub entries: Vec<NodeVersionEntry>,
    pub disk_available: bool,
}

#[derive(Debug, Default)]
struct RuntimeState {
    last_auto_snapshot_ms: HashMap<String, i64>,
    pending_paths: HashSet<String>,
}

/// Seals bytes as `TBVH` + version + compression flag + 12-byte IV + AES-256-GCM ciphertext||tag.
pub fn seal_bytes(key: &Aes256Gcm, plaintext: &[u8]) -> Result<Vec<u8>> {
    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::new(6));
    encoder.write_all(plaintext)?;
    let compressed = encoder.finish()?;
    let use_compression = compressed.len() < plaintext.len();
    let body = if use_compression {
        &compressed
    } else {
        plaintext
    };

    let mut iv = [0u8; 12];
    rand::rng().fill(&mut iv);
    let nonce = Nonce::from(iv);
    let ciphertext = key
        .encrypt(&nonce, body)
        .map_err(|_| anyhow!("AES-256-GCM encryption failed"))?;

    let mut out = Vec::with_capacity(ENVELOPE_HEADER_BYTES + ciphertext.len());
    out.extend_from_slice(ENVELOPE_MAGIC);
    out.push(ENVELOPE_VERSION);
    out.push(u8::from(use_compression));
    out.extend_from_slice(&iv);
    out.extend_from_slice(&ciphertext);
    Ok(out)
}

/// Verifies and opens an envelope produced by [`seal_bytes`] or the TypeScript manager.
pub fn open_bytes(key: &Aes256Gcm, envelope: &[u8]) -> Result<Vec<u8>> {
    if envelope.len() < ENVELOPE_HEADER_BYTES + GCM_TAG_BYTES
        || &envelope[0..4] != ENVELOPE_MAGIC
        || envelope[4] != ENVELOPE_VERSION
        || (envelope[5] != 0 && envelope[5] != 1)
    {
        bail!("Invalid encrypted version envelope.");
    }
    let mut iv = [0u8; 12];
    iv.copy_from_slice(&envelope[6..18]);
    let nonce = Nonce::from(iv);
    let body = key
        .decrypt(&nonce, &envelope[ENVELOPE_HEADER_BYTES..])
        .map_err(|_| {
            anyhow!("Failed to decrypt encrypted version (wrong key or corrupted data).")
        })?;

    if envelope[5] == 1 {
        let mut decoder = ZlibDecoder::new(body.as_slice());
        let mut plain = Vec::new();
        decoder.read_to_end(&mut plain)?;
        Ok(plain)
    } else {
        Ok(body)
    }
}

pub fn sha256_hex(content: &str) -> String {
    let digest = Sha256::digest(content.as_bytes());
    hex::encode(digest)
}

pub fn is_safe_vault_path(raw_path: &str) -> bool {
    if raw_path.chars().any(|c| (c as u32) < 0x20 || c == '\u{7f}') {
        return false;
    }
    let trimmed = raw_path.trim();
    if trimmed.is_empty()
        || trimmed.starts_with("//")
        || trimmed.starts_with("\\\\")
        || trimmed.len() >= 2
            && trimmed.as_bytes()[0].is_ascii_alphabetic()
            && trimmed.as_bytes()[1] == b':'
    {
        return false;
    }
    if let Some(colon) = trimmed.find(':') {
        let scheme = &trimmed[..colon];
        if !scheme.is_empty()
            && scheme.as_bytes()[0].is_ascii_alphabetic()
            && scheme
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'-' | b'.'))
        {
            return false;
        }
    }

    let mut segments = 0usize;
    for raw_segment in trimmed.replace('\\', "/").split('/') {
        let seg = raw_segment.trim();
        if seg.is_empty() {
            continue;
        }
        if seg == "." || seg == ".." || seg.starts_with('.') || seg.ends_with('.') {
            return false;
        }
        if seg.contains(|c: char| matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*')) {
            return false;
        }
        let lower = seg.to_ascii_lowercase();
        let base = lower.split('.').next().unwrap_or("");
        if matches!(base, "con" | "prn" | "aux" | "nul")
            || (base.len() == 4
                && matches!(&base[..3], "com" | "lpt")
                && base.as_bytes()[3].is_ascii_digit()
                && base.as_bytes()[3] != b'0')
        {
            return false;
        }
        segments += 1;
    }
    segments > 0
}

fn clean_path(raw_path: &str) -> Result<String> {
    if !is_safe_vault_path(raw_path) {
        bail!("Invalid vault node path.");
    }
    Ok(raw_path
        .trim()
        .replace('\\', "/")
        .split('/')
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("/"))
}

fn is_versioned_node(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    lower.ends_with(".md") || lower.ends_with(".canvas")
}

fn quick_word_count(content: &str) -> u64 {
    content
        .chars()
        .take(MAX_WORD_COUNT_SAMPLE_CHARS)
        .collect::<String>()
        .split_whitespace()
        .count() as u64
}

/// Parses an ISO-8601 UTC timestamp as emitted by `Date.prototype.toISOString()`.
pub fn parse_iso_millis(iso: &str) -> Option<i64> {
    let bytes = iso.as_bytes();
    if bytes.len() < 20
        || bytes[4] != b'-'
        || bytes[7] != b'-'
        || bytes[10] != b'T'
        || bytes[13] != b':'
        || bytes[16] != b':'
    {
        return None;
    }
    let num = |start: usize, len: usize| -> Option<i64> {
        std::str::from_utf8(&bytes[start..start + len])
            .ok()?
            .parse::<i64>()
            .ok()
    };
    let year = num(0, 4)?;
    let month = num(5, 2)?;
    let day = num(8, 2)?;
    let hour = num(11, 2)?;
    let minute = num(14, 2)?;
    let second = num(17, 2)?;
    if !(1..=12).contains(&month)
        || !(1..=31).contains(&day)
        || hour > 23
        || minute > 59
        || second > 59
    {
        return None;
    }

    // Days from 1970-01-01 (civil calendar algorithm).
    let y = year - if month <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let m = month as i64;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + day as i64 - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;

    let mut millis = days * 86_400_000 + hour * 3_600_000 + minute * 60_000 + second * 1_000;
    if bytes.len() > 19 && bytes[19] == b'.' {
        let mut end = 20;
        while end < bytes.len() && bytes[end].is_ascii_digit() {
            end += 1;
        }
        let frac = std::str::from_utf8(&bytes[20..end]).ok()?;
        let padded = format!("{frac:<03}");
        millis += padded[..3].parse::<i64>().ok()?;
        if !(end < bytes.len() && bytes[end] == b'Z') {
            return None;
        }
    } else if !(bytes.len() == 20 && bytes[19] == b'Z') {
        return None;
    }
    Some(millis)
}

fn atomic_write(path: &Path, data: &[u8]) -> Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension(format!("tmp-{}", std::process::id()));
    fs::write(&tmp, data)?;
    if path.exists() {
        fs::remove_file(path)?;
    }
    fs::rename(&tmp, path).with_context(|| format!("Failed to replace {}", path.display()))?;
    Ok(())
}

/// Filesystem-backed encrypted version manager for a single vault.
pub struct VersionManager {
    root: PathBuf,
    vault_id: String,
    history_dir: PathBuf,
    objects_dir: PathBuf,
    key: Aes256Gcm,
    state: Mutex<RuntimeState>,
}

impl VersionManager {
    /// Opens (or initializes) the encrypted version store inside `root`.
    pub fn open(root: impl AsRef<Path>, vault_id: impl Into<String>) -> Result<Self> {
        let root = root.as_ref().to_path_buf();
        let vault_id = vault_id.into();
        let history_dir = root.join(CONFIG_DIR_NAME).join(HISTORY_DIR_NAME);
        let objects_dir = history_dir.join(OBJECTS_DIR_NAME);
        fs::create_dir_all(&objects_dir)?;

        let key_path = history_dir.join(KEY_FILE_NAME);
        let secret = if key_path.exists() {
            let encoded = fs::read_to_string(&key_path)?.trim().to_string();
            let bytes = URL_SAFE_NO_PAD
                .decode(&encoded)
                .context("Invalid version key encoding")?;
            if bytes.len() != 32 {
                bail!("Invalid version key length.");
            }
            bytes
        } else {
            let mut bytes = [0u8; 32];
            rand::rng().fill(&mut bytes);
            atomic_write(&key_path, URL_SAFE_NO_PAD.encode(bytes).as_bytes())?;
            bytes.to_vec()
        };

        let salt = if vault_id.is_empty() {
            "threadboard-vault".as_bytes()
        } else {
            vault_id.as_bytes()
        };
        let hk = Hkdf::<Sha256>::new(Some(salt), &secret);
        let mut key_bytes = [0u8; 32];
        hk.expand(HKDF_INFO.as_bytes(), &mut key_bytes)
            .map_err(|_| anyhow!("HKDF expansion failed"))?;
        let key = Aes256Gcm::new((&key_bytes).into());

        Ok(Self {
            root,
            vault_id,
            history_dir,
            objects_dir,
            key,
            state: Mutex::new(RuntimeState::default()),
        })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn vault_id(&self) -> &str {
        &self.vault_id
    }

    pub fn seal(&self, plaintext: &[u8]) -> Result<Vec<u8>> {
        seal_bytes(&self.key, plaintext)
    }

    pub fn open_envelope(&self, envelope: &[u8]) -> Result<Vec<u8>> {
        open_bytes(&self.key, envelope)
    }

    /// Migrates legacy plaintext history and persists the encrypted index.
    pub fn migrate_legacy_now(&self) -> Result<usize> {
        let mut index = self.read_index()?;
        let migrated = self.migrate_legacy(&mut index)?;
        if migrated > 0 {
            self.write_index(&index)?;
        }
        Ok(migrated)
    }

    fn read_index(&self) -> Result<NodeVersionIndex> {
        let index_path = self.history_dir.join(INDEX_FILE_NAME);
        let mut index = match fs::read(&index_path) {
            Ok(envelope) => self
                .open_envelope(&envelope)
                .ok()
                .and_then(|plain| serde_json::from_slice::<NodeVersionIndex>(&plain).ok())
                .filter(|idx| idx.schema_version == 2)
                .unwrap_or_default(),
            Err(_) => NodeVersionIndex::default(),
        };
        if self.history_dir.join(LEGACY_INDEX_FILE_NAME).exists() {
            self.migrate_legacy(&mut index)?;
        }
        Ok(index)
    }

    fn write_index(&self, index: &NodeVersionIndex) -> Result<()> {
        let json = serde_json::to_vec(index)?;
        let sealed = self.seal(&json)?;
        atomic_write(&self.history_dir.join(INDEX_FILE_NAME), &sealed)
    }

    /// Converts legacy plaintext `.threadboard/history/index.json` + `<hash>.md`
    /// objects into the encrypted v2 format and removes the plaintext originals.
    pub fn migrate_legacy(&self, index: &mut NodeVersionIndex) -> Result<usize> {
        let legacy_path = self.history_dir.join(LEGACY_INDEX_FILE_NAME);
        let raw = match fs::read_to_string(&legacy_path) {
            Ok(s) => s,
            Err(_) => return Ok(0),
        };
        let parsed: serde_json::Value = match serde_json::from_str(&raw) {
            Ok(v) => v,
            Err(_) => return Ok(0),
        };
        let notes = match parsed.get("notes").and_then(|v| v.as_object()) {
            Some(n) => n,
            None => return Ok(0),
        };

        let mut migrated_hashes = HashSet::new();
        for (node_path, entries) in notes {
            if !is_safe_vault_path(node_path) {
                continue;
            }
            let Some(entries) = entries.as_array() else {
                continue;
            };
            let mut kept = Vec::new();
            for entry in entries {
                let Some(hash) = entry.get("hash").and_then(|v| v.as_str()) else {
                    continue;
                };
                if !is_sha256_hex(hash) {
                    continue;
                }
                let legacy_object = self.objects_dir.join(format!("{hash}.md"));
                let Ok(content) = fs::read_to_string(&legacy_object) else {
                    continue;
                };
                let stored_size = self.write_object(hash, &content)?;
                migrated_hashes.insert(hash.to_string());
                kept.push(NodeVersionEntry {
                    hash: hash.to_string(),
                    timestamp: entry
                        .get("timestamp")
                        .and_then(|v| v.as_str())
                        .unwrap_or_default()
                        .to_string(),
                    size: entry
                        .get("size")
                        .and_then(|v| v.as_u64())
                        .unwrap_or(content.len() as u64),
                    stored_size: Some(stored_size),
                    word_count: entry
                        .get("wordCount")
                        .and_then(|v| v.as_u64())
                        .unwrap_or(quick_word_count(&content)),
                    label: entry
                        .get("label")
                        .and_then(|v| v.as_str())
                        .map(|s| s.chars().take(LABEL_MAX_LENGTH).collect()),
                });
            }
            if !kept.is_empty() {
                let target = index.nodes.entry(node_path.clone()).or_default();
                for item in kept.into_iter().rev() {
                    if !target.iter().any(|e| e.hash == item.hash) {
                        target.insert(0, item);
                    }
                }
                target.truncate(MAX_PER_NODE);
            }
        }
        self.write_index(index)?;
        let count = migrated_hashes.len();
        for hash in migrated_hashes {
            let _ = fs::remove_file(self.objects_dir.join(format!("{hash}.md")));
        }
        let _ = fs::remove_file(&legacy_path);
        Ok(count)
    }

    fn write_object(&self, hash: &str, content: &str) -> Result<u64> {
        let path = self.objects_dir.join(format!("{hash}.enc"));
        if let Ok(meta) = fs::metadata(&path) {
            return Ok(meta.len());
        }
        let sealed = self.seal(content.as_bytes())?;
        atomic_write(&path, &sealed)?;
        Ok(sealed.len() as u64)
    }

    fn delete_object_if_unused(&self, index: &NodeVersionIndex, hash: &str) -> Result<()> {
        if !is_sha256_hex(hash) {
            return Ok(());
        }
        let used = index
            .nodes
            .values()
            .any(|entries| entries.iter().any(|e| e.hash == hash));
        if !used {
            let _ = fs::remove_file(self.objects_dir.join(format!("{hash}.enc")));
        }
        Ok(())
    }

    /// Records an encrypted snapshot. Auto captures are throttled to
    /// [`AUTO_INTERVAL_MS`] and skip identical content; throttled paths are
    /// queued for [`resave_pending`](Self::resave_pending).
    pub fn record(
        &self,
        rel_path: &str,
        content: &str,
        options: RecordOptions,
    ) -> Result<Option<NodeVersionEntry>> {
        let clean = clean_path(rel_path)?;
        if !is_versioned_node(&clean) {
            return Ok(None);
        }
        let now_ms = options.now_ms.unwrap_or_else(current_millis);
        if !options.manual && !options.force && !options.bypass_throttle {
            let cached = self
                .state
                .lock()
                .unwrap()
                .last_auto_snapshot_ms
                .get(&clean)
                .copied();
            let last_ms = match cached {
                Some(ms) => ms,
                None => {
                    let ts = self
                        .read_index()?
                        .nodes
                        .get(&clean)
                        .and_then(|entries| entries.first())
                        .and_then(|entry| parse_iso_millis(&entry.timestamp))
                        .unwrap_or(0);
                    self.state
                        .lock()
                        .unwrap()
                        .last_auto_snapshot_ms
                        .insert(clean.clone(), ts);
                    ts
                }
            };
            if now_ms - last_ms < AUTO_INTERVAL_MS {
                self.state.lock().unwrap().pending_paths.insert(clean);
                return Ok(None);
            }
        }

        let mut index = self.read_index()?;
        let existing = index.nodes.get(&clean).cloned().unwrap_or_default();
        let latest = existing.first();
        let label = options
            .label
            .as_deref()
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .map(|s| s.chars().take(LABEL_MAX_LENGTH).collect::<String>());

        let hash = sha256_hex(content);
        if latest.map(|e| e.hash.as_str()) == Some(hash.as_str())
            && label.is_none()
            && !options.force
        {
            {
                let mut state = self.state.lock().unwrap();
                state.last_auto_snapshot_ms.insert(clean.clone(), now_ms);
                state.pending_paths.remove(&clean);
            }
            return Ok(latest.cloned());
        }

        let stored_size = self.write_object(&hash, content)?;
        let entry = NodeVersionEntry {
            hash: hash.clone(),
            timestamp: millis_to_iso(now_ms)?,
            size: content.len() as u64,
            stored_size: Some(stored_size),
            word_count: options
                .word_count
                .unwrap_or_else(|| quick_word_count(content)),
            label,
        };

        let mut next = vec![entry.clone()];
        for item in existing {
            if item.hash != hash || item.label.is_some() {
                next.push(item);
            }
        }
        let removed: Vec<String> = if next.len() > MAX_PER_NODE {
            next.split_off(MAX_PER_NODE)
                .into_iter()
                .map(|e| e.hash)
                .collect()
        } else {
            Vec::new()
        };
        index.nodes.insert(clean.clone(), next);
        self.write_index(&index)?;

        {
            let mut state = self.state.lock().unwrap();
            state.last_auto_snapshot_ms.insert(clean.clone(), now_ms);
            state.pending_paths.remove(&clean);
        }
        for hash in removed {
            self.delete_object_if_unused(&index, &hash)?;
        }
        Ok(Some(entry))
    }

    /// Unconditional snapshot, used before restoring a version (Obsidian `forceAdd`).
    pub fn force_add(
        &self,
        rel_path: &str,
        content: &str,
        label: Option<&str>,
    ) -> Result<Option<NodeVersionEntry>> {
        self.record(
            rel_path,
            content,
            RecordOptions {
                manual: true,
                label: label.map(|s| s.to_string()),
                force: true,
                bypass_throttle: false,
                now_ms: None,
                word_count: None,
            },
        )
    }

    /// Retries auto captures that were throttled by the interval (Obsidian `resave`).
    pub fn resave_pending<F>(&self, mut read_content: F) -> Result<usize>
    where
        F: FnMut(&str) -> Result<Option<String>>,
    {
        let pending: Vec<String> = {
            let mut state = self.state.lock().unwrap();
            std::mem::take(&mut state.pending_paths)
                .into_iter()
                .collect()
        };
        let mut saved = 0;
        for path in pending {
            if let Some(content) = read_content(&path)? {
                if self
                    .record(
                        &path,
                        &content,
                        RecordOptions {
                            bypass_throttle: true,
                            ..Default::default()
                        },
                    )?
                    .is_some()
                {
                    saved += 1;
                }
            }
        }
        Ok(saved)
    }

    pub fn list(&self, rel_path: &str) -> Result<ListResult> {
        let clean = clean_path(rel_path)?;
        let index = self.read_index()?;
        Ok(ListResult {
            entries: index.nodes.get(&clean).cloned().unwrap_or_default(),
            disk_available: true,
        })
    }

    pub fn read(&self, hash: &str) -> Result<Option<String>> {
        if !is_sha256_hex(hash) {
            return Ok(None);
        }
        let path = self.objects_dir.join(format!("{hash}.enc"));
        let Ok(envelope) = fs::read(path) else {
            return Ok(None);
        };
        let Ok(plain) = self.open_envelope(&envelope) else {
            return Ok(None);
        };
        let content = String::from_utf8(plain)?;
        if sha256_hex(&content) != hash {
            return Ok(None);
        }
        Ok(Some(content))
    }

    pub fn delete(&self, rel_path: &str, hash: &str) -> Result<Vec<NodeVersionEntry>> {
        if !is_sha256_hex(hash) {
            return Ok(Vec::new());
        }
        let clean = clean_path(rel_path)?;
        let mut index = self.read_index()?;
        let mut changed = false;
        if let Some(entries) = index.nodes.get_mut(&clean) {
            let before = entries.len();
            entries.retain(|e| e.hash != hash);
            changed = entries.len() != before;
            if entries.is_empty() {
                index.nodes.remove(&clean);
            }
        }
        if changed {
            self.write_index(&index)?;
            self.delete_object_if_unused(&index, hash)?;
        }
        Ok(index.nodes.get(&clean).cloned().unwrap_or_default())
    }

    /// Carries a node's version history across a rename or move.
    pub fn rename_history(&self, old_path: &str, new_path: &str) -> Result<()> {
        let clean_old = clean_path(old_path)?;
        let clean_new = clean_path(new_path)?;
        if clean_old == clean_new {
            return Ok(());
        }
        let mut index = self.read_index()?;
        let Some(entries) = index.nodes.remove(&clean_old) else {
            return Ok(());
        };
        let target = index.nodes.entry(clean_new).or_default();
        let mut combined = entries;
        combined.append(target);
        combined.truncate(MAX_PER_NODE);
        *target = combined;
        self.write_index(&index)?;
        let mut state = self.state.lock().unwrap();
        state.last_auto_snapshot_ms.remove(&clean_old);
        state.pending_paths.remove(&clean_old);
        Ok(())
    }

    /// Deletes versions older than `keep_days` and garbage-collects unused objects.
    pub fn prune(&self, keep_days: u32, now_ms: i64) -> Result<usize> {
        let cutoff = now_ms - keep_days.max(1) as i64 * 86_400_000;
        let mut index = self.read_index()?;
        let mut removed = Vec::new();
        for entries in index.nodes.values_mut() {
            let mut kept = Vec::new();
            for entry in entries.drain(..) {
                if parse_iso_millis(&entry.timestamp).unwrap_or(i64::MIN) >= cutoff {
                    kept.push(entry);
                } else {
                    removed.push(entry.hash);
                }
            }
            *entries = kept;
        }
        index.nodes.retain(|_, entries| !entries.is_empty());
        if !removed.is_empty() {
            self.write_index(&index)?;
            for hash in removed {
                self.delete_object_if_unused(&index, &hash)?;
            }
        }
        Ok(index.nodes.values().map(|e| e.len()).sum())
    }

    pub fn clear(&self) -> Result<()> {
        self.write_index(&NodeVersionIndex::default())?;
        for entry in fs::read_dir(&self.objects_dir)? {
            let path = entry?.path();
            let name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or_default();
            if name.ends_with(".enc") || name.ends_with(".md") {
                let _ = fs::remove_file(path);
            }
        }
        let mut state = self.state.lock().unwrap();
        state.last_auto_snapshot_ms.clear();
        state.pending_paths.clear();
        Ok(())
    }

    /// Verifies that the index and all encrypted objects decrypt cleanly and
    /// that no plaintext `.md` objects or concatenated envelopes remain.
    pub fn verify(&self) -> Result<VerifyReport> {
        let index = self.read_index()?;
        let mut objects = 0usize;
        let mut plaintext_bytes = 0u64;
        let mut stored_bytes = 0u64;
        let mut referenced = HashSet::new();
        for entries in index.nodes.values() {
            for entry in entries {
                referenced.insert(entry.hash.clone());
                let content = self.read(&entry.hash)?.ok_or_else(|| {
                    anyhow!("Missing or corrupted encrypted object for {}", entry.hash)
                })?;
                objects += 1;
                plaintext_bytes += content.len() as u64;
                stored_bytes += entry.stored_size.unwrap_or(0);
            }
        }
        let mut unexpected_files = Vec::new();
        for dir_entry in fs::read_dir(&self.objects_dir)? {
            let path = dir_entry?.path();
            let name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or_default()
                .to_string();
            if name.ends_with(".md") {
                unexpected_files.push(name);
                continue;
            }
            if name.ends_with(".enc") {
                let stem = &name[..name.len() - 4];
                if !is_sha256_hex(stem) || !referenced.contains(stem) {
                    unexpected_files.push(name);
                }
            }
        }
        Ok(VerifyReport {
            nodes: index.nodes.len(),
            versions: objects,
            plaintext_bytes,
            stored_bytes,
            unexpected_files,
        })
    }

    pub fn read_disk_content(&self, rel_path: &str) -> Result<Option<String>> {
        let clean = clean_path(rel_path)?;
        let path = self.root.join(&clean);
        match fs::read_to_string(path) {
            Ok(s) => Ok(Some(s)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.into()),
        }
    }
}

#[derive(Debug, Serialize)]
pub struct VerifyReport {
    pub nodes: usize,
    pub versions: usize,
    pub plaintext_bytes: u64,
    pub stored_bytes: u64,
    pub unexpected_files: Vec<String>,
}

pub fn is_sha256_hex(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}

pub fn current_millis() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn millis_to_iso(now_ms: i64) -> Result<String> {
    let secs = now_ms.div_euclid(1_000);
    let millis = now_ms.rem_euclid(1_000);
    let secs = u64::try_from(secs)?;
    let days = (secs / 86_400) as i64;
    let sod = secs % 86_400;
    let hour = sod / 3_600;
    let minute = (sod % 3_600) / 60;
    let second = sod % 60;

    // Civil date from days since 1970-01-01.
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = mp + if mp < 10 { 3 } else { -9 };
    let year = y + i64::from(m <= 2);

    Ok(format!(
        "{year:04}-{:02}-{:02}T{hour:02}:{minute:02}:{second:02}.{millis:03}Z",
        m, d
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_vault(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("tb-vm-{name}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn envelope_roundtrip_compression_and_tamper_detection() {
        let manager = VersionManager::open(temp_vault("envelope"), "vault-1").unwrap();
        let text = "Long repeated Markdown content\n".repeat(40);
        let sealed = manager.seal(text.as_bytes()).unwrap();
        assert_eq!(&sealed[0..4], b"TBVH");
        assert_eq!(sealed[4], 1);
        assert_eq!(sealed[5], 1, "compressible payload should use zlib");
        assert!(!sealed
            .windows(text.len().min(12))
            .any(|w| w == &text.as_bytes()[..text.len().min(12)]));
        assert!(sealed.len() < text.len());
        assert_eq!(manager.open_envelope(&sealed).unwrap(), text.as_bytes());

        let mut tampered = sealed.clone();
        *tampered.last_mut().unwrap() ^= 1;
        assert!(manager.open_envelope(&tampered).is_err());

        let wrong_key_manager =
            VersionManager::open(temp_vault("envelope-key"), "vault-2").unwrap();
        assert!(wrong_key_manager.open_envelope(&sealed).is_err());
    }

    #[test]
    fn iso_timestamp_roundtrip() {
        for ms in [
            0,
            1,
            999,
            1_700_000_000_000,
            1_700_000_000_123,
            2_000_000_000_000,
        ] {
            let iso = millis_to_iso(ms).unwrap();
            assert_eq!(parse_iso_millis(&iso), Some(ms), "failed for {iso}");
        }
    }

    #[test]
    fn path_validation() {
        assert!(is_safe_vault_path("Alpha.md"));
        assert!(is_safe_vault_path("Boards/Flow.excalidraw.md"));
        assert!(is_safe_vault_path("Data/Tasks.db.md"));
        assert!(!is_safe_vault_path("../outside.md"));
        assert!(
            is_safe_vault_path("/absolute.md"),
            "leading slash is normalized like TS isSafeVaultPath"
        );
        assert!(!is_safe_vault_path("//absolute.md"));
        assert!(!is_safe_vault_path("C:/evil.md"));
        assert!(!is_safe_vault_path(".threadboard/history/index.enc"));
        assert!(!is_safe_vault_path("folder/../secret.md"));
        assert!(!is_safe_vault_path("CON.md"));
        assert!(!is_safe_vault_path("bad:name.md"));
    }

    #[test]
    fn full_lifecycle() {
        let dir = temp_vault("lifecycle");
        let mgr = VersionManager::open(&dir, "vault-123").unwrap();
        let t0 = 1_700_000_000_000;
        let note = "---\ntitle: Alpha\n---\n# Hello world\n";
        let options = |now_ms| RecordOptions {
            now_ms: Some(now_ms),
            ..Default::default()
        };

        let first = mgr.record("Alpha.md", note, options(t0)).unwrap().unwrap();
        assert_eq!(first.hash, sha256_hex(note));
        assert!(mgr
            .record("Alpha.md", note, options(t0 + 10_000))
            .unwrap()
            .is_none());
        let dedup = mgr
            .record("Alpha.md", note, options(t0 + 6 * 60_000))
            .unwrap()
            .unwrap();
        assert_eq!(dedup.hash, first.hash);
        assert_eq!(mgr.list("Alpha.md").unwrap().entries.len(), 1);

        let canvas = "```excalidraw-json\n{}\n```\n";
        assert!(mgr
            .record("Boards/Flow.excalidraw.md", canvas, options(t0 + 1000))
            .unwrap()
            .is_some());
        let db = "```modus-db\n{}\n```\n";
        assert!(mgr
            .record("Data/Tasks.db.md", db, options(t0 + 2000))
            .unwrap()
            .is_some());

        let labeled = mgr
            .record(
                "Alpha.md",
                format!("{note}v2\n").as_str(),
                RecordOptions {
                    manual: true,
                    label: Some("Draft 2".into()),
                    ..Default::default()
                },
            )
            .unwrap()
            .unwrap();
        assert_eq!(labeled.label.as_deref(), Some("Draft 2"));
        assert_eq!(mgr.list("Alpha.md").unwrap().entries.len(), 2);
        assert_eq!(
            mgr.read(&labeled.hash).unwrap().as_deref(),
            Some(format!("{note}v2\n").as_str())
        );

        let objects = dir.join(".threadboard/history/objects");
        assert!(objects.join(format!("{}.enc", first.hash)).exists());
        assert!(!objects.join(format!("{}.md", first.hash)).exists());
        for entry in fs::read_dir(&objects).unwrap() {
            let bytes = fs::read(entry.unwrap().path()).unwrap();
            assert!(!bytes.windows(11).any(|w| w == b"Hello world"));
        }

        let forced = mgr
            .force_add("Alpha.md", note, Some("Before restore"))
            .unwrap()
            .unwrap();
        assert_eq!(forced.label.as_deref(), Some("Before restore"));
        mgr.rename_history("Alpha.md", "Renamed.md").unwrap();
        assert_eq!(mgr.list("Alpha.md").unwrap().entries.len(), 0);
        assert_eq!(mgr.list("Renamed.md").unwrap().entries.len(), 2);

        let entries = mgr.list("Renamed.md").unwrap().entries;
        let remaining = mgr.delete("Renamed.md", &entries[0].hash).unwrap();
        assert_eq!(remaining.len(), entries.len() - 1);
        assert!(!objects.join(format!("{}.enc", entries[0].hash)).exists());

        mgr.prune(KEEP_DAYS, current_millis() + 30 * 86_400_000)
            .unwrap();
        assert_eq!(mgr.list("Renamed.md").unwrap().entries.len(), 0);
        assert_eq!(
            mgr.list("Boards/Flow.excalidraw.md").unwrap().entries.len(),
            0
        );
        assert_eq!(fs::read_dir(&objects).unwrap().count(), 0);
    }

    #[test]
    fn throttle_resave_and_max_versions() {
        let dir = temp_vault("resave");
        let mgr = VersionManager::open(&dir, "vault-resave").unwrap();
        let now = current_millis();
        let first = mgr
            .record(
                "Note.md",
                "draft 1",
                RecordOptions {
                    now_ms: Some(now),
                    ..Default::default()
                },
            )
            .unwrap()
            .unwrap();
        assert_eq!(first.hash, sha256_hex("draft 1"));
        assert!(mgr
            .record(
                "Note.md",
                "draft 1 (edited)",
                RecordOptions {
                    now_ms: Some(now + 10_000),
                    ..Default::default()
                }
            )
            .unwrap()
            .is_none());
        fs::write(dir.join("Note.md"), "draft 1 (edited)").unwrap();
        assert_eq!(mgr.resave_pending(|p| mgr.read_disk_content(p)).unwrap(), 1);
        let entries = mgr.list("Note.md").unwrap().entries;
        assert_eq!(entries.len(), 2);
        assert_eq!(
            mgr.read(&entries[0].hash).unwrap().as_deref(),
            Some("draft 1 (edited)")
        );

        // Manual snapshots bypass throttle and enforce the 30-version cap.
        for i in 0..(MAX_PER_NODE + 10) {
            mgr.record(
                "Cap.md",
                &format!("version {i}"),
                RecordOptions {
                    manual: true,
                    ..Default::default()
                },
            )
            .unwrap()
            .unwrap();
        }
        assert_eq!(mgr.list("Cap.md").unwrap().entries.len(), MAX_PER_NODE);
        let report = mgr.verify().unwrap();
        assert_eq!(report.versions, MAX_PER_NODE + 2);
        assert!(report.unexpected_files.is_empty());
    }

    #[test]
    fn legacy_plaintext_migration() {
        let dir = temp_vault("legacy");
        let mgr = VersionManager::open(&dir, "vault-legacy").unwrap();
        let history = dir.join(".threadboard/history");
        let objects = history.join("objects");
        let content = "# Legacy note\n encrypted now\n";
        let hash = sha256_hex(content);
        fs::write(objects.join(format!("{hash}.md")), content).unwrap();
        fs::write(
            history.join("index.json"),
            serde_json::json!({
                "schemaVersion": 1,
                "notes": {
                    "Legacy.md": [{
                        "hash": hash,
                        "timestamp": "2023-11-14T22:13:20.000Z",
                        "size": content.len(),
                        "wordCount": 5
                    }]
                }
            })
            .to_string(),
        )
        .unwrap();

        let entries = mgr.list("Legacy.md").unwrap().entries;
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].hash, hash);
        assert_eq!(mgr.read(&hash).unwrap().as_deref(), Some(content));
        assert!(!objects.join(format!("{hash}.md")).exists());
        assert!(!history.join("index.json").exists());
        let report = mgr.verify().unwrap();
        assert!(
            report.unexpected_files.is_empty(),
            "unexpected: {:?}",
            report.unexpected_files
        );
    }

    #[test]
    fn reads_typescript_generated_vault_fixture() {
        let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/ts-vault");
        assert!(fixture.exists(), "TS interoperability fixture missing");
        let mgr = VersionManager::open(&fixture, "fixture-vault").unwrap();

        let alpha = mgr.list("Notes/Alpha.md").unwrap();
        assert_eq!(alpha.entries.len(), 2);
        assert_eq!(alpha.entries[0].label.as_deref(), Some("Draft 2"));
        assert_eq!(alpha.entries[0].word_count, 11);
        assert_eq!(alpha.entries[0].stored_size, Some(96));
        assert_eq!(
            mgr.read(&alpha.entries[0].hash).unwrap().as_deref(),
            Some("---\ntitle: Alpha\n---\n# Alpha\n\nSecond version, edited by hand.\n")
        );
        assert_eq!(
            mgr.list("Boards/Flow.excalidraw.md").unwrap().entries.len(),
            1
        );
        assert_eq!(mgr.list("Data/Tasks.db.md").unwrap().entries.len(), 1);
        let report = mgr.verify().unwrap();
        assert_eq!(report.versions, 4);
        assert!(alpha.entries[1].stored_size.unwrap() < alpha.entries[1].size);
        assert!(report.unexpected_files.is_empty());
    }
}
