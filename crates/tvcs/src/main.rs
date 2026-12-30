use std::env;
use std::path::PathBuf;
use std::process::ExitCode;

use tvcs::{DiffLineKind, FileChange, SnapshotTrigger, TvcsOptions, TvcsStore, VaultIndex};

fn print_help() {
    println!(
        "\
tvcs — Automatic Git-inspired version manager (no init, status, add, or commit required)

USAGE:
  tvcs save [file] [--label TEXT] [--no-encrypt] [--root DIR]
  tvcs watch [--interval-ms N] [--no-encrypt] [--root DIR]
  tvcs history [file] [--limit N] [--root DIR]
  tvcs diff <old-hash> <new-hash> [--root DIR]
  tvcs restore <snapshot-or-blob> [file] [--root DIR]
  tvcs undo [--root DIR]
  tvcs gc [--keep-days N] [--max-snapshots N] [--root DIR]
  tvcs stats [--root DIR]
  tvcs verify [--root DIR]
  tvcs index [--root DIR]
  tvcs search <query> [--limit N] [--root DIR]
  tvcs links <file> [--root DIR]
  tvcs tags [--root DIR]"
    );
}

fn take_flag(args: &mut Vec<String>, name: &str) -> Option<String> {
    let idx = args.iter().position(|a| a == name)?;
    if idx + 1 >= args.len() {
        return None;
    }
    args.remove(idx);
    Some(args.remove(idx))
}

fn has_flag(args: &mut Vec<String>, name: &str) -> bool {
    if let Some(idx) = args.iter().position(|a| a == name) {
        args.remove(idx);
        true
    } else {
        false
    }
}

