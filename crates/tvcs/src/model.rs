use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

pub const OBJECT_KIND_BLOB: u8 = 1;
pub const OBJECT_KIND_TREE: u8 = 2;
pub const OBJECT_KIND_SNAPSHOT: u8 = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TreeEntryKind {
    File,
    Dir,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TreeEntry {
    pub name: String,
    pub kind: TreeEntryKind,
    pub hash: String,
    pub size: u64,
}

/// Content-addressed Merkle tree node for a single directory.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct TreeObject {
    pub entries: Vec<TreeEntry>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SnapshotTrigger {
    Auto,
    Manual,
    Restore,
    Undo,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum FileChange {
    Added {
        path: String,
        hash: String,
        size: u64,
    },
    Modified {
        path: String,
        old_hash: String,
        new_hash: String,
        size: u64,
    },
    Deleted {
        path: String,
        old_hash: String,
    },
    Renamed {
        from: String,
        to: String,
        hash: String,
        size: u64,
    },
}

/// Immutable snapshot entry recorded in the append-only DAG log.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SnapshotRecord {
    pub id: String,
    pub parent: Option<String>,
    pub timestamp_ms: u64,
    pub trigger: SnapshotTrigger,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    pub tree_hash: String,
    pub file_count: usize,
    pub total_bytes: u64,
    pub changes: Vec<FileChange>,
}

/// Single version entry returned when inspecting a file's history.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FileVersionEntry {
    pub snapshot_id: String,
    pub path: String,
    pub blob_hash: String,
    pub timestamp_ms: u64,
    pub size: u64,
    pub trigger: SnapshotTrigger,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    pub renamed_from: Option<String>,
}

/// Cached stat fingerprint for skipping unchanged files during automatic scans.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StatCacheEntry {
    pub size: u64,
    pub mtime_ms: u64,
    pub hash: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct StatCache {
    pub entries: BTreeMap<String, StatCacheEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StoreStats {
    pub snapshots: usize,
    pub objects: usize,
    pub stored_bytes: u64,
    pub latest_files: usize,
    pub latest_raw_bytes: u64,
    pub encrypted: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GcReport {
    pub kept_snapshots: usize,
    pub pruned_snapshots: usize,
    pub deleted_objects: usize,
    pub reclaimed_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VerifyReport {
    pub total_snapshots: usize,
    pub checked_objects: usize,
    pub missing_objects: Vec<String>,
    pub corrupt_objects: Vec<String>,
    pub healthy: bool,
}
