use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use tauri::ipc::Response;
use tauri::{AppHandle, Emitter, State};
use tvcs::{
    analyze_markdown, compute_barnes_hut_layout, compute_text_diff, db_eval_formula_batch,
    db_parse_csv, db_query_view, extract_canvas_summary, store_vault_asset_dedup,
    vault_create_file, vault_delete_entry, vault_list_folders, vault_read_file,
    vault_read_files_batch, vault_rename_move, vault_write_file, AssetStoreResult, CanvasSummary,
    DbCsvParseResult, DbFormulaBatchRequest, DbFormulaBatchResponse, DbQueryRequest,
    DbQueryResponse, FileLinksResult, FileVersionEntry, GcReport, GraphLayoutRequest,
    GraphLayoutResponse, IndexSearchHit, IndexStats, IndexSyncReport, IndexedFileMeta,
    MarkdownAnalysis, SnapshotRecord, SnapshotTrigger, StoreStats, TagCount, TextDiffResult,
    TvcsOptions, TvcsStore, VaultFileReadResult, VaultGraphSnapshot, VaultIndex, VaultWatcher,
    VaultWatcherOptions, VaultWriteOptions, VaultWriteResult, VerifyReport,
};

#[derive(Default)]
pub struct WatcherState(pub Mutex<Option<VaultWatcher>>);

#[derive(Default)]
pub struct IndexCacheState(pub Mutex<HashMap<String, Arc<VaultIndex>>>);

