use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::crypto::{blake3_hex, decode_envelope, encode_envelope, is_valid_hash, StoreCipher};
use crate::diff::{compute_text_diff, TextDiffResult};
use crate::error::{TvcsError, TvcsResult};
use crate::model::{
    FileChange, FileVersionEntry, GcReport, SnapshotRecord, SnapshotTrigger, StatCache,
    StatCacheEntry, StoreStats, TreeEntry, TreeEntryKind, TreeObject, VerifyReport,
    OBJECT_KIND_BLOB, OBJECT_KIND_SNAPSHOT, OBJECT_KIND_TREE,
};

const STORE_REL_DIR: &str = ".threadboard/tvcs";
const OBJECTS_DIR_NAME: &str = "objects";
const SNAPSHOTS_FILE_NAME: &str = "snapshots.jsonl";
const STAT_CACHE_FILE_NAME: &str = "stat-cache.json";
const KEY_FILE_NAME: &str = ".key";
const IGNORE_FILE_NAME: &str = ".tvcsignore";
const DEFAULT_ZSTD_LEVEL: i32 = 3;
const DEFAULT_SKIP_DIRS: &[&str] = &[".threadboard", ".modus", ".git", "node_modules", "target"];

#[derive(Debug, Clone)]
pub struct TvcsOptions {
    pub encrypt: bool,
    pub zstd_level: i32,
}

impl Default for TvcsOptions {
    fn default() -> Self {
        Self {
            encrypt: true,
            zstd_level: DEFAULT_ZSTD_LEVEL,
        }
    }
}

#[derive(Debug, Clone)]
struct FlatFile {
    hash: String,
    size: u64,
}

/// Zero-ceremony, automatic content-addressed version store for any folder.
///
/// Opens transparently without requiring `init`, `status`, `add`, or `commit`.
pub struct TvcsStore {
    root: PathBuf,
    objects_dir: PathBuf,
    snapshots_path: PathBuf,
    stat_cache_path: PathBuf,
    cipher: Option<StoreCipher>,
    zstd_level: i32,
}

impl TvcsStore {
    /// Opens (and lazily prepares on first write) the version store for `root`.
    pub fn open(root: impl AsRef<Path>, options: TvcsOptions) -> TvcsResult<Self> {
        let root = root.as_ref().to_path_buf();
        if !root.exists() {
            return Err(TvcsError::NotFound(format!(
                "Workspace directory does not exist: {}",
                root.display()
            )));
        }
        let store_dir = root.join(STORE_REL_DIR);
        let objects_dir = store_dir.join(OBJECTS_DIR_NAME);
        let snapshots_path = store_dir.join(SNAPSHOTS_FILE_NAME);
        let stat_cache_path = store_dir.join(STAT_CACHE_FILE_NAME);

        let salt = blake3_hex(root.to_string_lossy().as_bytes());
        let cipher = if options.encrypt {
            let key_path = store_dir.join(KEY_FILE_NAME);
            Some(StoreCipher::load_or_create(&key_path, salt.as_bytes())?)
        } else {
            None
        };

        Ok(Self {
            root,
            objects_dir,
            snapshots_path,
            stat_cache_path,
            cipher,
            zstd_level: options.zstd_level,
        })
    }

    /// Returns the vault root directory tracked by this store.
    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Automatically captures a snapshot of the entire workspace if anything changed.
    ///
    /// Returns `Ok(None)` when the workspace matches the latest snapshot identically.
    pub fn capture(
        &self,
        trigger: SnapshotTrigger,
        label: Option<String>,
    ) -> TvcsResult<Option<SnapshotRecord>> {
        self.ensure_dirs()?;
        let ignore_rules = self.load_ignore_rules();
        let cache = self.load_stat_cache();
        let mut next_cache = StatCache::default();
        let mut current_files: BTreeMap<String, FlatFile> = BTreeMap::new();

        self.walk_and_store_blobs(
            &self.root,
            "",
            &ignore_rules,
            &cache,
            &mut next_cache,
            &mut current_files,
        )?;

        self.save_stat_cache(&next_cache)?;

        let tree_hash = self.build_and_store_tree_from_flat(&current_files)?;
        let latest = self.latest_snapshot()?;
        let clean_label = label
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        if let Some(prev) = &latest {
            if prev.tree_hash == tree_hash && clean_label.is_none() {
                return Ok(None);
            }
        }

        let prev_files = match &latest {
            Some(prev) => self.flatten_tree(&prev.tree_hash)?,
            None => BTreeMap::new(),
        };
        let changes = compute_changes(&prev_files, &current_files);
        let total_bytes = current_files.values().map(|f| f.size).sum();

        let record = self.persist_snapshot(
            latest.map(|s| s.id),
            trigger,
            clean_label,
            tree_hash,
            current_files.len(),
            total_bytes,
            changes,
        )?;
        Ok(Some(record))
    }

