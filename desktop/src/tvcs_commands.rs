use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use tauri::ipc::Response;
use tauri::{AppHandle, Emitter, Manager, State};
use tvcs::fs_ops::resolve_safe_path;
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppVaultEntry {
    pub id: String,
    pub name: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NativeDirEntry {
    pub name: String,
    pub kind: String, // "file" | "directory"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NativeStatResult {
    pub kind: String, // "file" | "directory"
    pub size: u64,
    pub mtime_ms: u64,
}

fn app_vaults_root(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let dir = base.join("vaults");
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create app vaults directory: {e}"))?;
    Ok(dir)
}

fn slugify_vault_name(raw: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in raw.trim().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
        if out.len() >= 48 {
            break;
        }
    }
    let trimmed = out.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "my-vault".to_string()
    } else {
        trimmed
    }
}

fn resolve_dir_or_root(root: &str, rel_path: &str) -> Result<PathBuf, String> {
    let root_path = Path::new(root);
    let trimmed = rel_path.trim().replace('\\', "/");
    if trimmed.is_empty() || trimmed == "." || trimmed == "/" {
        return root_path
            .canonicalize()
            .map_err(|e| format!("Vault root unavailable: {e}"));
    }
    let (_, abs) = resolve_safe_path(root_path, &trimmed).map_err(|e| e.to_string())?;
    Ok(abs)
}