fn get_cached_index(cache: &IndexCacheState, root: &str) -> Result<Arc<VaultIndex>, String> {
    if let Ok(guard) = cache.0.lock() {
        if let Some(existing) = guard.get(root) {
            return Ok(Arc::clone(existing));
        }
    }
    let opened = Arc::new(VaultIndex::open(root).map_err(|e| e.to_string())?);
    if let Ok(mut guard) = cache.0.lock() {
        guard.insert(root.to_string(), Arc::clone(&opened));
    }
    Ok(opened)
}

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
pub async fn vault_index_sync(
    state: State<'_, IndexCacheState>,
    root: String,
) -> Result<IndexSyncReport, String> {
    let index = get_cached_index(&state, &root)?;
    tauri::async_runtime::spawn_blocking(move || index.sync_all().map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_index_update_file(
    state: State<'_, IndexCacheState>,
    root: String,
    rel_path: String,
) -> Result<Option<IndexedFileMeta>, String> {
    let index = get_cached_index(&state, &root)?;
    tauri::async_runtime::spawn_blocking(move || {
        index.update_file(&rel_path).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_index_remove_file(
    state: State<'_, IndexCacheState>,
    root: String,
    rel_path: String,
) -> Result<(), String> {
    let index = get_cached_index(&state, &root)?;
    tauri::async_runtime::spawn_blocking(move || {
        index.remove_file(&rel_path).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_index_manifest(
    state: State<'_, IndexCacheState>,
    root: String,
) -> Result<Vec<IndexedFileMeta>, String> {
    let index = get_cached_index(&state, &root)?;
    tauri::async_runtime::spawn_blocking(move || index.manifest().map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_index_search(
    state: State<'_, IndexCacheState>,
    root: String,
    query: String,
    limit: Option<usize>,
) -> Result<Vec<IndexSearchHit>, String> {
    let index = get_cached_index(&state, &root)?;
    tauri::async_runtime::spawn_blocking(move || {
        index
            .search(&query, limit.unwrap_or(40))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_index_links(
    state: State<'_, IndexCacheState>,
    root: String,
    rel_path: String,
) -> Result<FileLinksResult, String> {
    let index = get_cached_index(&state, &root)?;
    tauri::async_runtime::spawn_blocking(move || {
        index.links_for(&rel_path).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_index_graph(
    state: State<'_, IndexCacheState>,
    root: String,
) -> Result<VaultGraphSnapshot, String> {
    let index = get_cached_index(&state, &root)?;
    tauri::async_runtime::spawn_blocking(move || index.graph().map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_index_graph_binary(
    state: State<'_, IndexCacheState>,
    root: String,
) -> Result<Response, String> {
    let index = get_cached_index(&state, &root)?;
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        let snapshot = index.graph().map_err(|e| e.to_string())?;
        serde_json::to_vec(&snapshot).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub async fn vault_index_tags(
    state: State<'_, IndexCacheState>,
    root: String,
) -> Result<Vec<TagCount>, String> {
    let index = get_cached_index(&state, &root)?;
    tauri::async_runtime::spawn_blocking(move || index.tags().map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_index_stats(
    state: State<'_, IndexCacheState>,
    root: String,
) -> Result<IndexStats, String> {
    let index = get_cached_index(&state, &root)?;
    tauri::async_runtime::spawn_blocking(move || index.stats().map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_read_file_native(
    root: String,
    rel_path: String,
) -> Result<VaultFileReadResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        vault_read_file(&root, &rel_path).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_read_files_batch_native(
    root: String,
    rel_paths: Vec<String>,
) -> Result<Vec<VaultFileReadResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        vault_read_files_batch(&root, &rel_paths).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_write_file_native(
    root: String,
    rel_path: String,
    content: String,
    options: Option<VaultWriteOptions>,
) -> Result<VaultWriteResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        vault_write_file(&root, &rel_path, &content, options.unwrap_or_default())
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_create_file_native(
    root: String,
    rel_path: String,
    content: String,
    encrypt_history: Option<bool>,
) -> Result<VaultWriteResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        vault_create_file(&root, &rel_path, &content, encrypt_history.unwrap_or(true))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_rename_move_native(
    root: String,
    from_rel: String,
    to_rel: String,
    encrypt_history: Option<bool>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        vault_rename_move(&root, &from_rel, &to_rel, encrypt_history.unwrap_or(true))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_delete_entry_native(
    root: String,
    rel_path: String,
    encrypt_history: Option<bool>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        vault_delete_entry(&root, &rel_path, encrypt_history.unwrap_or(true))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_list_folders_native(root: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        vault_list_folders(&root).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_watch_start(
    app: AppHandle,
    state: State<'_, WatcherState>,
    root: String,
    debounce_ms: Option<u64>,
    encrypt_history: Option<bool>,
) -> Result<(), String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    // Stop any previous watcher cleanly before starting a new one.
    let _ = guard.take();
    let opts = VaultWatcherOptions {
        debounce_ms: debounce_ms.unwrap_or(350),
        encrypt_history: encrypt_history.unwrap_or(true),
        ..Default::default()
    };
    let watcher = VaultWatcher::start(&root, opts, move |batch| {
        let _ = app.emit("vault:changed", batch);
    })
    .map_err(|e| e.to_string())?;
    *guard = Some(watcher);
    Ok(())
}

#[tauri::command]
pub async fn vault_watch_stop(state: State<'_, WatcherState>) -> Result<(), String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    let _ = guard.take();
    Ok(())
}

#[tauri::command]
pub async fn db_query_view_native(req: DbQueryRequest) -> Result<DbQueryResponse, String> {
    tauri::async_runtime::spawn_blocking(move || db_query_view(&req))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn db_eval_formula_batch_native(
    req: DbFormulaBatchRequest,
) -> Result<DbFormulaBatchResponse, String> {
    tauri::async_runtime::spawn_blocking(move || db_eval_formula_batch(&req))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn db_parse_csv_native(input: String) -> Result<DbCsvParseResult, String> {
    tauri::async_runtime::spawn_blocking(move || db_parse_csv(&input))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn graph_layout_barnes_hut(
    req: GraphLayoutRequest,
) -> Result<GraphLayoutResponse, String> {
    tauri::async_runtime::spawn_blocking(move || compute_barnes_hut_layout(&req))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn canvas_extract_summary(raw: String) -> Result<CanvasSummary, String> {
    tauri::async_runtime::spawn_blocking(move || extract_canvas_summary(&raw))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn markdown_analyze_native(raw: String) -> Result<MarkdownAnalysis, String> {
    tauri::async_runtime::spawn_blocking(move || analyze_markdown(&raw))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn asset_store_dedup_native(
    root: String,
    bytes: Vec<u8>,
    extension: String,
) -> Result<AssetStoreResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        store_vault_asset_dedup(&root, &bytes, &extension).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