    /// Fast single-file capture path for automatic editor autosaves.
    ///
    /// Reuses the previous snapshot tree and updates only the touched path (O(depth)).
    pub fn capture_file(
        &self,
        rel_path: &str,
        trigger: SnapshotTrigger,
        label: Option<String>,
    ) -> TvcsResult<Option<SnapshotRecord>> {
        self.ensure_dirs()?;
        let clean = normalize_rel_path(rel_path)?;
        let abs = self.root.join(&clean);
        let latest = self.latest_snapshot()?;
        let mut files = match &latest {
            Some(prev) => self.flatten_tree(&prev.tree_hash)?,
            None => BTreeMap::new(),
        };

        let prev_files = files.clone();
        let clean_label = label
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        if abs.is_file() {
            let data = fs::read(&abs)?;
            let meta = fs::metadata(&abs)?;
            let size = data.len() as u64;
            let mtime_ms = system_time_ms(meta.modified().ok());
            let hash = self.put_object(OBJECT_KIND_BLOB, &data)?;

            let mut cache = self.load_stat_cache();
            cache
                .entries
                .insert(clean.clone(), StatCacheEntry { size, mtime_ms, hash: hash.clone() });
            let _ = self.save_stat_cache(&cache);

            files.insert(clean, FlatFile { hash, size });
        } else {
            files.remove(&clean);
        }

        let tree_hash = self.build_and_store_tree_from_flat(&files)?;
        if let Some(prev) = &latest {
            if prev.tree_hash == tree_hash && clean_label.is_none() {
                return Ok(None);
            }
        }

        let changes = compute_changes(&prev_files, &files);
        let total_bytes = files.values().map(|f| f.size).sum();

        let record = self.persist_snapshot(
            latest.map(|s| s.id),
            trigger,
            clean_label,
            tree_hash,
            files.len(),
            total_bytes,
            changes,
        )?;
        Ok(Some(record))
    }

    /// Returns snapshots ordered newest-first.
    pub fn history(&self, limit: usize) -> TvcsResult<Vec<SnapshotRecord>> {
        let mut all = self.load_snapshots()?;
        all.reverse();
        if limit > 0 && all.len() > limit {
            all.truncate(limit);
        }
        Ok(all)
    }

    /// Traces a file's version history newest-first, automatically following renames.
    pub fn file_history(
        &self,
        rel_path: &str,
        limit: usize,
    ) -> TvcsResult<Vec<FileVersionEntry>> {
        let mut tracked_path = normalize_rel_path(rel_path)?;
        let snapshots = self.load_snapshots()?;
        let mut results: Vec<FileVersionEntry> = Vec::new();
        let mut last_seen_hash: Option<String> = None;

        for snap in snapshots.into_iter().rev() {
            let mut renamed_from: Option<String> = None;
            let mut matched_change = false;

            for change in &snap.changes {
                match change {
                    FileChange::Renamed { from, to, hash, size } if to == &tracked_path => {
                        results.push(FileVersionEntry {
                            snapshot_id: snap.id.clone(),
                            path: tracked_path.clone(),
                            blob_hash: hash.clone(),
                            timestamp_ms: snap.timestamp_ms,
                            size: *size,
                            trigger: snap.trigger,
                            label: snap.label.clone(),
                            renamed_from: Some(from.clone()),
                        });
                        last_seen_hash = Some(hash.clone());
                        renamed_from = Some(from.clone());
                        matched_change = true;
                        break;
                    }
                    FileChange::Modified {
                        path,
                        new_hash,
                        size,
                        ..
                    } if path == &tracked_path => {
                        results.push(FileVersionEntry {
                            snapshot_id: snap.id.clone(),
                            path: tracked_path.clone(),
                            blob_hash: new_hash.clone(),
                            timestamp_ms: snap.timestamp_ms,
                            size: *size,
                            trigger: snap.trigger,
                            label: snap.label.clone(),
                            renamed_from: None,
                        });
                        last_seen_hash = Some(new_hash.clone());
                        matched_change = true;
                        break;
                    }
                    FileChange::Added { path, hash, size } if path == &tracked_path => {
                        results.push(FileVersionEntry {
                            snapshot_id: snap.id.clone(),
                            path: tracked_path.clone(),
                            blob_hash: hash.clone(),
                            timestamp_ms: snap.timestamp_ms,
                            size: *size,
                            trigger: snap.trigger,
                            label: snap.label.clone(),
                            renamed_from: None,
                        });
                        last_seen_hash = Some(hash.clone());
                        matched_change = true;
                        break;
                    }
                    _ => {}
                }
            }

            if !matched_change && last_seen_hash.is_none() {
                let files = self.flatten_tree(&snap.tree_hash)?;
                if let Some(file) = files.get(&tracked_path) {
                    results.push(FileVersionEntry {
                        snapshot_id: snap.id.clone(),
                        path: tracked_path.clone(),
                        blob_hash: file.hash.clone(),
                        timestamp_ms: snap.timestamp_ms,
                        size: file.size,
                        trigger: snap.trigger,
                        label: snap.label.clone(),
                        renamed_from: None,
                    });
                    last_seen_hash = Some(file.hash.clone());
                }
            }

            if let Some(prev_path) = renamed_from {
                tracked_path = prev_path;
            }
            if limit > 0 && results.len() >= limit {
                break;
            }
        }

        Ok(results)
    }

