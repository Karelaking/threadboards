use std::collections::HashMap;
use std::env;
use std::fs;
use std::io::{self, Read};
use std::path::PathBuf;
use std::process::ExitCode;

use anyhow::{bail, Context, Result};
use threadboard_version_manager::{VersionManager, KEEP_DAYS};

const USAGE: &str = "\
Threadboard encrypted node version manager

USAGE:
  version-manager <COMMAND> [OPTIONS]

COMMANDS:
  record <VAULT> <PATH>      Capture an encrypted snapshot (stdin or --file)
  force-add <VAULT> <PATH>   Unconditional snapshot (Obsidian forceAdd on restore)
  list <VAULT> <PATH>        List versions of a node as JSON
  read <VAULT> <HASH>        Print the decrypted snapshot for a content hash
  delete <VAULT> <PATH> <HASH>
  rename <VAULT> <OLD> <NEW> Carry history across a rename/move
  prune <VAULT>              Delete versions older than --keep-days (default 7)
  resave <VAULT>             Retry pending throttled captures from disk
  migrate <VAULT>            Convert legacy plaintext history into encrypted blobs
  clear <VAULT>              Remove all version history
  verify <VAULT>             Decrypt and validate every object in the store
  seal <VAULT> <IN> <OUT>    Seal an arbitrary file using the vault key
  open <VAULT> <IN> <OUT>    Open an envelope using the vault key

OPTIONS:
  --vault-id <ID>       Vault identifier used for HKDF (default: THREADBOARD_VAULT_ID or threadboard-vault)
  --file <PATH>         Read snapshot content from a file instead of stdin
  --manual              Bypass auto throttle for record
  --force               Bypass auto throttle and allow duplicate labeled content
  --label <TEXT>        Attach a label to the snapshot
  --word-count <N>      Override the computed word count
  --at-ms <MS>          Override the capture timestamp (Unix milliseconds)
  --keep-days <DAYS>    Retention window for prune (default: 7)
  --now-ms <MS>         Override current time for prune
  --json                Machine-readable output for list/verify
  --help                Show this help
";

struct Args {
    positional: Vec<String>,
    options: HashMap<String, Option<String>>,
}

fn parse_args() -> Result<Args> {
    let mut positional = Vec::new();
    let mut options: HashMap<String, Option<String>> = HashMap::new();
    let mut iter = env::args().skip(1);
    while let Some(arg) = iter.next() {
        if arg == "--help" || arg == "-h" {
            print!("{USAGE}");
            std::process::exit(0);
        }
        if let Some(key) = arg.strip_prefix("--") {
            let value = if matches!(key, "manual" | "force" | "json") {
                None
            } else {
                Some(
                    iter.next()
                        .with_context(|| format!("Missing value for --{key}"))?,
                )
            };
            options.insert(key.to_string(), value);
        } else {
            positional.push(arg);
        }
    }
    Ok(Args {
        positional,
        options,
    })
}

impl Args {
    fn has(&self, key: &str) -> bool {
        self.options.contains_key(key)
    }

    fn get(&self, key: &str) -> Option<&str> {
        self.options.get(key).and_then(|v| v.as_deref())
    }

    fn require(&self, index: usize, name: &str) -> Result<&str> {
        self.positional
            .get(index)
            .map(|s| s.as_str())
            .with_context(|| format!("Missing <{name}> argument"))
    }
}

fn manager(args: &Args, vault_index: usize) -> Result<VersionManager> {
    let root = PathBuf::from(args.require(vault_index, "VAULT")?);
    let vault_id = args
        .get("vault-id")
        .map(|s| s.to_string())
        .or_else(|| env::var("THREADBOARD_VAULT_ID").ok())
        .unwrap_or_else(|| "threadboard-vault".to_string());
    VersionManager::open(root, vault_id)
}

fn read_snapshot_input(args: &Args) -> Result<String> {
    if let Some(path) = args.get("file") {
        fs::read_to_string(path).with_context(|| format!("Reading {}", path))
    } else {
        let mut buf = String::new();
        io::stdin().read_to_string(&mut buf)?;
        Ok(buf)
    }
}

