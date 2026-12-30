use tvcs::{
    FileVersionEntry, GcReport, SnapshotRecord, SnapshotTrigger, StoreStats, TextDiffResult,
    TvcsOptions, TvcsStore,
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