    /// Reads and verifies raw blob bytes by BLAKE3 hash.
    pub fn read_blob(&self, hash: &str) -> TvcsResult<Vec<u8>> {
        let (kind, bytes) = self.get_object(hash)?;
        if kind != OBJECT_KIND_BLOB {
            return Err(TvcsError::CorruptObject(format!(
                "Object {hash} is not a blob (kind {kind})"
            )));
        }
        Ok(bytes)
    }

    /// Reads a UTF-8 file blob by BLAKE3 hash.
    pub fn read_blob_utf8(&self, hash: &str) -> TvcsResult<String> {
        let bytes = self.read_blob(hash)?;
        String::from_utf8(bytes)
            .map_err(|e| TvcsError::CorruptObject(format!("Blob {hash} is not valid UTF-8: {e}")))
    }

    /// Reads a file's contents at a specific snapshot ID.
    pub fn read_file_at(&self, snapshot_id: &str, rel_path: &str) -> TvcsResult<Vec<u8>> {
        let clean = normalize_rel_path(rel_path)?;
        let snap = self.find_snapshot(snapshot_id)?;
        let files = self.flatten_tree(&snap.tree_hash)?;
        let entry = files.get(&clean).ok_or_else(|| {
            TvcsError::NotFound(format!("{clean} does not exist in snapshot {snapshot_id}"))
        })?;
        self.read_blob(&entry.hash)
    }

    /// Computes a full zero-truncation diff between two text blob hashes.
    pub fn diff_blobs(&self, old_hash: &str, new_hash: &str) -> TvcsResult<TextDiffResult> {
        let before = if old_hash.is_empty() {
            String::new()
        } else {
            self.read_blob_utf8(old_hash)?
        };
        let after = if new_hash.is_empty() {
            String::new()
        } else {
            self.read_blob_utf8(new_hash)?
        };
        Ok(compute_text_diff(&before, &after))
    }

    /// Restores a single file from a blob hash, automatically saving a safety backup first.
    pub fn restore_file(&self, rel_path: &str, blob_hash: &str) -> TvcsResult<()> {
        let clean = normalize_rel_path(rel_path)?;
        let data = self.read_blob(blob_hash)?;
        let _ = self.capture_file(
            &clean,
            SnapshotTrigger::Restore,
            Some(format!("Before restoring {clean}")),
        );
        let dest = self.root.join(&clean);
        atomic_write(&dest, &data)?;
        Ok(())
    }

    /// Restores the entire workspace to `snapshot_id`, saving a safety backup first.
    pub fn restore_snapshot(&self, snapshot_id: &str) -> TvcsResult<SnapshotRecord> {
        let target = self.find_snapshot(snapshot_id)?;
        let target_files = self.flatten_tree(&target.tree_hash)?;
        let _ = self.capture(
            SnapshotTrigger::Restore,
            Some(format!("Before restore to {}", &target.id[..8])),
        )?;

        let current = self.latest_snapshot()?;
        if let Some(prev) = current {
            let prev_files = self.flatten_tree(&prev.tree_hash)?;
            for path in prev_files.keys() {
                if !target_files.contains_key(path) {
                    let abs = self.root.join(path);
                    if abs.is_file() {
                        let _ = fs::remove_file(&abs);
                    }
                }
            }
        }

        for (path, file) in &target_files {
            let data = self.read_blob(&file.hash)?;
            let dest = self.root.join(path);
            atomic_write(&dest, &data)?;
        }

        let created = self.capture(
            SnapshotTrigger::Restore,
            Some(format!("Restored {}", &target.id[..8])),
        )?;
        Ok(created.unwrap_or(target))
    }

