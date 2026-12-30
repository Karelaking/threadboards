//! Zero-ceremony, Git-inspired content-addressed version manager.
//!
//! Uses BLAKE3 content addressing, Zstd compression, optional AES-256-GCM
//! encryption at rest, Merkle trees for folder deduplication, automatic rename
//! tracking, and full non-truncated Patience + Myers diffs.

pub mod canvas_ops;
pub mod crypto;
pub mod db_engine;
pub mod diff;
pub mod error;
pub mod fs_ops;
pub mod graph_layout;
pub mod index;
pub mod markdown;
pub mod model;
pub mod store;
pub mod watcher;

pub use canvas_ops::{extract_canvas_summary, CanvasBounds, CanvasSummary};
pub use db_engine::{
    db_eval_formula_batch, db_parse_csv, db_query_view, DbCalcResult, DbColCalcRequest,
    DbCsvParseResult, DbFilterNode, DbFormulaBatchRequest, DbFormulaBatchResponse, DbGroupBucket,
    DbQueryRequest, DbQueryResponse, DbRowInput, DbSortRule,
};
pub use diff::{
    compute_text_diff, DiffHunk, DiffLine, DiffLineKind, DiffWordSegment, TextDiffResult,
};
pub use error::{TvcsError, TvcsResult};
pub use fs_ops::{
    resolve_safe_path, validate_rel_path, vault_create_file, vault_delete_entry,
    vault_list_folders, vault_read_file, vault_read_files_batch, vault_rename_move,
    vault_write_file, VaultFileReadResult, VaultWriteOptions, VaultWriteResult,
};
pub use graph_layout::{
    compute_barnes_hut_layout, GraphLayoutRequest, GraphLayoutResponse, LayoutLinkInput,
    LayoutNodeInput, LayoutNodePosition,
};
pub use index::{
    FileLinksResult, GraphEdge, IndexSearchHit, IndexStats, IndexSyncReport, IndexedFileKind,
    IndexedFileMeta, TagCount, VaultGraphSnapshot, VaultIndex,
};
pub use markdown::{
    analyze_markdown, store_vault_asset_dedup, AssetStoreResult, MarkdownAnalysis,
    MarkdownHeading,
};
pub use model::{
    FileChange, FileVersionEntry, GcReport, SnapshotRecord, SnapshotTrigger, StoreStats,
    TreeEntry, TreeEntryKind, TreeObject, VerifyReport,
};
pub use store::{TvcsOptions, TvcsStore};
pub use watcher::{VaultChangeBatch, VaultWatcher, VaultWatcherOptions};

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;

    use super::*;

    fn temp_workspace(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "tvcs_test_{name}_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp workspace");
        dir
    }

    #[test]
    fn automatic_capture_dedup_rename_restore_undo_gc() {
        let dir = temp_workspace("lifecycle");
        let store = TvcsStore::open(&dir, TvcsOptions::default()).expect("open store");

        fs::create_dir_all(dir.join("notes")).expect("mkdir");
        fs::write(dir.join("notes/a.md"), "# Hello\n\nFirst draft\n").expect("write a");

        let s1 = store
            .capture(SnapshotTrigger::Auto, None)
            .expect("capture 1")
            .expect("first snapshot created");
        assert_eq!(s1.file_count, 1);

        // No change => no duplicate snapshot
        let s_dup = store
            .capture(SnapshotTrigger::Auto, None)
            .expect("capture dup");
        assert!(s_dup.is_none());

        // Modify file
        fs::write(dir.join("notes/a.md"), "# Hello\n\nSecond draft\n").expect("write a v2");
        let s2 = store
            .capture(SnapshotTrigger::Auto, None)
            .expect("capture 2")
            .expect("second snapshot created");
        assert!(s2.changes.iter().any(|c| matches!(c, FileChange::Modified { .. })));

        // Move/rename file across folders — detected automatically by BLAKE3 hash
        fs::create_dir_all(dir.join("archive")).expect("mkdir archive");
        fs::rename(dir.join("notes/a.md"), dir.join("archive/b.md")).expect("rename");
        let s3 = store
            .capture(SnapshotTrigger::Auto, None)
            .expect("capture 3")
            .expect("third snapshot created");
        assert!(s3.changes.iter().any(|c| matches!(
            c,
            FileChange::Renamed { from, to, .. } if from == "notes/a.md" && to == "archive/b.md"
        )));

        // History on new path follows rename back to original file
        let fh = store
            .file_history("archive/b.md", 10)
            .expect("file history");
        assert!(fh.len() >= 2);
        assert_eq!(fh[0].renamed_from.as_deref(), Some("notes/a.md"));

        // Diff between versions works cleanly
        let d = store
            .diff_blobs(&fh.last().unwrap().blob_hash, &fh[0].blob_hash)
            .expect("diff blobs");
        assert_eq!(d.additions, 1);
        assert_eq!(d.deletions, 1);
        assert!(!d.truncated);

        // Undo reverts workspace cleanly
        store.undo().expect("undo");
        assert!(dir.join("notes/a.md").exists());

        // Stats and GC succeed
        let st = store.stats().expect("stats");
        assert!(st.encrypted);
        assert!(st.snapshots >= 3);
        let gc = store.gc(7, 2).expect("gc");
        assert!(gc.kept_snapshots <= 2);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn full_diff_handles_large_files_without_truncation() {
        let mut before_lines: Vec<String> = (0..3000).map(|i| format!("line {i}")).collect();
        let mut after_lines = before_lines.clone();
        after_lines[10] = "CHANGED START".to_string();
        after_lines[2990] = "CHANGED END".to_string();
        let before = before_lines.join("\n");
        let after = after_lines.join("\n");
        before_lines.clear();

        let res = compute_text_diff(&before, &after);
        assert!(!res.truncated);
        assert_eq!(res.additions, 2);
        assert_eq!(res.deletions, 2);
        assert_eq!(res.hunks.len(), 2);
    }
}
