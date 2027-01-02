//! Safe, atomic native filesystem operations for Threadboard vaults.
//!
//! Guarantees:
//! - Strict path validation (rejects `..`, absolute paths, NUL bytes, drive prefixes,
//!   and symlinks escaping the vault root).
//! - Atomic writes via same-directory temp file -> `sync_all()` -> `rename()`.
//! - Optional optimistic concurrency checks (`expected_mtime_ms` / `expected_hash`)
//!   to avoid clobbering concurrent external edits.
//! - Automatic `tvcs` safety snapshots before destructive deletes/overwrites.
//! - Immediate incremental `.threadboard/index/` updates after mutations.

use std::collections::BTreeSet;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use rayon::prelude::*;
use serde::{Deserialize, Serialize};

use crate::crypto::blake3_hex;
use crate::error::{TvcsError, TvcsResult};
use crate::index::VaultIndex;
use crate::model::SnapshotTrigger;
use crate::store::{TvcsOptions, TvcsStore};

const DEFAULT_SKIP_DIRS: &[&str] = &[".threadboard", ".modus", ".git", "node_modules", "target"];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultFileReadResult {
    pub path: String,
    pub content: String,
    pub size: u64,
    pub mtime_ms: u64,
    pub hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultWriteOptions {
    #[serde(default)]
    pub expected_mtime_ms: Option<u64>,
    #[serde(default)]
    pub expected_hash: Option<String>,
    /// When true, a precondition mismatch aborts the write instead of clobbering
    /// the external edit. The current disk state is returned so the caller can
    /// reconcile it safely.
    #[serde(default)]
    pub abort_on_conflict: bool,
    #[serde(default = "default_true")]
    pub snapshot_before_overwrite: bool,
    #[serde(default = "default_true")]
    pub encrypt_history: bool,
    #[serde(default)]
    pub label: Option<String>,
}

impl Default for VaultWriteOptions {
    fn default() -> Self {
        Self {
            expected_mtime_ms: None,
            expected_hash: None,
            abort_on_conflict: false,
            snapshot_before_overwrite: true,
            encrypt_history: true,
            label: None,
        }
    }
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultWriteResult {
    pub path: String,
    pub size: u64,
    pub mtime_ms: u64,
    pub hash: String,
    pub conflict_detected: bool,
    #[serde(default = "default_true")]
    pub written: bool,
}

fn system_time_ms(t: Option<SystemTime>) -> u64 {
    t.and_then(|st| st.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn is_windows_drive_prefix(segment: &str) -> bool {
    let bytes = segment.as_bytes();
    bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
}

/// Normalizes and strictly validates a vault-relative path.
///
/// Rejects empty paths, leading slashes, backslashes converted cleanly, `..`,
/// NUL bytes, Windows drive prefixes, and control characters.
pub fn validate_rel_path(raw: &str) -> TvcsResult<String> {
    if raw.contains('\0') {
        return Err(TvcsError::InvalidPath("Path contains NUL byte".to_string()));
    }
    let normalized = raw.replace('\\', "/");
    let trimmed = normalized.trim();
    if trimmed.is_empty() {
        return Err(TvcsError::InvalidPath("Path is empty".to_string()));
    }
    if trimmed.starts_with('/') {
        return Err(TvcsError::InvalidPath(format!(
            "Absolute path not allowed: {raw}"
        )));
    }
    let mut parts: Vec<&str> = Vec::new();
    for segment in trimmed.split('/') {
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".." {
            return Err(TvcsError::InvalidPath(format!(
                "Parent traversal not allowed: {raw}"
            )));
        }
        if is_windows_drive_prefix(segment) {
            return Err(TvcsError::InvalidPath(format!(
                "Drive prefix not allowed: {raw}"
            )));
        }
        parts.push(segment);
    }
    if parts.is_empty() {
        return Err(TvcsError::InvalidPath(format!(
            "Path resolved to root: {raw}"
        )));
    }
    Ok(parts.join("/"))
}

/// Resolves a validated relative path inside `root`, verifying existing ancestors
/// stay strictly within the canonicalized vault root (prevents symlink escapes).
pub fn resolve_safe_path(root: &Path, rel_path: &str) -> TvcsResult<(String, PathBuf)> {
    let clean = validate_rel_path(rel_path)?;
    let canon_root = root
        .canonicalize()
        .map_err(|e| TvcsError::NotFound(format!("Vault root unavailable: {e}")))?;

    let mut target = canon_root.clone();
    for comp in Path::new(&clean).components() {
        match comp {
            Component::Normal(name) => target.push(name),
            _ => {
                return Err(TvcsError::InvalidPath(format!(
                    "Disallowed path component in: {rel_path}"
                )));
            }
        }
    }

    // Walk up to the nearest existing ancestor and verify it stays inside `canon_root`.
    let mut probe = target.as_path();
    while !probe.exists() {
        match probe.parent() {
            Some(parent) => probe = parent,
            None => break,
        }
    }
    if probe.exists() {
        let canon_probe = probe.canonicalize()?;
        if !canon_probe.starts_with(&canon_root) {
            return Err(TvcsError::InvalidPath(format!(
                "Path escapes vault root via symlink: {rel_path}"
            )));
        }
    }

    Ok((clean, target))
}

fn atomic_write_bytes(path: &Path, bytes: &[u8]) -> TvcsResult<()> {
    let parent = path
        .parent()
        .ok_or_else(|| TvcsError::InvalidPath("Target file has no parent directory".to_string()))?;
    fs::create_dir_all(parent)?;

    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file");
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let tmp_path = parent.join(format!(".{file_name}.{}.{nonce}.tvcs-tmp", std::process::id()));

    let write_res = (|| -> TvcsResult<()> {
        let mut f = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    if let Err(err) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(TvcsError::Io(err));
    }
    Ok(())
}

fn safe_capture_before_mutation(root: &Path, rel_path: &str, label: &str, encrypt: bool) {
    let opts = TvcsOptions {
        encrypt,
        ..Default::default()
    };
    if let Ok(store) = TvcsStore::open(root, opts) {
        let _ = store.capture_file(rel_path, SnapshotTrigger::Auto, Some(label.to_string()));
    }
}

fn safe_index_update(root: &Path, rel_path: &str) {
    if let Ok(index) = VaultIndex::open(root) {
        let _ = index.update_file(rel_path);
    }
}

fn safe_index_remove(root: &Path, rel_path: &str) {
    if let Ok(index) = VaultIndex::open(root) {
        let _ = index.remove_file(rel_path);
    }
}

/// Reads a single UTF-8 vault file with stat metadata and BLAKE3 hash.
pub fn vault_read_file(root: impl AsRef<Path>, rel_path: &str) -> TvcsResult<VaultFileReadResult> {
    let (clean, abs) = resolve_safe_path(root.as_ref(), rel_path)?;
    if !abs.is_file() {
        return Err(TvcsError::NotFound(format!("File not found: {clean}")));
    }
    let meta = fs::metadata(&abs)?;
    let bytes = fs::read(&abs)?;
    let hash = blake3_hex(&bytes);
    let content = String::from_utf8(bytes)
        .map_err(|e| TvcsError::InvalidEnvelope(format!("File is not valid UTF-8: {e}")))?;
    Ok(VaultFileReadResult {
        path: clean,
        content,
        size: meta.len(),
        mtime_ms: system_time_ms(meta.modified().ok()),
        hash,
    })
}

/// Reads many vault files in parallel using `rayon`. Missing/unreadable files are skipped cleanly.
pub fn vault_read_files_batch(
    root: impl AsRef<Path>,
    rel_paths: &[String],
) -> TvcsResult<Vec<VaultFileReadResult>> {
    let root_buf = root.as_ref().to_path_buf();
    let results: Vec<VaultFileReadResult> = rel_paths
        .par_iter()
        .filter_map(|rel| vault_read_file(&root_buf, rel).ok())
        .collect();
    Ok(results)
}

/// Atomically writes a UTF-8 vault file with optional conflict detection and safety snapshot.
pub fn vault_write_file(
    root: impl AsRef<Path>,
    rel_path: &str,
    content: &str,
    options: VaultWriteOptions,
) -> TvcsResult<VaultWriteResult> {
    let root_path = root.as_ref();
    let (clean, abs) = resolve_safe_path(root_path, rel_path)?;
    let bytes = content.as_bytes();
    let next_hash = blake3_hex(bytes);

    let mut conflict_detected = false;
    if abs.is_file() {
        let meta = fs::metadata(&abs)?;
        let cur_mtime = system_time_ms(meta.modified().ok());
        let existing_bytes = fs::read(&abs).ok();
        let cur_hash = existing_bytes
            .as_ref()
            .map(|b| blake3_hex(b))
            .unwrap_or_default();
        // Content hash is authoritative when available: a metadata-only touch
        // (mtime changed, identical bytes) must not produce a false conflict.
        conflict_detected = match options.expected_hash.as_ref() {
            Some(expected_hash) => cur_hash != *expected_hash,
            None => options
                .expected_mtime_ms
                .is_some_and(|expected_mtime| cur_mtime != expected_mtime),
        };
        // Never clobber an external edit when the caller requested abort-on-conflict.
        // Capture a labeled recovery snapshot of the external disk state first.
        if conflict_detected && options.abort_on_conflict {
            safe_capture_before_mutation(
                root_path,
                &clean,
                "External edit",
                options.encrypt_history,
            );
            return Ok(VaultWriteResult {
                path: clean,
                size: meta.len(),
                mtime_ms: cur_mtime,
                hash: cur_hash,
                conflict_detected: true,
                written: false,
            });
        }
        // Always capture a recovery snapshot before overwriting when a conflict occurs
        // or when explicitly enabled.
        if conflict_detected || options.snapshot_before_overwrite {
            let reason = if conflict_detected {
                "Before conflict overwrite"
            } else {
                options.label.as_deref().unwrap_or("Before save")
            };
            safe_capture_before_mutation(root_path, &clean, reason, options.encrypt_history);
        }
    }

    atomic_write_bytes(&abs, bytes)?;
    let meta = fs::metadata(&abs)?;
    let mtime_ms = system_time_ms(meta.modified().ok());

    safe_index_update(root_path, &clean);

    Ok(VaultWriteResult {
        path: clean,
        size: meta.len(),
        mtime_ms,
        hash: next_hash,
        conflict_detected,
        written: true,
    })
}

/// Atomically creates a brand-new vault file; fails if the file already exists.
pub fn vault_create_file(
    root: impl AsRef<Path>,
    rel_path: &str,
    content: &str,
    encrypt_history: bool,
) -> TvcsResult<VaultWriteResult> {
    let root_path = root.as_ref();
    let (clean, abs) = resolve_safe_path(root_path, rel_path)?;
    if abs.exists() {
        return Err(TvcsError::InvalidPath(format!(
            "File already exists: {clean}"
        )));
    }
    atomic_write_bytes(&abs, content.as_bytes())?;
    let meta = fs::metadata(&abs)?;
    let hash = blake3_hex(content.as_bytes());
    safe_capture_before_mutation(root_path, &clean, "Created", encrypt_history);
    safe_index_update(root_path, &clean);
    Ok(VaultWriteResult {
        path: clean,
        size: meta.len(),
        mtime_ms: system_time_ms(meta.modified().ok()),
        hash,
        conflict_detected: false,
        written: true,
    })
}

/// Safely renames or moves a vault file or folder, updating `.threadboard/index/`.
pub fn vault_rename_move(
    root: impl AsRef<Path>,
    from_rel: &str,
    to_rel: &str,
    encrypt_history: bool,
) -> TvcsResult<String> {
    let root_path = root.as_ref();
    let (from_clean, from_abs) = resolve_safe_path(root_path, from_rel)?;
    let (to_clean, to_abs) = resolve_safe_path(root_path, to_rel)?;
    if !from_abs.exists() {
        return Err(TvcsError::NotFound(format!(
            "Source not found: {from_clean}"
        )));
    }
    if to_abs.exists() && from_abs != to_abs {
        return Err(TvcsError::InvalidPath(format!(
            "Destination already exists: {to_clean}"
        )));
    }
    if let Some(parent) = to_abs.parent() {
        fs::create_dir_all(parent)?;
    }

    if from_abs.is_file() {
        safe_capture_before_mutation(root_path, &from_clean, "Before rename", encrypt_history);
    }
    fs::rename(&from_abs, &to_abs)?;

    if from_abs.is_dir() || to_abs.is_dir() {
        if let Ok(index) = VaultIndex::open(root_path) {
            let _ = index.sync_all();
        }
    } else {
        safe_index_remove(root_path, &from_clean);
        safe_index_update(root_path, &to_clean);
    }

    Ok(to_clean)
}

/// Deletes a vault file or folder AFTER capturing a safety snapshot in `tvcs`.
pub fn vault_delete_entry(
    root: impl AsRef<Path>,
    rel_path: &str,
    encrypt_history: bool,
) -> TvcsResult<()> {
    let root_path = root.as_ref();
    let (clean, abs) = resolve_safe_path(root_path, rel_path)?;
    if !abs.exists() {
        return Ok(());
    }

    // Never lose data: capture a recovery snapshot before removing files.
    let opts = TvcsOptions {
        encrypt: encrypt_history,
        ..Default::default()
    };
    if let Ok(store) = TvcsStore::open(root_path, opts) {
        if abs.is_file() {
            let _ = store.capture_file(
                &clean,
                SnapshotTrigger::Auto,
                Some("Before delete".to_string()),
            );
        } else {
            let _ = store.capture(
                SnapshotTrigger::Auto,
                Some(format!("Before deleting folder {clean}")),
            );
        }
    }

    if abs.is_dir() {
        fs::remove_dir_all(&abs)?;
        if let Ok(index) = VaultIndex::open(root_path) {
            let _ = index.sync_all();
        }
    } else {
        fs::remove_file(&abs)?;
        safe_index_remove(root_path, &clean);
    }

    Ok(())
}

/// Lists all vault subfolders sorted lexicographically (excluding internal/system dirs).
pub fn vault_list_folders(root: impl AsRef<Path>) -> TvcsResult<Vec<String>> {
    let root_path = root.as_ref();
    if !root_path.is_dir() {
        return Err(TvcsError::NotFound(format!(
            "Vault directory does not exist: {}",
            root_path.display()
        )));
    }
    let mut folders = BTreeSet::new();
    walk_folders(root_path, "", &mut folders)?;
    Ok(folders.into_iter().collect())
}

fn walk_folders(dir: &Path, prefix: &str, out: &mut BTreeSet<String>) -> TvcsResult<()> {
    let entries = match fs::read_dir(dir) {
        Ok(it) => it,
        Err(_) => return Ok(()),
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if DEFAULT_SKIP_DIRS.contains(&name.as_str()) {
            continue;
        }
        let path = entry.path();
        if path.is_dir() {
            let rel = if prefix.is_empty() {
                name
            } else {
                format!("{prefix}/{name}")
            };
            out.insert(rel.clone());
            walk_folders(&path, &rel, out)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_vault(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "tvcs_fs_ops_{name}_{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp vault");
        dir
    }

    #[test]
    fn rejects_path_traversal_and_absolute_paths() {
        assert!(validate_rel_path("../secret.md").is_err());
        assert!(validate_rel_path("notes/../../etc/passwd").is_err());
        assert!(validate_rel_path("/abs/path.md").is_err());
        assert!(validate_rel_path("C:/Windows/win.ini").is_err());
        assert!(validate_rel_path("notes/bad\0name.md").is_err());
        assert_eq!(validate_rel_path("./notes\\ok.md").unwrap(), "notes/ok.md");
    }

    #[test]
    fn atomic_write_conflict_rename_and_delete_with_recovery() {
        let dir = temp_vault("safety");
        let created = vault_create_file(&dir, "notes/alpha.md", "# Alpha\n\nv1\n", false)
            .expect("create file");
        assert_eq!(created.path, "notes/alpha.md");

        // Write with stale hash detects conflict and still snapshots old version safely
        let updated = vault_write_file(
            &dir,
            "notes/alpha.md",
            "# Alpha\n\nv2\n",
            VaultWriteOptions {
                expected_hash: Some("stale".to_string()),
                snapshot_before_overwrite: true,
                encrypt_history: false,
                ..Default::default()
            },
        )
        .expect("write file");
        assert!(updated.conflict_detected);

        let read_back = vault_read_file(&dir, "notes/alpha.md").expect("read back");
        assert_eq!(read_back.content, "# Alpha\n\nv2\n");

        let moved = vault_rename_move(&dir, "notes/alpha.md", "archive/alpha.md", false)
            .expect("rename");
        assert_eq!(moved, "archive/alpha.md");
        assert!(!dir.join("notes/alpha.md").exists());
        assert!(dir.join("archive/alpha.md").exists());

        vault_delete_entry(&dir, "archive/alpha.md", false).expect("delete");
        assert!(!dir.join("archive/alpha.md").exists());

        // Recovery snapshot exists in tvcs
        let store = TvcsStore::open(
            &dir,
            TvcsOptions {
                encrypt: false,
                ..Default::default()
            },
        )
        .expect("open store");
        let hist = store.history(20).expect("history");
        assert!(!hist.is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn abort_on_conflict_preserves_external_edit_and_snapshots_it() {
        let dir = temp_vault("abort_conflict");
        let created = vault_create_file(&dir, "notes/alpha.md", "# Alpha\n\nbase\n", false)
            .expect("create file");

        // Simulate an external edit in VS Code / another editor.
        std::thread::sleep(std::time::Duration::from_millis(5));
        let external = vault_write_file(
            &dir,
            "notes/alpha.md",
            "# Alpha\n\nbase\nexternal line\n",
            VaultWriteOptions {
                snapshot_before_overwrite: false,
                encrypt_history: false,
                ..Default::default()
            },
        )
        .expect("external edit");

        // Threadboard tries to save its stale in-memory draft with a CAS precondition.
        let blocked = vault_write_file(
            &dir,
            "notes/alpha.md",
            "# Alpha\n\nbase\nthreadboard line\n",
            VaultWriteOptions {
                expected_mtime_ms: Some(created.mtime_ms),
                expected_hash: Some(created.hash),
                abort_on_conflict: true,
                snapshot_before_overwrite: false,
                encrypt_history: false,
                ..Default::default()
            },
        )
        .expect("checked write");
        assert!(blocked.conflict_detected);
        assert!(!blocked.written);
        assert_eq!(blocked.hash, external.hash);
        assert_eq!(blocked.mtime_ms, external.mtime_ms);

        // Disk still holds the external edit, not the stale Threadboard draft.
        let read_back = vault_read_file(&dir, "notes/alpha.md").expect("read back");
        assert_eq!(read_back.content, "# Alpha\n\nbase\nexternal line\n");

        // Both the external edit and the base version are recoverable in history.
        let store = TvcsStore::open(
            &dir,
            TvcsOptions {
                encrypt: false,
                ..Default::default()
            },
        )
        .expect("open store");
        let hist = store.history(20).expect("history");
        assert!(hist.len() >= 2);
        assert!(hist.iter().any(|s| s.label.as_deref() == Some("External edit")));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn matching_hash_ignores_metadata_only_mtime_touch() {
        let dir = temp_vault("mtime_touch");
        let created = vault_create_file(&dir, "notes/touch.md", "# Touch\n\nsame\n", false)
            .expect("create file");
        std::thread::sleep(std::time::Duration::from_millis(5));
        // Bump mtime without changing bytes (metadata-only external sync touch).
        let file = dir.join("notes/touch.md");
        atomic_write_bytes(&file, b"# Touch\n\nsame\n").expect("metadata-only rewrite");

        let saved = vault_write_file(
            &dir,
            "notes/touch.md",
            "# Touch\n\nsame\nthreadboard edit\n",
            VaultWriteOptions {
                expected_mtime_ms: Some(created.mtime_ms),
                expected_hash: Some(created.hash),
                abort_on_conflict: true,
                snapshot_before_overwrite: false,
                encrypt_history: false,
                ..Default::default()
            },
        )
        .expect("checked write");
        assert!(!saved.conflict_detected);
        assert!(saved.written);
        assert_eq!(
            vault_read_file(&dir, "notes/touch.md")
                .expect("read back")
                .content,
            "# Touch\n\nsame\nthreadboard edit\n"
        );

        let _ = fs::remove_dir_all(&dir);
    }
}