    /// One-step undo: restores the snapshot immediately before the latest one.
    pub fn undo(&self) -> TvcsResult<SnapshotRecord> {
        let snapshots = self.load_snapshots()?;
        if snapshots.len() < 2 {
            return Err(TvcsError::NotFound(
                "Need at least two snapshots to undo.".into(),
            ));
        }
        let target = &snapshots[snapshots.len() - 2];
        let target_id = target.id.clone();
        self.restore_snapshot(&target_id)
    }

    /// Mark-and-sweep garbage collector keeping snapshots within `keep_days` / `max_snapshots`.
    pub fn gc(&self, keep_days: u64, max_snapshots: usize) -> TvcsResult<GcReport> {
        let snapshots = self.load_snapshots()?;
        if snapshots.is_empty() {
            return Ok(GcReport {
                kept_snapshots: 0,
                pruned_snapshots: 0,
                deleted_objects: 0,
                reclaimed_bytes: 0,
            });
        }

        let now = now_ms();
        let cutoff = now.saturating_sub(keep_days.saturating_mul(24 * 60 * 60 * 1000));
        let mut kept: Vec<SnapshotRecord> = snapshots
            .iter()
            .filter(|s| s.timestamp_ms >= cutoff || s.label.is_some())
            .cloned()
            .collect();

        // Always keep at least the latest snapshot.
        if kept.is_empty() {
            if let Some(last) = snapshots.last() {
                kept.push(last.clone());
            }
        }
        if max_snapshots > 0 && kept.len() > max_snapshots {
            let start = kept.len() - max_snapshots;
            kept = kept.split_off(start);
        }

        let pruned_snapshots = snapshots.len().saturating_sub(kept.len());
        let mut reachable: HashSet<String> = HashSet::new();
        for snap in &kept {
            reachable.insert(snap.id.clone());
            self.mark_tree_reachable(&snap.tree_hash, &mut reachable)?;
        }

        self.save_snapshots(&kept)?;

        let mut deleted_objects = 0usize;
        let mut reclaimed_bytes = 0u64;
        if self.objects_dir.is_dir() {
            for shard in fs::read_dir(&self.objects_dir)? {
                let shard = shard?;
                if !shard.file_type()?.is_dir() {
                    continue;
                }
                let shard_name = shard.file_name().to_string_lossy().to_string();
                for entry in fs::read_dir(shard.path())? {
                    let entry = entry?;
                    let fname = entry.file_name().to_string_lossy().to_string();
                    let Some(rest) = fname.strip_suffix(".tvcs") else {
                        continue;
                    };
                    let hash = format!("{shard_name}{rest}");
                    if !reachable.contains(&hash) {
                        reclaimed_bytes += entry.metadata().map(|m| m.len()).unwrap_or(0);
                        fs::remove_file(entry.path())?;
                        deleted_objects += 1;
                    }
                }
            }
        }

        Ok(GcReport {
            kept_snapshots: kept.len(),
            pruned_snapshots,
            deleted_objects,
            reclaimed_bytes,
        })
    }

    /// Computes storage, deduplication, and snapshot statistics.
    pub fn stats(&self) -> TvcsResult<StoreStats> {
        let snapshots = self.load_snapshots()?;
        let (objects, stored_bytes) = self.count_objects()?;
        let latest = snapshots.last();
        Ok(StoreStats {
            snapshots: snapshots.len(),
            objects,
            stored_bytes,
            latest_files: latest.map(|s| s.file_count).unwrap_or(0),
            latest_raw_bytes: latest.map(|s| s.total_bytes).unwrap_or(0),
            encrypted: self.cipher.is_some(),
        })
    }