#[tauri::command]
pub async fn vault_list_app_vaults(app: AppHandle) -> Result<Vec<AppVaultEntry>, String> {
    let dir = app_vaults_root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut entries = Vec::new();
        let Ok(read_dir) = fs::read_dir(&dir) else {
            return entries;
        };
        for item in read_dir.flatten() {
            let Ok(ft) = item.file_type() else {
                continue;
            };
            if !ft.is_dir() {
                continue;
            }
            let slug = item.file_name().to_string_lossy().to_string();
            if slug.is_empty() || slug.starts_with('.') {
                continue;
            }
            let path = item.path();
            entries.push(AppVaultEntry {
                id: format!("app-vault-{slug}"),
                name: slug.replace('-', " "),
                path: path.to_string_lossy().to_string(),
            });
        }
        entries.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        entries
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn vault_create_app_vault(
    app: AppHandle,
    name: Option<String>,
    unique: Option<bool>,
) -> Result<AppVaultEntry, String> {
    let base_name = name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("My Vault")
        .chars()
        .take(64)
        .collect::<String>();
    let base_slug = slugify_vault_name(&base_name);
    let make_unique = unique.unwrap_or(false);
    let dir = app_vaults_root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut slug = base_slug.clone();
        let mut display_name = base_name.clone();
        if make_unique && dir.join(&slug).exists() {
            let mut n: u32 = 2;
            while dir.join(format!("{base_slug}-{n}")).exists() && n < 10_000 {
                n += 1;
            }
            slug = format!("{base_slug}-{n}");
            display_name = format!("{base_name} {n}");
        }
        let vault_path = dir.join(&slug);
        fs::create_dir_all(&vault_path)
            .map_err(|e| format!("Failed to create vault folder: {e}"))?;
        let canonical = vault_path.canonicalize().unwrap_or(vault_path);
        Ok(AppVaultEntry {
            id: format!("app-vault-{slug}"),
            name: display_name,
            path: canonical.to_string_lossy().to_string(),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_list_dir_native(
    root: String,
    rel_path: String,
) -> Result<Vec<NativeDirEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = resolve_dir_or_root(&root, &rel_path)?;
        if !dir.is_dir() {
            return Err("Directory not found".to_string());
        }
        let mut out = Vec::new();
        let read_dir = fs::read_dir(&dir).map_err(|e| format!("Failed to read directory: {e}"))?;
        for entry in read_dir.flatten() {
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if ft.is_symlink() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            if name.is_empty() {
                continue;
            }
            let kind = if ft.is_dir() {
                "directory"
            } else if ft.is_file() {
                "file"
            } else {
                continue;
            };
            out.push(NativeDirEntry {
                name,
                kind: kind.to_string(),
            });
        }
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_mkdir_native(root: String, rel_path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = resolve_dir_or_root(&root, &rel_path)?;
        fs::create_dir_all(&dir).map_err(|e| format!("Failed to create directory: {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_stat_native(
    root: String,
    rel_path: String,
) -> Result<Option<NativeStatResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let abs = resolve_dir_or_root(&root, &rel_path)?;
        let Ok(meta) = fs::metadata(&abs) else {
            return Ok(None);
        };
        let kind = if meta.is_dir() {
            "directory"
        } else if meta.is_file() {
            "file"
        } else {
            return Ok(None);
        };
        let mtime_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        Ok(Some(NativeStatResult {
            kind: kind.to_string(),
            size: meta.len(),
            mtime_ms,
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_read_bytes_native(root: String, rel_path: String) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (_, abs) = resolve_safe_path(Path::new(&root), &rel_path).map_err(|e| e.to_string())?;
        fs::read(&abs).map_err(|e| format!("Failed to read file: {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn vault_write_bytes_native(
    root: String,
    rel_path: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (_, abs) = resolve_safe_path(Path::new(&root), &rel_path).map_err(|e| e.to_string())?;
        if let Some(parent) = abs.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("Failed to create parent dir: {e}"))?;
        }
        let file_name = abs
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "file".to_string());
        let tmp = abs.with_file_name(format!(".{file_name}.tvcs-tmp"));
        let res = (|| -> std::io::Result<()> {
            let mut f = OpenOptions::new()
                .write(true)
                .create(true)
                .truncate(true)
                .open(&tmp)?;
            f.write_all(&bytes)?;
            f.sync_all()?;
            Ok(())
        })();
        if let Err(e) = res {
            let _ = fs::remove_file(&tmp);
            return Err(format!("Failed to write file: {e}"));
        }
        if cfg!(windows) && abs.exists() {
            let _ = fs::remove_file(&abs);
        }
        fs::rename(&tmp, &abs).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            format!("Failed to commit file: {e}")
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Debug, Clone, Serialize)]
pub struct LatestReleaseInfo {
    pub tag: String,
    pub version: String,
    pub notes: Option<String>,
    pub published_at: Option<String>,
    pub html_url: String,
    pub apk_url: Option<String>,
    pub apk_name: Option<String>,
}

/// Fetches the latest published GitHub Release with a hard 10-second timeout.
/// Used on Android/mobile where `tauri-plugin-updater` cannot self-install APKs.
#[tauri::command]
pub async fn check_latest_mobile_release() -> Result<LatestReleaseInfo, String> {
    // Guard Android: reqwest 0.13 enables `rustls-platform-verifier`, which panics/aborts on
    // Android unless initialized via JNI. Mobile clients fetch GitHub Releases via WebView fetch().
    #[cfg(target_os = "android")]
    {
        return Err("Use WebView update check on Android.".to_string());
    }
    #[cfg(not(target_os = "android"))]
    {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(10))
            .user_agent("Threadboard-App")
            .build()
            .map_err(|e| format!("Failed to initialize HTTP client: {e}"))?;

        let resp = client
            .get("https://api.github.com/repos/Karelaking/threadboards/releases/latest")
            .header("Accept", "application/vnd.github+json")
            .send()
            .await
            .map_err(|e| {
                if e.is_timeout() {
                    "Update check timed out. Check your internet connection and try again."
                        .to_string()
                } else {
                    format!("Couldn't reach GitHub Releases: {e}")
                }
            })?;

        if !resp.status().is_success() {
            return Err(format!(
                "GitHub Releases returned HTTP {}. Please try again shortly.",
                resp.status().as_u16()
            ));
        }

        let json: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("Invalid release response: {e}"))?;

        let tag = json
            .get("tag_name")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if tag.is_empty() {
            return Err("No published release tag found.".to_string());
        }
        let version = tag.trim_start_matches(['v', 'V']).to_string();
        let notes = json
            .get("body")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .filter(|s| !s.trim().is_empty());
        let published_at = json
            .get("published_at")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        let html_url = json
            .get("html_url")
            .and_then(|v| v.as_str())
            .unwrap_or("https://github.com/Karelaking/threadboards/releases/latest")
            .to_string();

        let mut apk_url: Option<String> = None;
        let mut apk_name: Option<String> = None;
        if let Some(assets) = json.get("assets").and_then(|v| v.as_array()) {
            for asset in assets {
                let name = asset.get("name").and_then(|v| v.as_str()).unwrap_or("");
                let url = asset
                    .get("browser_download_url")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                if name.to_ascii_lowercase().ends_with(".apk") && url.starts_with("https://") {
                    apk_url = Some(url.to_string());
                    apk_name = Some(name.to_string());
                    break;
                }
            }
        }

        Ok(LatestReleaseInfo {
            tag,
            version,
            notes,
            published_at,
            html_url,
            apk_url,
            apk_name,
        })
    }
}
