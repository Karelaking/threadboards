//! Single-pass Rust Markdown analyzer (stats, outline, frontmatter, tasks)
//! and BLAKE3 content-addressed asset deduplication.

use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::crypto::blake3_hex;
use crate::error::{TvcsError, TvcsResult};

const ASSETS_REL_DIR: &str = "assets";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MarkdownHeading {
    pub level: u8,
    pub text: String,
    pub line: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MarkdownAnalysis {
    pub word_count: usize,
    pub char_count: usize,
    pub line_count: usize,
    pub reading_minutes: usize,
    pub tasks_total: usize,
    pub tasks_done: usize,
    pub code_blocks: usize,
    pub headings: Vec<MarkdownHeading>,
    pub tags: Vec<String>,
    pub frontmatter: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssetStoreResult {
    pub rel_path: String,
    pub hash: String,
    pub size: u64,
    pub deduplicated: bool,
}

fn strip_frontmatter(raw: &str) -> (BTreeMap<String, String>, &str) {
    let mut map = BTreeMap::new();
    let trimmed = raw.strip_prefix('\u{feff}').unwrap_or(raw);
    let Some(rest) = trimmed
        .strip_prefix("---\n")
        .or_else(|| trimmed.strip_prefix("---\r\n"))
    else {
        return (map, trimmed);
    };

    let mut offset = 0usize;
    let mut found_end = None;
    for line in rest.split_inclusive('\n') {
        let stripped = line.trim_end_matches(['\r', '\n']);
        if stripped == "---" || stripped == "..." {
            found_end = Some(offset + line.len());
            break;
        }
        if let Some((k, v)) = stripped.split_once(':') {
            let key = k.trim();
            let val = v.trim().trim_matches('"').trim_matches('\'');
            if !key.is_empty() && !val.is_empty() {
                map.insert(key.to_string(), val.to_string());
            }
        }
        offset += line.len();
    }

    match found_end {
        Some(end) => (map, &rest[end..]),
        None => (BTreeMap::new(), trimmed),
    }
}

fn extract_inline_tags(line: &str, out: &mut BTreeSet<String>) {
    let bytes = line.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'#' {
            let prev_ok = i == 0 || bytes[i - 1].is_ascii_whitespace() || bytes[i - 1] == b',';
            if prev_ok && i + 1 < bytes.len() {
                let next = bytes[i + 1];
                if next.is_ascii_alphabetic() {
                    let start = i + 1;
                    let mut end = start;
                    while end < bytes.len()
                        && (bytes[end].is_ascii_alphanumeric()
                            || bytes[end] == b'-'
                            || bytes[end] == b'_'
                            || bytes[end] == b'/')
                    {
                        end += 1;
                    }
                    let tag = &line[start..end];
                    if !tag.is_empty() {
                        out.insert(tag.to_lowercase());
                    }
                    i = end;
                    continue;
                }
            }
        }
        i += 1;
    }
}

/// Analyzes a Markdown document in a single linear pass (O(N), zero regex allocation).
pub fn analyze_markdown(raw: &str) -> MarkdownAnalysis {
    let (frontmatter, body) = strip_frontmatter(raw);
    let mut word_count = 0usize;
    let mut char_count = 0usize;
    let mut line_count = 0usize;
    let mut tasks_total = 0usize;
    let mut tasks_done = 0usize;
    let mut code_blocks = 0usize;
    let mut headings: Vec<MarkdownHeading> = Vec::new();
    let mut tags = BTreeSet::new();
    let mut in_fence = false;

    for (idx, line) in body.split('\n').enumerate() {
        line_count += 1;
        let clean = line.trim_end_matches('\r');
        let trimmed = clean.trim_start();

        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            if !in_fence {
                code_blocks += 1;
            }
            in_fence = !in_fence;
            continue;
        }
        if in_fence {
            continue;
        }

        char_count += clean.chars().count();
        word_count += trimmed.split_whitespace().count();

        if trimmed.starts_with('#') {
            let hashes = trimmed.bytes().take_while(|&b| b == b'#').count();
            if (1..=6).contains(&hashes) {
                let after = &trimmed[hashes..];
                if after.starts_with(' ') || after.starts_with('\t') {
                    let text = after.trim();
                    if !text.is_empty() {
                        headings.push(MarkdownHeading {
                            level: hashes as u8,
                            text: text.to_string(),
                            line: idx + 1,
                        });
                    }
                    continue;
                }
            }
        }

        if let Some(rest) = trimmed
            .strip_prefix("- [")
            .or_else(|| trimmed.strip_prefix("* ["))
            .or_else(|| trimmed.strip_prefix("+ ["))
        {
            if let Some(marker) = rest.chars().next() {
                if rest.len() >= 2 && rest.as_bytes()[1] == b']' && matches!(marker, ' ' | 'x' | 'X')
                {
                    tasks_total += 1;
                    if marker == 'x' || marker == 'X' {
                        tasks_done += 1;
                    }
                }
            }
        }

        extract_inline_tags(clean, &mut tags);
    }

    let reading_minutes = if word_count == 0 {
        0
    } else {
        (word_count + 199) / 200
    };

    MarkdownAnalysis {
        word_count,
        char_count,
        line_count,
        reading_minutes,
        tasks_total,
        tasks_done,
        code_blocks,
        headings,
        tags: tags.into_iter().collect(),
        frontmatter,
    }
}