    /// Read-only integrity audit over every snapshot, tree, and blob object.
    ///
    /// Never modifies or deletes any user file or history object.
    pub fn verify(&self) -> TvcsResult<VerifyReport> {
        let snapshots = self.load_snapshots()?;
        let mut missing_objects: Vec<String> = Vec::new();
        let mut corrupt_objects: Vec<String> = Vec::new();
        let mut checked_objects = 0usize;

        let mut blob_hashes: HashSet<String> = HashSet::new();
        let mut tree_stack: Vec<String> = Vec::new();
        for snap in &snapshots {
            blob_hashes.insert(snap.id.clone());
            tree_stack.push(snap.tree_hash.clone());
        }

        let mut visited_trees: HashSet<String> = HashSet::new();
        while let Some(tree_hash) = tree_stack.pop() {
            if !visited_trees.insert(tree_hash.clone()) {
                continue;
            }
            checked_objects += 1;
            let tree = match self.get_tree(&tree_hash) {
                Ok(t) => t,
                Err(TvcsError::NotFound(_)) => {
                    missing_objects.push(tree_hash);
                    continue;
                }
                Err(_) => {
                    corrupt_objects.push(tree_hash);
                    continue;
                }
            };
            for entry in tree.entries {
                match entry.kind {
                    TreeEntryKind::File => {
                        blob_hashes.insert(entry.hash);
                    }
                    TreeEntryKind::Dir => tree_stack.push(entry.hash),
                }
            }
        }

        for hash in blob_hashes {
            if visited_trees.contains(&hash) {
                continue;
            }
            checked_objects += 1;
            match self.object_path(&hash) {
                Ok(path) if !path.exists() => missing_objects.push(hash),
                Ok(_) => {
                    if self.get_object(&hash).is_err() {
                        corrupt_objects.push(hash);
                    }
                }
                Err(_) => corrupt_objects.push(hash),
            }
        }

        missing_objects.sort();
        missing_objects.dedup();
        corrupt_objects.sort();
        corrupt_objects.dedup();
        let healthy = missing_objects.is_empty() && corrupt_objects.is_empty();

        Ok(VerifyReport {
            total_snapshots: snapshots.len(),
            checked_objects,
            missing_objects,
            corrupt_objects,
            healthy,
        })
    }

    fn ensure_dirs(&self) -> TvcsResult<()> {
        fs::create_dir_all(&self.objects_dir)?;
        Ok(())
    }

    fn object_path(&self, hash: &str) -> TvcsResult<PathBuf> {
        if !is_valid_hash(hash) {
            return Err(TvcsError::InvalidHash(hash.to_string()));
        }
        Ok(self
            .objects_dir
            .join(&hash[..2])
            .join(format!("{}.tvcs", &hash[2..])))
    }

    fn put_object(&self, kind: u8, raw: &[u8]) -> TvcsResult<String> {
        let hash = blake3_hex(raw);
        let path = self.object_path(&hash)?;
        if path.exists() {
            return Ok(hash);
        }
        let encoded = encode_envelope(kind, raw, self.zstd_level, self.cipher.as_ref())?;
        atomic_write(&path, &encoded)?;
        Ok(hash)
    }

    fn get_object(&self, hash: &str) -> TvcsResult<(u8, Vec<u8>)> {
        let path = self.object_path(hash)?;
        if !path.exists() {
            return Err(TvcsError::NotFound(format!("Object not found: {hash}")));
        }
        let envelope = fs::read(&path)?;
        let (kind, plaintext) = decode_envelope(&envelope, self.cipher.as_ref())?;
        if blake3_hex(&plaintext) != hash {
            return Err(TvcsError::CorruptObject(format!(
                "BLAKE3 checksum mismatch for object {hash}"
            )));
        }
        Ok((kind, plaintext))
    }

    fn put_tree(&self, tree: &TreeObject) -> TvcsResult<String> {
        let json = serde_json::to_vec(tree)?;
        self.put_object(OBJECT_KIND_TREE, &json)
    }

    fn get_tree(&self, hash: &str) -> TvcsResult<TreeObject> {
        let (kind, bytes) = self.get_object(hash)?;
        if kind != OBJECT_KIND_TREE {
            return Err(TvcsError::CorruptObject(format!(
                "Object {hash} is not a tree (kind {kind})"
            )));
        }
        Ok(serde_json::from_slice(&bytes)?)
    }

