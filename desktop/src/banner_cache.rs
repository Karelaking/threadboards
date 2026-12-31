use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager};
use tvcs::crypto::blake3_hex;

const CACHE_SUBDIR: &str = "banner-cache";
const MAX_SINGLE_BYTES: usize = 25 * 1024 * 1024;
const MAX_CACHE_BYTES: u64 = 250 * 1024 * 1024;
const ALLOWED_EXTS: &[&str] = &["jpg", "jpeg", "png", "webp", "gif", "avif", "svg"];

fn cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    Ok(base.join(CACHE_SUBDIR))
}

fn sanitize_ext(ext: &str) -> &'static str {
    let clean = ext.trim().trim_start_matches('.').to_ascii_lowercase();
    for allowed in ALLOWED_EXTS {
        if clean == *allowed {
            return allowed;
        }
    }
    "bin"
}

fn entry_path(app: &AppHandle, key: &str, ext: &str) -> Result<PathBuf, String> {
    let hash = blake3_hex(key.as_bytes());
    let safe_ext = sanitize_ext(ext);
    Ok(cache_dir(app)?.join(format!("{hash}.{safe_ext}")))
}

fn prune_cache_if_needed(dir: &Path) {
    let Ok(read_dir) = fs::read_dir(dir) else {
        return;
    };
    let mut entries: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
    let mut total: u64 = 0;

    for entry in read_dir.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        if path.extension().and_then(|s| s.to_str()) == Some("tmp") {
            let _ = fs::remove_file(&path);
            continue;
        }
        let Ok(meta) = fs::metadata(&path) else {
            continue;
        };
        let size = meta.len();
        if size == 0 {
            let _ = fs::remove_file(&path);
            continue;
        }
        total = total.saturating_add(size);
        let modified = meta.modified().unwrap_or(UNIX_EPOCH);
        entries.push((path, size, modified));
    }

    if total <= MAX_CACHE_BYTES {
        return;
    }

    // Evict oldest files first until cache drops under 85% of the cap.
    entries.sort_by_key(|(_, _, mtime)| *mtime);
    let target = (MAX_CACHE_BYTES * 85) / 100;
    for (path, size, _) in entries {
        if total <= target {
            break;
        }
        if fs::remove_file(&path).is_ok() {
            total = total.saturating_sub(size);
        }
    }
}

#[tauri::command]
pub async fn banner_cache_get(
    app: AppHandle,
    key: String,
    ext: String,
) -> Result<Option<String>, String> {
    if key.trim().is_empty() {
        return Ok(None);
    }
    let path = entry_path(&app, &key, &ext)?;
    tauri::async_runtime::spawn_blocking(move || match fs::metadata(&path) {
        Ok(meta) if meta.is_file() && meta.len() > 0 => {
            Ok(Some(path.to_string_lossy().to_string()))
        }
        _ => Ok(None),
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn banner_cache_put(
    app: AppHandle,
    key: String,
    ext: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    if key.trim().is_empty() {
        return Err("Empty cache key".into());
    }
    if bytes.is_empty() || bytes.len() > MAX_SINGLE_BYTES {
        return Err("Banner byte length out of allowed bounds".into());
    }
    let dir = cache_dir(&app)?;
    let path = entry_path(&app, &key, &ext)?;

    tauri::async_runtime::spawn_blocking(move || {
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let tmp = path.with_extension(format!("{}.tmp", sanitize_ext(&ext)));
        {
            let mut file = fs::File::create(&tmp).map_err(|e| e.to_string())?;
            file.write_all(&bytes).map_err(|e| e.to_string())?;
            file.sync_all().map_err(|e| e.to_string())?;
        }
        // Replace atomically so crashes never leave half-written corrupt images.
        let _ = fs::remove_file(&path);
        fs::rename(&tmp, &path).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            e.to_string()
        })?;
        prune_cache_if_needed(&dir);
        Ok(path.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn banner_cache_delete(app: AppHandle, key: String, ext: String) -> Result<(), String> {
    if key.trim().is_empty() {
        return Ok(());
    }
    let path = entry_path(&app, &key, &ext)?;
    tauri::async_runtime::spawn_blocking(move || {
        if path.exists() {
            let _ = fs::remove_file(&path);
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}
