use tvcs::{
    compute_text_diff, FileLinksResult, FileVersionEntry, GcReport, IndexSearchHit, IndexStats,
    IndexSyncReport, IndexedFileMeta, SnapshotRecord, SnapshotTrigger, StoreStats, TagCount,
    TextDiffResult, TvcsOptions, TvcsStore, VaultGraphSnapshot, VaultIndex, VerifyReport,
};

fn open_store(root: &str, encrypt: Option<bool>) -> Result<TvcsStore, String> {
    let opts = TvcsOptions {
        encrypt: encrypt.unwrap_or(true),
        ..Default::default()
    };
    TvcsStore::open(root, opts).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn tvcs_capture(
    root: String,
    label: Option<String>,
    manual: Option<bool>,
    encrypt: Option<bool>,
) -> Result<Option<SnapshotRecord>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = open_store(&root, encrypt)?;
        let trigger = if manual.unwrap_or(false) {
            SnapshotTrigger::Manual
        } else {
            SnapshotTrigger::Auto
        };
        store.capture(trigger, label).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn tvcs_capture_file(
    root: String,
    rel_path: String,
    label: Option<String>,
    manual: Option<bool>,
    encrypt: Option<bool>,
) -> Result<Option<SnapshotRecord>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = open_store(&root, encrypt)?;
        let trigger = if manual.unwrap_or(false) {
            SnapshotTrigger::Manual
        } else {
            SnapshotTrigger::Auto
        };
        store
            .capture_file(&rel_path, trigger, label)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn tvcs_history(
    root: String,
    limit: Option<usize>,
    encrypt: Option<bool>,
) -> Result<Vec<SnapshotRecord>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = open_store(&root, encrypt)?;
        store
            .history(limit.unwrap_or(50))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn tvcs_file_history(
    root: String,
    rel_path: String,
    limit: Option<usize>,
    encrypt: Option<bool>,
) -> Result<Vec<FileVersionEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = open_store(&root, encrypt)?;
        store
            .file_history(&rel_path, limit.unwrap_or(50))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn tvcs_read_blob(
    root: String,
    hash: String,
    encrypt: Option<bool>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = open_store(&root, encrypt)?;
        store.read_blob_utf8(&hash).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn tvcs_diff_blobs(
    root: String,
    old_hash: String,
    new_hash: String,
    encrypt: Option<bool>,
) -> Result<TextDiffResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = open_store(&root, encrypt)?;
        store
            .diff_blobs(&old_hash, &new_hash)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn tvcs_diff_texts(before: String, after: String) -> Result<TextDiffResult, String> {
    tauri::async_runtime::spawn_blocking(move || compute_text_diff(&before, &after))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn tvcs_restore_file(
    root: String,
    rel_path: String,
    blob_hash: String,
    encrypt: Option<bool>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = open_store(&root, encrypt)?;
        store
            .restore_file(&rel_path, &blob_hash)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn tvcs_restore_snapshot(
    root: String,
    snapshot_id: String,
    encrypt: Option<bool>,
) -> Result<SnapshotRecord, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = open_store(&root, encrypt)?;
        store
            .restore_snapshot(&snapshot_id)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn tvcs_undo(root: String, encrypt: Option<bool>) -> Result<SnapshotRecord, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = open_store(&root, encrypt)?;
        store.undo().map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn tvcs_gc(
    root: String,
    keep_days: Option<u64>,
    max_snapshots: Option<usize>,
    encrypt: Option<bool>,
) -> Result<GcReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = open_store(&root, encrypt)?;
        store
            .gc(keep_days.unwrap_or(7), max_snapshots.unwrap_or(200))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn tvcs_stats(root: String, encrypt: Option<bool>) -> Result<StoreStats, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = open_store(&root, encrypt)?;
        store.stats().map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn tvcs_verify(root: String, encrypt: Option<bool>) -> Result<VerifyReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = open_store(&root, encrypt)?;
        store.verify().map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_index_sync(root: String) -> Result<IndexSyncReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let index = VaultIndex::open(&root).map_err(|e| e.to_string())?;
        index.sync_all().map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_index_update_file(
    root: String,
    rel_path: String,
) -> Result<Option<IndexedFileMeta>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let index = VaultIndex::open(&root).map_err(|e| e.to_string())?;
        index.update_file(&rel_path).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_index_remove_file(root: String, rel_path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let index = VaultIndex::open(&root).map_err(|e| e.to_string())?;
        index.remove_file(&rel_path).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_index_manifest(root: String) -> Result<Vec<IndexedFileMeta>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let index = VaultIndex::open(&root).map_err(|e| e.to_string())?;
        index.manifest().map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_index_search(
    root: String,
    query: String,
    limit: Option<usize>,
) -> Result<Vec<IndexSearchHit>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let index = VaultIndex::open(&root).map_err(|e| e.to_string())?;
        index
            .search(&query, limit.unwrap_or(40))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_index_links(root: String, rel_path: String) -> Result<FileLinksResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let index = VaultIndex::open(&root).map_err(|e| e.to_string())?;
        index.links_for(&rel_path).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_index_graph(root: String) -> Result<VaultGraphSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let index = VaultIndex::open(&root).map_err(|e| e.to_string())?;
        index.graph().map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_index_tags(root: String) -> Result<Vec<TagCount>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let index = VaultIndex::open(&root).map_err(|e| e.to_string())?;
        index.tags().map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_index_stats(root: String) -> Result<IndexStats, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let index = VaultIndex::open(&root).map_err(|e| e.to_string())?;
        index.stats().map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