fn sanitize_ext(raw_ext: &str) -> String {
    let cleaned: String = raw_ext
        .trim()
        .trim_start_matches('.')
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(10)
        .collect();
    if cleaned.is_empty() {
        "bin".to_string()
    } else {
        cleaned.to_lowercase()
    }
}

/// Stores binary asset bytes content-addressed under `<vault>/assets/<blake3-prefix>.<ext>`.
/// Reuses existing identical file automatically (deduplication, atomic write).
pub fn store_vault_asset_dedup(
    root: impl AsRef<Path>,
    bytes: &[u8],
    extension: &str,
) -> TvcsResult<AssetStoreResult> {
    let root_path = root.as_ref();
    if !root_path.is_dir() {
        return Err(TvcsError::NotFound(format!(
            "Vault directory does not exist: {}",
            root_path.display()
        )));
    }
    let hash = blake3_hex(bytes);
    let ext = sanitize_ext(extension);
    let short_hash = &hash[..24.min(hash.len())];
    let file_name = format!("{short_hash}.{ext}");
    let rel_path = format!("{ASSETS_REL_DIR}/{file_name}");
    let assets_dir = root_path.join(ASSETS_REL_DIR);
    let abs_path = assets_dir.join(&file_name);

    if abs_path.is_file() {
        let size = fs::metadata(&abs_path).map(|m| m.len()).unwrap_or(bytes.len() as u64);
        return Ok(AssetStoreResult {
            rel_path,
            hash,
            size,
            deduplicated: true,
        });
    }

    fs::create_dir_all(&assets_dir)?;
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let tmp_path = assets_dir.join(format!(".{file_name}.{}.{nonce}.tvcs-tmp", std::process::id()));

    let write_res = (|| -> TvcsResult<()> {
        let mut f = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        Ok(())
    })();
    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }
    if let Err(err) = fs::rename(&tmp_path, &abs_path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(TvcsError::Io(err));
    }

    Ok(AssetStoreResult {
        rel_path,
        hash,
        size: bytes.len() as u64,
        deduplicated: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn analyzes_frontmatter_headings_tasks_fences_and_tags() {
        let doc = "---\ntitle: \"Plan\"\nowner: Ada\n---\n# Heading One\n\nWrite #roadmap notes.\n- [x] Ship v1\n- [ ] Ship v2\n```rust\n# not a heading\nfn main() {}\n```\n";
        let res = analyze_markdown(doc);
        assert_eq!(res.frontmatter.get("title").map(String::as_str), Some("Plan"));
        assert_eq!(res.headings.len(), 1);
        assert_eq!(res.headings[0].text, "Heading One");
        assert_eq!(res.tasks_total, 2);
        assert_eq!(res.tasks_done, 1);
        assert_eq!(res.code_blocks, 1);
        assert!(res.tags.contains(&"roadmap".to_string()));
        assert!(res.word_count > 5);
    }

    #[test]
    fn deduplicates_identical_assets_safely() {
        let dir = std::env::temp_dir().join(format!(
            "tvcs_asset_{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).expect("mkdir");
        let a = store_vault_asset_dedup(&dir, b"hello png", "PNG").expect("store 1");
        let b = store_vault_asset_dedup(&dir, b"hello png", "png").expect("store 2");
        assert!(!a.deduplicated);
        assert!(b.deduplicated);
        assert_eq!(a.rel_path, b.rel_path);
        let _ = fs::remove_dir_all(&dir);
    }
}