    fn build_and_store_tree_from_flat(
        &self,
        files: &BTreeMap<String, FlatFile>,
    ) -> TvcsResult<String> {
        let mut dir_children: HashMap<String, Vec<TreeEntry>> = HashMap::new();
        let mut all_dirs: HashSet<String> = HashSet::new();
        all_dirs.insert(String::new());

        for (path, file) in files {
            let (parent, name) = split_parent(path);
            let mut cur = parent.to_string();
            loop {
                all_dirs.insert(cur.clone());
                if cur.is_empty() {
                    break;
                }
                let (next_parent, _) = split_parent(&cur);
                cur = next_parent.to_string();
            }
            dir_children.entry(parent.to_string()).or_default().push(TreeEntry {
                name: name.to_string(),
                kind: TreeEntryKind::File,
                hash: file.hash.clone(),
                size: file.size,
            });
        }

        let mut dirs_sorted: Vec<String> = all_dirs.into_iter().collect();
        // Process deepest directories first (root "" has depth 0, top-level dirs have depth 1)
        // so every child tree hash is ready before its parent is built.
        let dir_depth = |d: &str| if d.is_empty() { 0 } else { d.matches('/').count() + 1 };
        dirs_sorted.sort_by(|a, b| dir_depth(b).cmp(&dir_depth(a)).then(a.cmp(b)));

        let mut dir_hashes: HashMap<String, (String, u64)> = HashMap::new();
        for dir in dirs_sorted {
            let mut entries = dir_children.remove(&dir).unwrap_or_default();
            entries.sort_by(|a, b| a.name.cmp(&b.name));
            let total_size = entries.iter().map(|e| e.size).sum();
            let tree_hash = self.put_tree(&TreeObject { entries })?;
            dir_hashes.insert(dir.clone(), (tree_hash.clone(), total_size));

            if !dir.is_empty() {
                let (parent, name) = split_parent(&dir);
                dir_children.entry(parent.to_string()).or_default().push(TreeEntry {
                    name: name.to_string(),
                    kind: TreeEntryKind::Dir,
                    hash: tree_hash,
                    size: total_size,
                });
            }
        }

        dir_hashes
            .remove("")
            .map(|(h, _)| h)
            .ok_or_else(|| TvcsError::CorruptObject("Failed to compute root tree hash".into()))
    }

    fn flatten_tree(&self, tree_hash: &str) -> TvcsResult<BTreeMap<String, FlatFile>> {
        let mut out = BTreeMap::new();
        self.flatten_tree_rec(tree_hash, "", &mut out)?;
        Ok(out)
    }

    fn flatten_tree_rec(
        &self,
        tree_hash: &str,
        prefix: &str,
        out: &mut BTreeMap<String, FlatFile>,
    ) -> TvcsResult<()> {
        let tree = self.get_tree(tree_hash)?;
        for entry in tree.entries {
            let rel = if prefix.is_empty() {
                entry.name
            } else {
                format!("{prefix}/{}", entry.name)
            };
            match entry.kind {
                TreeEntryKind::File => {
                    out.insert(
                        rel,
                        FlatFile {
                            hash: entry.hash,
                            size: entry.size,
                        },
                    );
                }
                TreeEntryKind::Dir => {
                    self.flatten_tree_rec(&entry.hash, &rel, out)?;
                }
            }
        }
        Ok(())
    }

    fn mark_tree_reachable(&self, tree_hash: &str, out: &mut HashSet<String>) -> TvcsResult<()> {
        if !out.insert(tree_hash.to_string()) {
            return Ok(());
        }
        let tree = self.get_tree(tree_hash)?;
        for entry in tree.entries {
            match entry.kind {
                TreeEntryKind::File => {
                    out.insert(entry.hash);
                }
                TreeEntryKind::Dir => {
                    self.mark_tree_reachable(&entry.hash, out)?;
                }
            }
        }
        Ok(())
    }

