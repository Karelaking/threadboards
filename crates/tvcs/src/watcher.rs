//! Debounced cross-platform OS file watcher for Threadboard vaults.
//!
//! Automatically updates `.threadboard/index/` and captures throttled `tvcs`
//! snapshots when files change externally, notifying the desktop UI via callback.
//! On Android/iOS compiles cleanly as a lightweight no-op handle.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::error::TvcsResult;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultChangeBatch {
    pub root: String,
    pub updated: Vec<String>,
    pub removed: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct VaultWatcherOptions {
    pub debounce_ms: u64,
    pub capture_interval_ms: u64,
    pub encrypt_history: bool,
}

impl Default for VaultWatcherOptions {
    fn default() -> Self {
        Self {
            debounce_ms: 350,
            // No time-based throttle: TvcsStore::capture_file already deduplicates
            // identical content, so every distinct external edit is preserved.
            capture_interval_ms: 0,
            encrypt_history: true,
        }
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod platform {
    use std::collections::{HashMap, HashSet};
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{mpsc, Arc};
    use std::thread::{self, JoinHandle};
    use std::time::{Duration, Instant};

    use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};

    use super::{VaultChangeBatch, VaultWatcherOptions};
    use crate::error::{TvcsError, TvcsResult};
    use crate::index::VaultIndex;
    use crate::model::SnapshotTrigger;
    use crate::store::{TvcsOptions, TvcsStore};

    const SKIP_SEGMENTS: &[&str] = &[".threadboard", ".modus", ".git", "node_modules", "target"];

    fn should_ignore_rel(rel: &str) -> bool {
        if rel.is_empty() {
            return true;
        }
        if rel.ends_with(".tvcs-tmp")
            || rel.ends_with(".key.tmp")
            || rel.ends_with(".tmp")
            || rel.ends_with(".swp")
            || rel.ends_with(".swo")
        {
            return true;
        }
        for seg in rel.split('/') {
            if SKIP_SEGMENTS.contains(&seg) {
                return true;
            }
        }
        false
    }

    fn to_rel_markdown_path(root: &Path, abs: &Path) -> Option<String> {
        let rel = abs.strip_prefix(root).ok()?;
        let normalized = rel.to_string_lossy().replace('\\', "/");
        if should_ignore_rel(&normalized) {
            return None;
        }
        let lower = normalized.to_lowercase();
        if !lower.ends_with(".md") {
            return None;
        }
        Some(normalized)
    }

    pub struct VaultWatcher {
        root: PathBuf,
        stop: Arc<AtomicBool>,
        _watcher: RecommendedWatcher,
        worker: Option<JoinHandle<()>>,
    }

    impl VaultWatcher {
        pub fn start<F>(
            root: impl AsRef<Path>,
            options: VaultWatcherOptions,
            on_batch: F,
        ) -> TvcsResult<Self>
        where
            F: Fn(VaultChangeBatch) + Send + 'static,
        {
            let root_canon = root
                .as_ref()
                .canonicalize()
                .map_err(|e| TvcsError::NotFound(format!("Vault root unavailable: {e}")))?;
            let (tx, rx) = mpsc::channel::<notify::Result<Event>>();
            let mut watcher =
                notify::recommended_watcher(move |res| {
                    let _ = tx.send(res);
                })
                .map_err(|e| TvcsError::Io(std::io::Error::other(e.to_string())))?;

            watcher
                .watch(&root_canon, RecursiveMode::Recursive)
                .map_err(|e| TvcsError::Io(std::io::Error::other(e.to_string())))?;

            let stop = Arc::new(AtomicBool::new(false));
            let stop_worker = Arc::clone(&stop);
            let worker_root = root_canon.clone();
            let debounce = Duration::from_millis(options.debounce_ms.max(100));
            let capture_gap = Duration::from_millis(options.capture_interval_ms);
            let encrypt = options.encrypt_history;

            let worker = thread::spawn(move || {
                let mut pending: HashSet<String> = HashSet::new();
                let mut last_event: Option<Instant> = None;
                let mut last_capture: HashMap<String, Instant> = HashMap::new();

                while !stop_worker.load(Ordering::Relaxed) {
                    match rx.recv_timeout(Duration::from_millis(120)) {
                        Ok(Ok(event)) => {
                            for path in event.paths {
                                if let Some(rel) = to_rel_markdown_path(&worker_root, &path) {
                                    pending.insert(rel);
                                    last_event = Some(Instant::now());
                                }
                            }
                        }
                        Ok(Err(_)) => continue,
                        Err(mpsc::RecvTimeoutError::Timeout) => {}
                        Err(mpsc::RecvTimeoutError::Disconnected) => break,
                    }

                    let ready = last_event
                        .map(|t| t.elapsed() >= debounce)
                        .unwrap_or(false);
                    if !ready || pending.is_empty() {
                        continue;
                    }

                    let batch_paths: Vec<String> = pending.drain().collect();
                    last_event = None;

                    let mut updated = Vec::new();
                    let mut removed = Vec::new();
                    for rel in batch_paths {
                        if worker_root.join(&rel).is_file() {
                            updated.push(rel);
                        } else {
                            removed.push(rel);
                        }
                    }

                    if let Ok(index) = VaultIndex::open(&worker_root) {
                        let _ = index.batch_update(&updated, &removed);
                    }

                    let now = Instant::now();
                    if let Ok(store) = TvcsStore::open(
                        &worker_root,
                        TvcsOptions {
                            encrypt,
                            ..Default::default()
                        },
                    ) {
                        for rel in &updated {
                            let should_snap = last_capture
                                .get(rel)
                                .map(|prev| now.duration_since(*prev) >= capture_gap)
                                .unwrap_or(true);
                            if should_snap {
                                if store
                                    .capture_file(rel, SnapshotTrigger::Auto, None)
                                    .is_ok()
                                {
                                    last_capture.insert(rel.clone(), now);
                                }
                            }
                        }
                    }

                    if !updated.is_empty() || !removed.is_empty() {
                        on_batch(VaultChangeBatch {
                            root: worker_root.to_string_lossy().to_string(),
                            updated,
                            removed,
                        });
                    }
                }
            });

            Ok(Self {
                root: root_canon,
                stop,
                _watcher: watcher,
                worker: Some(worker),
            })
        }

        pub fn root(&self) -> &Path {
            &self.root
        }
    }

    impl Drop for VaultWatcher {
        fn drop(&mut self) {
            self.stop.store(true, Ordering::Relaxed);
            if let Some(handle) = self.worker.take() {
                let _ = handle.join();
            }
        }
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
mod platform {
    use std::path::{Path, PathBuf};

    use super::{VaultChangeBatch, VaultWatcherOptions};
    use crate::error::TvcsResult;

    pub struct VaultWatcher {
        root: PathBuf,
    }

    impl VaultWatcher {
        pub fn start<F>(
            root: impl AsRef<Path>,
            _options: VaultWatcherOptions,
            _on_batch: F,
        ) -> TvcsResult<Self>
        where
            F: Fn(VaultChangeBatch) + Send + 'static,
        {
            Ok(Self {
                root: root.as_ref().to_path_buf(),
            })
        }

        pub fn root(&self) -> &Path {
            &self.root
        }
    }
}

pub use platform::VaultWatcher;

/// Helper to keep unused-import warnings clear on mobile builds.
#[allow(dead_code)]
fn _assert_types(_: PathBuf, _: TvcsResult<()>) {}