fn run() -> Result<()> {
    let args = parse_args()?;
    let cmd = args
        .positional
        .first()
        .map(|s| s.as_str())
        .unwrap_or("--help");

    match cmd {
        "record" | "force-add" => {
            let force_add = cmd == "force-add";
            let mgr = manager(&args, 1)?;
            let path = args.require(2, "PATH")?;
            let content = read_snapshot_input(&args)?;
            let label = args.get("label").map(|s| s.to_string());
            let word_count = match args.get("word-count") {
                Some(v) => Some(v.parse::<u64>().context("Invalid --word-count")?),
                None => None,
            };
            let now_ms = match args.get("at-ms") {
                Some(v) => Some(v.parse::<i64>().context("Invalid --at-ms")?),
                None => None,
            };
            let result = if force_add {
                mgr.force_add(path, &content, label.as_deref())?
            } else {
                mgr.record(
                    path,
                    &content,
                    threadboard_version_manager::RecordOptions {
                        manual: args.has("manual"),
                        force: args.has("force"),
                        label,
                        word_count,
                        bypass_throttle: false,
                        now_ms,
                    },
                )?
            };
            match result {
                Some(entry) => println!("{}", serde_json::to_string_pretty(&entry)?),
                None => println!("throttled"),
            }
        }
        "list" => {
            let mgr = manager(&args, 1)?;
            let path = args.require(2, "PATH")?;
            let list = mgr.list(path)?;
            println!("{}", serde_json::to_string_pretty(&list.entries)?);
        }
        "read" => {
            let mgr = manager(&args, 1)?;
            let hash = args.require(2, "HASH")?;
            match mgr.read(hash)? {
                Some(content) => print!("{content}"),
                None => bail!("Encrypted version {hash} not found or failed verification."),
            }
        }
        "delete" => {
            let mgr = manager(&args, 1)?;
            let path = args.require(2, "PATH")?;
            let hash = args.require(3, "HASH")?;
            let remaining = mgr.delete(path, hash)?;
            println!("{} remaining version(s)", remaining.len());
        }
        "rename" => {
            let mgr = manager(&args, 1)?;
            let old_path = args.require(2, "OLD")?;
            let new_path = args.require(3, "NEW")?;
            mgr.rename_history(old_path, new_path)?;
            println!("History moved from {old_path} to {new_path}");
        }
        "prune" => {
            let mgr = manager(&args, 1)?;
            let keep_days = match args.get("keep-days") {
                Some(v) => v.parse::<u32>().context("Invalid --keep-days")?,
                None => KEEP_DAYS,
            };
            let now_ms = match args.get("now-ms") {
                Some(v) => v.parse::<i64>().context("Invalid --now-ms")?,
                None => threadboard_version_manager::current_millis(),
            };
            let remaining = mgr.prune(keep_days, now_ms)?;
            println!("{remaining} version(s) kept after {keep_days}-day retention");
        }
        "resave" => {
            let mgr = manager(&args, 1)?;
            let saved = mgr.resave_pending(|p| mgr.read_disk_content(p))?;
            println!("{saved} pending version(s) captured");
        }
        "migrate" => {
            let mgr = manager(&args, 1)?;
            let migrated = mgr.migrate_legacy_now()?;
            println!("{migrated} legacy object(s) encrypted");
        }
        "clear" => {
            let mgr = manager(&args, 1)?;
            mgr.clear()?;
            println!("Version history cleared");
        }
        "verify" => {
            let mgr = manager(&args, 1)?;
            let report = mgr.verify()?;
            if args.has("json") {
                println!("{}", serde_json::to_string_pretty(&report)?);
            } else {
                println!(
                    "Verified {} node(s), {} encrypted version(s): {} plaintext bytes -> {} stored bytes",
                    report.nodes, report.versions, report.plaintext_bytes, report.stored_bytes
                );
                if !report.unexpected_files.is_empty() {
                    println!("Unexpected files: {}", report.unexpected_files.join(", "));
                }
            }
            if !report.unexpected_files.is_empty() {
                bail!("Store contains unexpected or plaintext object files.");
            }
        }
        "seal" | "open" => {
            let mgr = manager(&args, 1)?;
            let input = PathBuf::from(args.require(2, "IN")?);
            let output = PathBuf::from(args.require(3, "OUT")?);
            let bytes = fs::read(&input)?;
            let result = if cmd == "seal" {
                mgr.seal(&bytes)?
            } else {
                mgr.open_envelope(&bytes)?
            };
            fs::write(&output, result)?;
            println!("Wrote {}", output.display());
        }
        _ => {
            print!("{USAGE}");
            if cmd != "--help" {
                bail!("Unknown command: {cmd}");
            }
        }
    }
    Ok(())
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(err) => {
            eprintln!("error: {err:#}");
            ExitCode::FAILURE
        }
    }
}