    fn walk_and_store_blobs(
        &self,
        dir: &Path,
        prefix: &str,
        ignore_rules: &[String],
        prev_cache: &StatCache,
        next_cache: &mut StatCache,
        out: &mut BTreeMap<String, FlatFile>,
    ) -> TvcsResult<()> {
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let file_name = entry.file_name().to_string_lossy().to_string();
            if should_ignore_name(&file_name) {
                continue;
            }
            let rel = if prefix.is_empty() {
                file_name.clone()
            } else {
                format!("{prefix}/{file_name}")
            };
            if is_ignored(&rel, ignore_rules) {
                continue;
            }
            let file_type = entry.file_type()?;
            if file_type.is_symlink() {
                continue;
            }
            if file_type.is_dir() {
                self.walk_and_store_blobs(
                    &entry.path(),
                    &rel,
                    ignore_rules,
                    prev_cache,
                    next_cache,
                    out,
                )?;
            } else if file_type.is_file() {
                let meta = fs::metadata(entry.path())?;
                let size = meta.len();
                let mtime_ms = system_time_ms(meta.modified().ok());
                let cached_hash = prev_cache
                    .entries
                    .get(&rel)
                    .filter(|c| c.size == size && c.mtime_ms == mtime_ms)
                    .map(|c| c.hash.clone())
                    .filter(|h| self.object_path(h).map(|p| p.exists()).unwrap_or(false));

                let hash = match cached_hash {
                    Some(h) => h,
                    None => {
                        let bytes = fs::read(entry.path())?;
                        self.put_object(OBJECT_KIND_BLOB, &bytes)?
                    }
                };
                next_cache
                    .entries
                    .insert(rel.clone(), StatCacheEntry { size, mtime_ms, hash: hash.clone() });
                out.insert(rel, FlatFile { hash, size });
            }
        }
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    fn persist_snapshot(
        &self,
        parent: Option<String>,
        trigger: SnapshotTrigger,
        label: Option<String>,
        tree_hash: String,
        file_count: usize,
        total_bytes: u64,
        changes: Vec<FileChange>,
    ) -> TvcsResult<SnapshotRecord> {
        let timestamp_ms = now_ms();
        let seed = format!(
            "{}|{}|{}|{}",
            parent.as_deref().unwrap_or(""),
            tree_hash,
            timestamp_ms,
            label.as_deref().unwrap_or("")
        );
        let id = self.put_object(OBJECT_KIND_SNAPSHOT, seed.as_bytes())?;
        let record = SnapshotRecord {
            id,
            parent,
            timestamp_ms,
            trigger,
            label,
            tree_hash,
            file_count,
            total_bytes,
            changes,
        };
        let line = serde_json::to_string(&record)?;
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.snapshots_path)?;
        writeln!(file, "{line}")?;
        file.sync_all()?;
        Ok(record)
    }

    fn load_snapshots(&self) -> TvcsResult<Vec<SnapshotRecord>> {
        if !self.snapshots_path.exists() {
            return Ok(Vec::new());
        }
        let text = fs::read_to_string(&self.snapshots_path)?;
        let mut out = Vec::new();
        for line in text.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Ok(rec) = serde_json::from_str::<SnapshotRecord>(trimmed) {
                out.push(rec);
            }
        }
        Ok(out)
    }

    fn save_snapshots(&self, snapshots: &[SnapshotRecord]) -> TvcsResult<()> {
        let mut buf = String::new();
        for snap in snapshots {
            buf.push_str(&serde_json::to_string(snap)?);
            buf.push('\n');
        }
        atomic_write(&self.snapshots_path, buf.as_bytes())
    }

    fn latest_snapshot(&self) -> TvcsResult<Option<SnapshotRecord>> {
        Ok(self.load_snapshots()?.pop())
    }

    fn find_snapshot(&self, id_or_prefix: &str) -> TvcsResult<SnapshotRecord> {
        let needle = id_or_prefix.trim().to_lowercase();
        let snapshots = self.load_snapshots()?;
        snapshots
            .into_iter()
            .rev()
            .find(|s| s.id == needle || s.id.starts_with(&needle))
            .ok_or_else(|| TvcsError::NotFound(format!("Snapshot not found: {id_or_prefix}")))
    }

    fn load_stat_cache(&self) -> StatCache {
        fs::read_to_string(&self.stat_cache_path)
            .ok()
            .and_then(|s| serde_json::from_str::<StatCache>(&s).ok())
            .unwrap_or_default()
    }

    fn save_stat_cache(&self, cache: &StatCache) -> TvcsResult<()> {
        let bytes = serde_json::to_vec(cache)?;
        atomic_write(&self.stat_cache_path, &bytes)
    }

    fn load_ignore_rules(&self) -> Vec<String> {
        let path = self.root.join(IGNORE_FILE_NAME);
        let Ok(raw) = fs::read_to_string(path) else {
            return Vec::new();
        };
        raw.lines()
            .map(str::trim)
            .filter(|l| !l.is_empty() && !l.starts_with('#'))
            .map(|l| l.trim_end_matches('/').to_string())
            .collect()
    }

    fn count_objects(&self) -> TvcsResult<(usize, u64)> {
        if !self.objects_dir.is_dir() {
            return Ok((0, 0));
        }
        let mut count = 0usize;
        let mut bytes = 0u64;
        for shard in fs::read_dir(&self.objects_dir)? {
            let shard = shard?;
            if !shard.file_type()?.is_dir() {
                continue;
            }
            for entry in fs::read_dir(shard.path())? {
                let entry = entry?;
                if entry.file_name().to_string_lossy().ends_with(".tvcs") {
                    count += 1;
                    bytes += entry.metadata().map(|m| m.len()).unwrap_or(0);
                }
            }
        }
        Ok((count, bytes))
    }
}