fn run() -> Result<(), String> {
    let mut args: Vec<String> = env::args().skip(1).collect();
    if args.is_empty() || has_flag(&mut args, "--help") || has_flag(&mut args, "-h") {
        print_help();
        return Ok(());
    }

    let root = take_flag(&mut args, "--root")
        .map(PathBuf::from)
        .unwrap_or_else(|| env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
    let encrypt = !has_flag(&mut args, "--no-encrypt");
    let command = args.remove(0);

    let store = TvcsStore::open(&root, TvcsOptions { encrypt, ..Default::default() })
        .map_err(|e| e.to_string())?;

    match command.as_str() {
        "save" => {
            let label = take_flag(&mut args, "--label");
            let trigger = if label.is_some() {
                SnapshotTrigger::Manual
            } else {
                SnapshotTrigger::Auto
            };
            let result = if let Some(rel) = args.first() {
                store.capture_file(rel, trigger, label)
            } else {
                store.capture(trigger, label)
            }
            .map_err(|e| e.to_string())?;

            match result {
                Some(snap) => println!(
                    "Saved snapshot {} ({} files, {} changes)",
                    &snap.id[..12],
                    snap.file_count,
                    snap.changes.len()
                ),
                None => println!("No changes detected since the latest snapshot."),
            }
        }
        "watch" => {
            let interval_ms = take_flag(&mut args, "--interval-ms")
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(5_000)
                .max(500);
            println!(
                "Watching {} every {interval_ms}ms for changes (Ctrl+C to stop)...",
                store.root().display()
            );
            loop {
                match store.capture(SnapshotTrigger::Auto, None) {
                    Ok(Some(snap)) => println!(
                        "Auto-saved snapshot {} ({} files, {} changes)",
                        &snap.id[..12],
                        snap.file_count,
                        snap.changes.len()
                    ),
                    Ok(None) => {}
                    Err(err) => eprintln!("watch error: {err}"),
                }
                std::thread::sleep(std::time::Duration::from_millis(interval_ms));
            }
        }
        "history" => {
            let limit = take_flag(&mut args, "--limit")
                .and_then(|s| s.parse::<usize>().ok())
                .unwrap_or(20);
            if let Some(rel) = args.first() {
                let entries = store.file_history(rel, limit).map_err(|e| e.to_string())?;
                for entry in entries {
                    let rename_note = entry
                        .renamed_from
                        .map(|f| format!(" (renamed from {f})"))
                        .unwrap_or_default();
                    let label = entry
                        .label
                        .map(|l| format!(" [{l}]"))
                        .unwrap_or_default();
                    println!(
                        "{}  blob:{}  {} B{}{}",
                        &entry.snapshot_id[..10],
                        &entry.blob_hash[..10],
                        entry.size,
                        rename_note,
                        label
                    );
                }
            } else {
                let snapshots = store.history(limit).map_err(|e| e.to_string())?;
                for snap in snapshots {
                    let label = snap.label.map(|l| format!(" [{l}]")).unwrap_or_default();
                    println!(
                        "{}  {} files  {} changes{}",
                        &snap.id[..10],
                        snap.file_count,
                        snap.changes.len(),
                        label
                    );
                    for change in snap.changes {
                        match change {
                            FileChange::Added { path, .. } => println!("  + {path}"),
                            FileChange::Modified { path, .. } => println!("  ~ {path}"),
                            FileChange::Deleted { path, .. } => println!("  - {path}"),
                            FileChange::Renamed { from, to, .. } => {
                                println!("  > {from} -> {to}")
                            }
                        }
                    }
                }
            }
        }
        "diff" => {
            if args.len() < 2 {
                return Err("Usage: tvcs diff <old-hash> <new-hash>".into());
            }
            let diff = store
                .diff_blobs(&args[0], &args[1])
                .map_err(|e| e.to_string())?;
            println!("+{} -{}", diff.additions, diff.deletions);
            for hunk in diff.hunks {
                println!("{}", hunk.header);
                for line in hunk.lines {
                    let prefix = match line.kind {
                        DiffLineKind::Add => "+",
                        DiffLineKind::Remove => "-",
                        DiffLineKind::Equal => " ",
                    };
                    println!("{prefix}{}", line.text);
                }
            }
        }
        "restore" => {
            if args.is_empty() {
                return Err("Usage: tvcs restore <snapshot-or-blob> [file]".into());
            }
            if args.len() >= 2 {
                store
                    .restore_file(&args[1], &args[0])
                    .map_err(|e| e.to_string())?;
                println!("Restored {} from {}", args[1], args[0]);
            } else {
                let snap = store.restore_snapshot(&args[0]).map_err(|e| e.to_string())?;
                println!("Restored workspace (snapshot {})", &snap.id[..12]);
            }
        }
        "undo" => {
            let snap = store.undo().map_err(|e| e.to_string())?;
            println!("Undid latest change (snapshot {})", &snap.id[..12]);
        }
        "gc" => {
            let keep_days = take_flag(&mut args, "--keep-days")
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(7);
            let max_snapshots = take_flag(&mut args, "--max-snapshots")
                .and_then(|s| s.parse::<usize>().ok())
                .unwrap_or(200);
            let report = store.gc(keep_days, max_snapshots).map_err(|e| e.to_string())?;
            println!(
                "Kept {} snapshots, pruned {}, deleted {} objects, reclaimed {} bytes",
                report.kept_snapshots,
                report.pruned_snapshots,
                report.deleted_objects,
                report.reclaimed_bytes
            );
        }
        "stats" => {
            let st = store.stats().map_err(|e| e.to_string())?;
            println!(
                "snapshots={} objects={} stored={}B latest_files={} latest_raw={}B encrypted={}",
                st.snapshots,
                st.objects,
                st.stored_bytes,
                st.latest_files,
                st.latest_raw_bytes,
                st.encrypted
            );
        }
        "verify" => {
            let report = store.verify().map_err(|e| e.to_string())?;
            println!(
                "healthy={} snapshots={} checked_objects={} missing={} corrupt={}",
                report.healthy,
                report.total_snapshots,
                report.checked_objects,
                report.missing_objects.len(),
                report.corrupt_objects.len()
            );
            if !report.healthy {
                return Err("Store integrity issues detected; user files were not modified.".into());
            }
        }
        "index" => {
            let index = VaultIndex::open(&root).map_err(|e| e.to_string())?;
            let report = index.sync_all().map_err(|e| e.to_string())?;
            let stats = index.stats().map_err(|e| e.to_string())?;
            println!(
                "Indexed {} files ({} updated, {} unchanged, {} removed) | terms={} links={} tags={} size={}B",
                report.total_files,
                report.indexed,
                report.skipped_unchanged,
                report.removed,
                stats.terms,
                stats.links,
                stats.tags,
                stats.total_index_bytes
            );
        }
        "search" => {
            if args.is_empty() {
                return Err("Usage: tvcs search <query> [--limit N]".into());
            }
            let limit = take_flag(&mut args, "--limit")
                .and_then(|s| s.parse::<usize>().ok())
                .unwrap_or(20);
            let query = args.join(" ");
            let index = VaultIndex::open(&root).map_err(|e| e.to_string())?;
            let _ = index.sync_all().map_err(|e| e.to_string())?;
            let hits = index.search(&query, limit).map_err(|e| e.to_string())?;
            for hit in hits {
                println!("[{}] {} ({})", hit.score, hit.title, hit.path);
                if let Some(excerpt) = hit.excerpt {
                    println!("  {excerpt}");
                }
            }
        }
        "links" => {
            let Some(rel) = args.first() else {
                return Err("Usage: tvcs links <file>".into());
            };
            let index = VaultIndex::open(&root).map_err(|e| e.to_string())?;
            let _ = index.sync_all().map_err(|e| e.to_string())?;
            let result = index.links_for(rel).map_err(|e| e.to_string())?;
            println!("Outgoing ({}):", result.outgoing.len());
            for item in result.outgoing {
                println!("  -> {item}");
            }
            println!("Backlinks ({}):", result.backlinks.len());
            for item in result.backlinks {
                println!("  <- {item}");
            }
        }
        "tags" => {
            let index = VaultIndex::open(&root).map_err(|e| e.to_string())?;
            let _ = index.sync_all().map_err(|e| e.to_string())?;
            for entry in index.tags().map_err(|e| e.to_string())? {
                println!("#{} ({})", entry.tag, entry.count);
            }
        }
        other => {
            return Err(format!("Unknown command '{other}'. Run 'tvcs --help'."));
        }
    }

    Ok(())
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(msg) => {
            eprintln!("error: {msg}");
            ExitCode::FAILURE
        }
    }
}