fn compute_changes(
    prev: &BTreeMap<String, FlatFile>,
    next: &BTreeMap<String, FlatFile>,
) -> Vec<FileChange> {
    let mut deleted: Vec<(String, FlatFile)> = Vec::new();
    let mut added: Vec<(String, FlatFile)> = Vec::new();
    let mut changes: Vec<FileChange> = Vec::new();

    for (path, old_file) in prev {
        match next.get(path) {
            None => deleted.push((path.clone(), old_file.clone())),
            Some(new_file) if new_file.hash != old_file.hash => {
                changes.push(FileChange::Modified {
                    path: path.clone(),
                    old_hash: old_file.hash.clone(),
                    new_hash: new_file.hash.clone(),
                    size: new_file.size,
                });
            }
            Some(_) => {}
        }
    }

    for (path, new_file) in next {
        if !prev.contains_key(path) {
            added.push((path.clone(), new_file.clone()));
        }
    }

    // Detect exact content-addressed renames and moves automatically.
    let mut deleted_by_hash: HashMap<String, Vec<String>> = HashMap::new();
    for (path, file) in &deleted {
        deleted_by_hash
            .entry(file.hash.clone())
            .or_default()
            .push(path.clone());
    }
    let mut matched_deleted: HashSet<String> = HashSet::new();

    for (new_path, new_file) in added {
        if let Some(old_paths) = deleted_by_hash.get_mut(&new_file.hash) {
            if let Some(old_path) = old_paths.pop() {
                matched_deleted.insert(old_path.clone());
                changes.push(FileChange::Renamed {
                    from: old_path,
                    to: new_path,
                    hash: new_file.hash,
                    size: new_file.size,
                });
                continue;
            }
        }
        changes.push(FileChange::Added {
            path: new_path,
            hash: new_file.hash,
            size: new_file.size,
        });
    }

    for (old_path, old_file) in deleted {
        if !matched_deleted.contains(&old_path) {
            changes.push(FileChange::Deleted {
                path: old_path,
                old_hash: old_file.hash,
            });
        }
    }

    changes
}

fn should_ignore_name(name: &str) -> bool {
    DEFAULT_SKIP_DIRS.contains(&name) || name.ends_with(".tmp") || name.ends_with(".tvcs-tmp")
}

fn is_ignored(rel: &str, rules: &[String]) -> bool {
    rules.iter().any(|rule| {
        if let Some(suffix) = rule.strip_prefix('*') {
            !suffix.is_empty() && rel.ends_with(suffix)
        } else {
            rel == rule || rel.starts_with(&format!("{rule}/"))
        }
    })
}

fn split_parent(rel: &str) -> (&str, &str) {
    match rel.rfind('/') {
        Some(idx) => (&rel[..idx], &rel[idx + 1..]),
        None => ("", rel),
    }
}

fn normalize_rel_path(raw: &str) -> TvcsResult<String> {
    if raw.contains('\0') {
        return Err(TvcsError::InvalidPath("Null byte in path".into()));
    }
    let replaced = raw.trim().replace('\\', "/");
    let path = Path::new(&replaced);
    let mut parts: Vec<String> = Vec::new();
    for comp in path.components() {
        match comp {
            Component::Normal(os) => {
                let s = os.to_string_lossy().to_string();
                if s.is_empty() {
                    continue;
                }
                parts.push(s);
            }
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(TvcsError::InvalidPath(format!(
                    "Unsafe path component in '{raw}'"
                )));
            }
        }
    }
    if parts.is_empty() {
        return Err(TvcsError::InvalidPath("Empty relative path".into()));
    }
    Ok(parts.join("/"))
}

fn atomic_write(dest: &Path, data: &[u8]) -> TvcsResult<()> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = dest.with_extension("tvcs-tmp");
    {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(data)?;
        f.sync_all()?;
    }
    fs::rename(&tmp, dest)?;
    Ok(())
}

fn system_time_ms(time: Option<SystemTime>) -> u64 {
    time.and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn now_ms() -> u64 {
    system_time_ms(Some(SystemTime::now()))
}
