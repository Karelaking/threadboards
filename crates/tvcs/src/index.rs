//! Separate, rebuildable Rust vault index stored under `.threadboard/index/`.
//!
//! Keeps note `.md`, `.excalidraw.md`, and `.db.md` files completely clean while
//! storing fast derived metadata in dedicated index files:
//! - `manifest.json` — lightweight per-file metadata for instant sidebar/library loads
//! - `search.json`   — inverted full-text index (title/tags/folder/body weights)
//! - `links.json`    — outgoing links + reverse backlinks graph
//! - `tags.json`     — tag -> paths index

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use rayon::prelude::*;
use serde::{Deserialize, Serialize};

use crate::crypto::blake3_hex;
use crate::error::{TvcsError, TvcsResult};

const INDEX_REL_DIR: &str = ".threadboard/index";
const MANIFEST_FILE: &str = "manifest.json";
const SEARCH_FILE: &str = "search.json";
const LINKS_FILE: &str = "links.json";
const TAGS_FILE: &str = "tags.json";
const DEFAULT_SKIP_DIRS: &[&str] = &[".threadboard", ".modus", ".git", "node_modules", "target"];
const MAX_TERMS_PER_DOC: usize = 4_000;
const MAX_SNIPPET_CHARS: usize = 140;
const INDEX_SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum IndexedFileKind {
    Note,
    Canvas,
    Database,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct IndexedFileMeta {
    pub path: String,
    pub name: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    pub folder: String,
    pub kind: IndexedFileKind,
    pub size: u64,
    pub mtime_ms: u64,
    pub hash: String,
    pub word_count: usize,
    pub block_count: usize,
    pub tags: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub excerpt: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManifestIndex {
    pub schema_version: u32,
    pub updated_at_ms: u64,
    pub files: BTreeMap<String, IndexedFileMeta>,
}

impl Default for ManifestIndex {
    fn default() -> Self {
        Self {
            schema_version: INDEX_SCHEMA_VERSION,
            updated_at_ms: 0,
            files: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchPosting {
    pub doc_id: u32,
    pub score: u16,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchIndex {
    pub schema_version: u32,
    pub next_doc_id: u32,
    /// Maps normalized path -> compact integer doc ID.
    pub doc_ids: BTreeMap<String, u32>,
    /// Inverted index: lowercase token -> weighted postings.
    pub terms: BTreeMap<String, Vec<SearchPosting>>,
}

impl Default for SearchIndex {
    fn default() -> Self {
        Self {
            schema_version: INDEX_SCHEMA_VERSION,
            next_doc_id: 1,
            doc_ids: BTreeMap::new(),
            terms: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LinksIndex {
    pub schema_version: u32,
    /// Maps source path -> resolved target paths (or raw targets if unresolved).
    pub outgoing: BTreeMap<String, Vec<String>>,
    /// Maps target path -> sorted source paths that link to it.
    pub backlinks: BTreeMap<String, Vec<String>>,
}

impl Default for LinksIndex {
    fn default() -> Self {
        Self {
            schema_version: INDEX_SCHEMA_VERSION,
            outgoing: BTreeMap::new(),
            backlinks: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TagsIndex {
    pub schema_version: u32,
    /// Maps lowercase tag (without leading `#`) -> sorted file paths.
    pub tags: BTreeMap<String, Vec<String>>,
}

impl Default for TagsIndex {
    fn default() -> Self {
        Self {
            schema_version: INDEX_SCHEMA_VERSION,
            tags: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct IndexSearchHit {
    pub path: String,
    pub title: String,
    pub folder: String,
    pub kind: IndexedFileKind,
    pub score: u32,
    pub excerpt: Option<String>,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FileLinksResult {
    pub path: String,
    pub outgoing: Vec<String>,
    pub backlinks: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GraphEdge {
    pub source: String,
    pub target: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VaultGraphSnapshot {
    pub nodes: Vec<IndexedFileMeta>,
    pub links: Vec<GraphEdge>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TagCount {
    pub tag: String,
    pub count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct IndexSyncReport {
    pub total_files: usize,
    pub indexed: usize,
    pub skipped_unchanged: usize,
    pub removed: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct IndexStats {
    pub index_dir: String,
    pub files: usize,
    pub terms: usize,
    pub links: usize,
    pub tags: usize,
    pub total_index_bytes: u64,
}

#[derive(Clone)]
struct CachedJson<T> {
    len: u64,
    mtime: Option<SystemTime>,
    value: T,
}

#[derive(Default)]
struct IndexMemoryCache {
    manifest: Option<CachedJson<ManifestIndex>>,
    search: Option<CachedJson<SearchIndex>>,
    links: Option<CachedJson<LinksIndex>>,
    tags: Option<CachedJson<TagsIndex>>,
}

fn file_stamp(path: &Path) -> Option<(u64, Option<SystemTime>)> {
    let meta = fs::metadata(path).ok()?;
    Some((meta.len(), meta.modified().ok()))
}

fn load_cached<T: Clone + Default + for<'de> Deserialize<'de>>(
    path: &Path,
    slot: &mut Option<CachedJson<T>>,
) -> T {
    if let Some((len, mtime)) = file_stamp(path) {
        if let Some(cached) = slot.as_ref() {
            if cached.len == len && cached.mtime == mtime {
                return cached.value.clone();
            }
        }
        let value: T = read_json(path).unwrap_or_default();
        *slot = Some(CachedJson {
            len,
            mtime,
            value: value.clone(),
        });
        return value;
    }
    *slot = None;
    T::default()
}

fn store_cached<T: Clone>(path: &Path, slot: &mut Option<CachedJson<T>>, value: &T) {
    if let Some((len, mtime)) = file_stamp(path) {
        *slot = Some(CachedJson {
            len,
            mtime,
            value: value.clone(),
        });
    } else {
        *slot = None;
    }
}

/// Manages dedicated, rebuildable metadata/search/link/tag index files under `.threadboard/index/`.
pub struct VaultIndex {
    root: PathBuf,
    index_dir: PathBuf,
    manifest_path: PathBuf,
    search_path: PathBuf,
    links_path: PathBuf,
    tags_path: PathBuf,
    cache: Mutex<IndexMemoryCache>,
}

impl VaultIndex {
    pub fn open(root: impl AsRef<Path>) -> TvcsResult<Self> {
        let root = root.as_ref().to_path_buf();
        if !root.exists() {
            return Err(TvcsError::NotFound(format!(
                "Vault directory does not exist: {}",
                root.display()
            )));
        }
        let index_dir = root.join(INDEX_REL_DIR);
        Ok(Self {
            manifest_path: index_dir.join(MANIFEST_FILE),
            search_path: index_dir.join(SEARCH_FILE),
            links_path: index_dir.join(LINKS_FILE),
            tags_path: index_dir.join(TAGS_FILE),
            root,
            index_dir,
            cache: Mutex::new(IndexMemoryCache::default()),
        })
    }

    /// Incrementally scans the vault, re-indexing only new/modified/deleted files.
    pub fn sync_all(&self) -> TvcsResult<IndexSyncReport> {
        fs::create_dir_all(&self.index_dir)?;
        let mut manifest = self.load_manifest();
        let mut search = self.load_search();
        let mut raw_links = self.load_links();
        let mut seen: HashSet<String> = HashSet::new();

        let mut disk_files: Vec<(String, PathBuf, u64, u64)> = Vec::new();
        walk_vault_markdown(&self.root, "", &mut disk_files)?;

        let mut indexed = 0usize;
        let mut skipped_unchanged = 0usize;
        let mut to_read: Vec<(String, PathBuf, u64, u64)> = Vec::new();

        for (rel, abs, size, mtime_ms) in disk_files {
            seen.insert(rel.clone());
            if let Some(prev) = manifest.files.get(&rel) {
                if prev.size == size && prev.mtime_ms == mtime_ms && search.doc_ids.contains_key(&rel)
                {
                    skipped_unchanged += 1;
                    continue;
                }
            }
            to_read.push((rel, abs, size, mtime_ms));
        }

        // Read modified/new Markdown files in parallel across CPU cores via rayon.
        let loaded_docs: Vec<(String, String, u64, u64)> = to_read
            .par_iter()
            .filter_map(|(rel, abs, size, mtime_ms)| {
                let raw = fs::read_to_string(abs).ok()?;
                Some((rel.clone(), raw, *size, *mtime_ms))
            })
            .collect();

        for (rel, raw, size, mtime_ms) in loaded_docs {
            index_single_content(
                &rel,
                &raw,
                size,
                mtime_ms,
                &mut manifest,
                &mut search,
                &mut raw_links.outgoing,
            );
            indexed += 1;
        }

        let stale_paths: Vec<String> = manifest
            .files
            .keys()
            .filter(|p| !seen.contains(*p))
            .cloned()
            .collect();
        let removed = stale_paths.len();
        for stale in stale_paths {
            remove_path_from_indexes(&stale, &mut manifest, &mut search, &mut raw_links.outgoing);
        }

        if indexed > 0 || removed > 0 || !self.manifest_path.exists() {
            manifest.updated_at_ms = now_ms();
            let links = rebuild_backlinks(&manifest, raw_links.outgoing);
            let tags = rebuild_tags(&manifest);
            self.save_all(&manifest, &search, &links, &tags)?;
        }

        Ok(IndexSyncReport {
            total_files: manifest.files.len(),
            indexed,
            skipped_unchanged,
            removed,
        })
    }

    /// Incrementally updates all 4 index files for a single changed file (O(1) doc parse).
    pub fn update_file(&self, rel_path: &str) -> TvcsResult<Option<IndexedFileMeta>> {
        let clean = normalize_rel_path(rel_path)?;
        if !is_indexable_markdown(&clean) {
            return Ok(None);
        }
        let abs = self.root.join(&clean);
        if !abs.is_file() {
            self.remove_file(&clean)?;
            return Ok(None);
        }

        fs::create_dir_all(&self.index_dir)?;
        let meta = fs::metadata(&abs)?;
        let size = meta.len();
        let mtime_ms = system_time_ms(meta.modified().ok());
        let raw = fs::read_to_string(&abs)?;

        let mut manifest = self.load_manifest();
        let mut search = self.load_search();
        let mut raw_links = self.load_links();

        let entry = index_single_content(
            &clean,
            &raw,
            size,
            mtime_ms,
            &mut manifest,
            &mut search,
            &mut raw_links.outgoing,
        );
        manifest.updated_at_ms = now_ms();
        let links = rebuild_backlinks(&manifest, raw_links.outgoing);
        let tags = rebuild_tags(&manifest);
        self.save_all(&manifest, &search, &links, &tags)?;
        Ok(Some(entry))
    }

    /// Removes a deleted file from all 4 index files.
    pub fn remove_file(&self, rel_path: &str) -> TvcsResult<()> {
        let clean = normalize_rel_path(rel_path)?;
        if !self.index_dir.is_dir() {
            return Ok(());
        }
        let mut manifest = self.load_manifest();
        let mut search = self.load_search();
        let mut raw_links = self.load_links();
        remove_path_from_indexes(&clean, &mut manifest, &mut search, &mut raw_links.outgoing);
        manifest.updated_at_ms = now_ms();
        let links = rebuild_backlinks(&manifest, raw_links.outgoing);
        let tags = rebuild_tags(&manifest);
        self.save_all(&manifest, &search, &links, &tags)
    }

    /// Updates and removes a batch of changed paths in one atomic index write pass.
    pub fn batch_update(&self, updated: &[String], removed: &[String]) -> TvcsResult<IndexSyncReport> {
        if updated.is_empty() && removed.is_empty() {
            let manifest = self.load_manifest();
            return Ok(IndexSyncReport {
                total_files: manifest.files.len(),
                indexed: 0,
                skipped_unchanged: 0,
                removed: 0,
            });
        }
        fs::create_dir_all(&self.index_dir)?;
        let mut manifest = self.load_manifest();
        let mut search = self.load_search();
        let mut raw_links = self.load_links();

        let loaded: Vec<(String, String, u64, u64)> = updated
            .par_iter()
            .filter_map(|rel| {
                let clean = normalize_rel_path(rel).ok()?;
                if !is_indexable_markdown(&clean) {
                    return None;
                }
                let abs = self.root.join(&clean);
                let meta = fs::metadata(&abs).ok()?;
                if !meta.is_file() {
                    return None;
                }
                let raw = fs::read_to_string(&abs).ok()?;
                Some((
                    clean,
                    raw,
                    meta.len(),
                    system_time_ms(meta.modified().ok()),
                ))
            })
            .collect();

        let indexed = loaded.len();
        for (clean, raw, size, mtime_ms) in loaded {
            index_single_content(
                &clean,
                &raw,
                size,
                mtime_ms,
                &mut manifest,
                &mut search,
                &mut raw_links.outgoing,
            );
        }

        let mut removed_count = 0usize;
        for rel in removed {
            if let Ok(clean) = normalize_rel_path(rel) {
                remove_path_from_indexes(&clean, &mut manifest, &mut search, &mut raw_links.outgoing);
                removed_count += 1;
            }
        }

        manifest.updated_at_ms = now_ms();
        let links = rebuild_backlinks(&manifest, raw_links.outgoing);
        let tags = rebuild_tags(&manifest);
        self.save_all(&manifest, &search, &links, &tags)?;

        Ok(IndexSyncReport {
            total_files: manifest.files.len(),
            indexed,
            skipped_unchanged: 0,
            removed: removed_count,
        })
    }

    /// Returns lightweight metadata for all indexed files (reads only `manifest.json`).
    pub fn manifest(&self) -> TvcsResult<Vec<IndexedFileMeta>> {
        let manifest = self.load_manifest();
        Ok(manifest.files.into_values().collect())
    }

    /// Performs instant ranked full-text + prefix search using `search.json` + `manifest.json`.
    pub fn search(&self, query: &str, limit: usize) -> TvcsResult<Vec<IndexSearchHit>> {
        let tokens = tokenize_text(query);
        if tokens.is_empty() {
            return Ok(Vec::new());
        }
        let manifest = self.load_manifest();
        let search = self.load_search();

        let mut id_to_path: HashMap<u32, &str> = HashMap::with_capacity(search.doc_ids.len());
        for (path, &id) in &search.doc_ids {
            id_to_path.insert(id, path.as_str());
        }

        let mut scores: HashMap<u32, u32> = HashMap::new();
        let mut matched_token_count: HashMap<u32, usize> = HashMap::new();

        for token in &tokens {
            let mut per_token_docs: HashMap<u32, u32> = HashMap::new();

            // Exact token match
            if let Some(postings) = search.terms.get(token) {
                for p in postings {
                    per_token_docs
                        .entry(p.doc_id)
                        .and_modify(|s| *s = (*s).max(u32::from(p.score) * 2))
                        .or_insert(u32::from(p.score) * 2);
                }
            }

            // Prefix match (e.g. "arch" matches "architecture")
            if token.len() >= 2 {
                let mut prefix_hits = 0usize;
                for (term, postings) in search.terms.range(token.clone()..) {
                    if !term.starts_with(token) {
                        break;
                    }
                    if term == token {
                        continue;
                    }
                    for p in postings {
                        per_token_docs
                            .entry(p.doc_id)
                            .and_modify(|s| *s = (*s).max(u32::from(p.score)))
                            .or_insert(u32::from(p.score));
                    }
                    prefix_hits += 1;
                    if prefix_hits >= 48 {
                        break;
                    }
                }
            }

            for (doc_id, tok_score) in per_token_docs {
                *scores.entry(doc_id).or_insert(0) += tok_score;
                *matched_token_count.entry(doc_id).or_insert(0) += 1;
            }
        }

        let required = tokens.len();
        let mut hits: Vec<IndexSearchHit> = Vec::new();
        for (doc_id, score) in scores {
            if matched_token_count.get(&doc_id).copied().unwrap_or(0) < required {
                continue;
            }
            let Some(&path) = id_to_path.get(&doc_id) else {
                continue;
            };
            let Some(meta) = manifest.files.get(path) else {
                continue;
            };
            let mut total_score = score;
            let title_lower = meta.title.to_lowercase();
            if title_lower == query.trim().to_lowercase() {
                total_score += 200;
            } else if title_lower.contains(&query.trim().to_lowercase()) {
                total_score += 60;
            }
            hits.push(IndexSearchHit {
                path: meta.path.clone(),
                title: meta.title.clone(),
                folder: meta.folder.clone(),
                kind: meta.kind,
                score: total_score,
                excerpt: meta.excerpt.clone(),
                tags: meta.tags.clone(),
            });
        }

        hits.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.title.cmp(&b.title)));
        if limit > 0 && hits.len() > limit {
            hits.truncate(limit);
        }
        Ok(hits)
    }

    /// Returns outgoing links and reverse backlinks for a single file from `links.json`.
    pub fn links_for(&self, rel_path: &str) -> TvcsResult<FileLinksResult> {
        let clean = normalize_rel_path(rel_path)?;
        let links = self.load_links();
        Ok(FileLinksResult {
            outgoing: links.outgoing.get(&clean).cloned().unwrap_or_default(),
            backlinks: links.backlinks.get(&clean).cloned().unwrap_or_default(),
            path: clean,
        })
    }

    /// Returns the complete knowledge graph from `manifest.json` + `links.json`.
    pub fn graph(&self) -> TvcsResult<VaultGraphSnapshot> {
        let manifest = self.load_manifest();
        let links = self.load_links();
        let mut edges: Vec<GraphEdge> = Vec::new();
        for (source, targets) in links.outgoing {
            for target in targets {
                if manifest.files.contains_key(&target) {
                    edges.push(GraphEdge {
                        source: source.clone(),
                        target,
                    });
                }
            }
        }
        Ok(VaultGraphSnapshot {
            nodes: manifest.files.into_values().collect(),
            links: edges,
        })
    }

    /// Returns all tags and document counts from `tags.json`.
    pub fn tags(&self) -> TvcsResult<Vec<TagCount>> {
        let tags = self.load_tags();
        let mut out: Vec<TagCount> = tags
            .tags
            .into_iter()
            .map(|(tag, paths)| TagCount {
                tag,
                count: paths.len(),
            })
            .collect();
        out.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.tag.cmp(&b.tag)));
        Ok(out)
    }

    /// Reports disk usage and entry counts for `.threadboard/index/`.
    pub fn stats(&self) -> TvcsResult<IndexStats> {
        let manifest = self.load_manifest();
        let search = self.load_search();
        let links = self.load_links();
        let tags = self.load_tags();
        let mut total_index_bytes = 0u64;
        for p in [
            &self.manifest_path,
            &self.search_path,
            &self.links_path,
            &self.tags_path,
        ] {
            total_index_bytes += fs::metadata(p).map(|m| m.len()).unwrap_or(0);
        }
        let link_count: usize = links.outgoing.values().map(Vec::len).sum();
        Ok(IndexStats {
            index_dir: INDEX_REL_DIR.to_string(),
            files: manifest.files.len(),
            terms: search.terms.len(),
            links: link_count,
            tags: tags.tags.len(),
            total_index_bytes,
        })
    }

    fn load_manifest(&self) -> ManifestIndex {
        if let Ok(mut guard) = self.cache.lock() {
            return load_cached(&self.manifest_path, &mut guard.manifest);
        }
        read_json(&self.manifest_path).unwrap_or_default()
    }

    fn load_search(&self) -> SearchIndex {
        if let Ok(mut guard) = self.cache.lock() {
            return load_cached(&self.search_path, &mut guard.search);
        }
        read_json(&self.search_path).unwrap_or_default()
    }

    fn load_links(&self) -> LinksIndex {
        if let Ok(mut guard) = self.cache.lock() {
            return load_cached(&self.links_path, &mut guard.links);
        }
        read_json(&self.links_path).unwrap_or_default()
    }

    fn load_tags(&self) -> TagsIndex {
        if let Ok(mut guard) = self.cache.lock() {
            return load_cached(&self.tags_path, &mut guard.tags);
        }
        read_json(&self.tags_path).unwrap_or_default()
    }

    fn save_all(
        &self,
        manifest: &ManifestIndex,
        search: &SearchIndex,
        links: &LinksIndex,
        tags: &TagsIndex,
    ) -> TvcsResult<()> {
        write_json_atomic(&self.manifest_path, manifest)?;
        write_json_atomic(&self.search_path, search)?;
        write_json_atomic(&self.links_path, links)?;
        write_json_atomic(&self.tags_path, tags)?;
        if let Ok(mut guard) = self.cache.lock() {
            store_cached(&self.manifest_path, &mut guard.manifest, manifest);
            store_cached(&self.search_path, &mut guard.search, search);
            store_cached(&self.links_path, &mut guard.links, links);
            store_cached(&self.tags_path, &mut guard.tags, tags);
        }
        Ok(())
    }
}

fn index_single_content(
    rel_path: &str,
    raw: &str,
    size: u64,
    mtime_ms: u64,
    manifest: &mut ManifestIndex,
    search: &mut SearchIndex,
    outgoing: &mut BTreeMap<String, Vec<String>>,
) -> IndexedFileMeta {
    // Drop previous postings for this document before re-indexing.
    remove_doc_postings(rel_path, search);

    let kind = classify_kind(rel_path);
    let name = rel_path.rsplit('/').next().unwrap_or(rel_path).to_string();
    let folder = match rel_path.rfind('/') {
        Some(idx) => rel_path[..idx].to_string(),
        None => String::new(),
    };

    let (frontmatter, body) = split_frontmatter(raw);
    let mut tags = extract_frontmatter_tags(frontmatter);
    let icon = extract_frontmatter_icon(frontmatter);

    let plain_body = extract_clean_body(kind, body);
    for inline_tag in extract_inline_tags(&plain_body) {
        if !tags.contains(&inline_tag) {
            tags.push(inline_tag);
        }
    }
    tags.sort();

    let title = extract_title(&name, body);
    let word_count = plain_body.split_whitespace().count();
    let block_count = body.lines().filter(|l| !l.trim().is_empty()).count();
    let excerpt = build_excerpt(&plain_body);
    let hash = blake3_hex(raw.as_bytes());

    let doc_id = search.next_doc_id;
    search.next_doc_id = search.next_doc_id.saturating_add(1);
    search.doc_ids.insert(rel_path.to_string(), doc_id);

    // Weighted term frequencies across title (5x), tags (4x), folder (2x), body (1x).
    let mut weighted: HashMap<String, u16> = HashMap::new();
    for tok in tokenize_text(&title) {
        let slot = weighted.entry(tok).or_insert(0);
        *slot = slot.saturating_add(10);
    }
    for tag in &tags {
        for tok in tokenize_text(tag) {
            let slot = weighted.entry(tok).or_insert(0);
            *slot = slot.saturating_add(8);
        }
    }
    for tok in tokenize_text(&folder) {
        let slot = weighted.entry(tok).or_insert(0);
        *slot = slot.saturating_add(4);
    }
    for tok in tokenize_text(&plain_body) {
        let slot = weighted.entry(tok).or_insert(0);
        *slot = slot.saturating_add(1);
    }

    let mut term_pairs: Vec<(String, u16)> = weighted.into_iter().collect();
    if term_pairs.len() > MAX_TERMS_PER_DOC {
        term_pairs.sort_by(|a, b| b.1.cmp(&a.1));
        term_pairs.truncate(MAX_TERMS_PER_DOC);
    }
    for (term, score) in term_pairs {
        search
            .terms
            .entry(term)
            .or_default()
            .push(SearchPosting { doc_id, score });
    }

    let raw_links = extract_wiki_links(body);
    outgoing.insert(rel_path.to_string(), raw_links);

    let meta = IndexedFileMeta {
        path: rel_path.to_string(),
        name,
        title,
        icon,
        folder,
        kind,
        size,
        mtime_ms,
        hash,
        word_count,
        block_count,
        tags,
        excerpt,
    };
    manifest.files.insert(rel_path.to_string(), meta.clone());
    meta
}

fn remove_doc_postings(rel_path: &str, search: &mut SearchIndex) {
    let Some(doc_id) = search.doc_ids.remove(rel_path) else {
        return;
    };
    let mut empty_terms: Vec<String> = Vec::new();
    for (term, postings) in &mut search.terms {
        postings.retain(|p| p.doc_id != doc_id);
        if postings.is_empty() {
            empty_terms.push(term.clone());
        }
    }
    for term in empty_terms {
        search.terms.remove(&term);
    }
}

fn remove_path_from_indexes(
    rel_path: &str,
    manifest: &mut ManifestIndex,
    search: &mut SearchIndex,
    outgoing: &mut BTreeMap<String, Vec<String>>,
) {
    manifest.files.remove(rel_path);
    outgoing.remove(rel_path);
    remove_doc_postings(rel_path, search);
}

fn rebuild_backlinks(
    manifest: &ManifestIndex,
    raw_outgoing: BTreeMap<String, Vec<String>>,
) -> LinksIndex {
    let mut by_stem: HashMap<String, String> = HashMap::new();
    for (path, meta) in &manifest.files {
        let lower_path = path.to_lowercase();
        let no_ext = strip_vault_ext(&lower_path).to_string();
        by_stem.insert(lower_path.clone(), path.clone());
        by_stem.insert(no_ext, path.clone());
        if let Some(base) = lower_path.rsplit('/').next() {
            let base_no_ext = strip_vault_ext(base).to_string();
            by_stem.entry(base.to_string()).or_insert_with(|| path.clone());
            by_stem.entry(base_no_ext).or_insert_with(|| path.clone());
        }
        by_stem.entry(meta.title.to_lowercase()).or_insert_with(|| path.clone());
    }

    let mut outgoing: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut backlinks: BTreeMap<String, Vec<String>> = BTreeMap::new();

    for (source, targets) in raw_outgoing {
        if !manifest.files.contains_key(&source) {
            continue;
        }
        let mut resolved_set: HashSet<String> = HashSet::new();
        for raw_target in targets {
            let norm = raw_target.trim().replace('\\', "/").to_lowercase();
            let stem = strip_vault_ext(&norm);
            let resolved = by_stem
                .get(&norm)
                .or_else(|| by_stem.get(stem))
                .cloned()
                .unwrap_or_else(|| raw_target.trim().to_string());
            if resolved != source {
                resolved_set.insert(resolved);
            }
        }
        let mut sorted: Vec<String> = resolved_set.into_iter().collect();
        sorted.sort();
        for target in &sorted {
            if manifest.files.contains_key(target) {
                backlinks
                    .entry(target.clone())
                    .or_default()
                    .push(source.clone());
            }
        }
        outgoing.insert(source, sorted);
    }

    for list in backlinks.values_mut() {
        list.sort();
        list.dedup();
    }

    LinksIndex {
        schema_version: INDEX_SCHEMA_VERSION,
        outgoing,
        backlinks,
    }
}

fn rebuild_tags(manifest: &ManifestIndex) -> TagsIndex {
    let mut tags: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for (path, meta) in &manifest.files {
        for tag in &meta.tags {
            tags.entry(tag.clone()).or_default().push(path.clone());
        }
    }
    for list in tags.values_mut() {
        list.sort();
        list.dedup();
    }
    TagsIndex {
        schema_version: INDEX_SCHEMA_VERSION,
        tags,
    }
}

fn classify_kind(path: &str) -> IndexedFileKind {
    let lower = path.to_lowercase();
    if lower.ends_with(".excalidraw.md") {
        IndexedFileKind::Canvas
    } else if lower.ends_with(".db.md") {
        IndexedFileKind::Database
    } else {
        IndexedFileKind::Note
    }
}

fn strip_vault_ext(name: &str) -> &str {
    name.strip_suffix(".excalidraw.md")
        .or_else(|| name.strip_suffix(".db.md"))
        .or_else(|| name.strip_suffix(".md"))
        .unwrap_or(name)
}

fn is_indexable_markdown(path: &str) -> bool {
    path.to_lowercase().ends_with(".md")
}

fn split_frontmatter(raw: &str) -> (&str, &str) {
    let trimmed = raw.strip_prefix('\u{feff}').unwrap_or(raw);
    if !trimmed.starts_with("---\n") && !trimmed.starts_with("---\r\n") {
        return ("", trimmed);
    }
    let after_open = if let Some(rest) = trimmed.strip_prefix("---\r\n") {
        rest
    } else {
        &trimmed[4..]
    };
    for marker in ["\n---\n", "\n---\r\n", "\r\n---\r\n", "\r\n---\n"] {
        if let Some(idx) = after_open.find(marker) {
            return (&after_open[..idx], &after_open[idx + marker.len()..]);
        }
    }
    ("", trimmed)
}

fn extract_frontmatter_tags(frontmatter: &str) -> Vec<String> {
    let mut tags = Vec::new();
    for line in frontmatter.lines() {
        let trimmed = line.trim();
        let Some(rest) = trimmed
            .strip_prefix("tags:")
            .or_else(|| trimmed.strip_prefix("tag:"))
        else {
            continue;
        };
        let cleaned = rest.trim().trim_matches(|c| c == '[' || c == ']');
        for part in cleaned.split([',', ' ']) {
            let tag = part
                .trim()
                .trim_matches(|c| c == '"' || c == '\'' || c == '#')
                .to_lowercase();
            if !tag.is_empty() && !tags.contains(&tag) {
                tags.push(tag);
            }
        }
    }
    tags
}

fn extract_frontmatter_icon(frontmatter: &str) -> Option<String> {
    for line in frontmatter.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed
            .strip_prefix("icon:")
            .or_else(|| trimmed.strip_prefix("modus-icon:"))
        {
            let val = rest.trim().trim_matches(|c| c == '"' || c == '\'');
            if !val.is_empty() {
                return Some(val.to_string());
            }
        }
    }
    None
}

fn extract_title(file_name: &str, body: &str) -> String {
    for line in body.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("# ") {
            let title = rest.trim();
            if !title.is_empty() {
                return title.to_string();
            }
        }
    }
    strip_vault_ext(file_name).to_string()
}

fn extract_clean_body(kind: IndexedFileKind, body: &str) -> String {
    let mut out = String::new();
    let mut in_fence = false;
    let mut fence_lang = String::new();
    let mut fence_buf = String::new();

    for line in body.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("```") {
            if !in_fence {
                in_fence = true;
                fence_lang = trimmed.trim_start_matches('`').trim().to_lowercase();
                fence_buf.clear();
            } else {
                // Extract only human-readable strings from embedded JSON blocks.
                match fence_lang.as_str() {
                    "excalidraw-json" | "excalidraw" | "modus-excalidraw" => {
                        extract_canvas_text(&fence_buf, &mut out);
                    }
                    "modus-db" | "modus-calendar" | "modus-chart" | "modus-bookmark" => {
                        extract_json_labels(&fence_buf, &mut out);
                    }
                    _ => {
                        out.push_str(&fence_buf);
                        out.push(' ');
                    }
                }
                in_fence = false;
                fence_lang.clear();
                fence_buf.clear();
            }
            continue;
        }
        if in_fence {
            fence_buf.push_str(line);
            fence_buf.push(' ');
            continue;
        }
        if matches!(kind, IndexedFileKind::Canvas)
            && trimmed.eq_ignore_ascii_case("## Linked Notes & Canvases")
        {
            continue;
        }
        if trimmed.starts_with("---") || trimmed.is_empty() {
            continue;
        }
        out.push_str(trimmed);
        out.push(' ');
    }

    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn extract_canvas_text(json_text: &str, out: &mut String) {
    let Ok(val) = serde_json::from_str::<serde_json::Value>(json_text) else {
        return;
    };
    let Some(elements) = val.get("elements").and_then(|v| v.as_array()) else {
        return;
    };
    for el in elements {
        if el.get("isDeleted").and_then(|v| v.as_bool()) == Some(true) {
            continue;
        }
        if let Some(txt) = el
            .get("originalText")
            .or_else(|| el.get("text"))
            .and_then(|v| v.as_str())
        {
            let clean = txt.trim();
            if !clean.is_empty() {
                out.push_str(clean);
                out.push(' ');
            }
        }
    }
}

fn extract_json_labels(json_text: &str, out: &mut String) {
    let Ok(val) = serde_json::from_str::<serde_json::Value>(json_text) else {
        return;
    };
    collect_labeled_strings(&val, out, 0);
}

fn collect_labeled_strings(val: &serde_json::Value, out: &mut String, depth: u8) {
    if depth > 5 {
        return;
    }
    match val {
        serde_json::Value::Object(map) => {
            for (k, v) in map {
                if matches!(
                    k.as_str(),
                    "id" | "color" | "backgroundColor" | "strokeColor" | "icon" | "formula"
                ) {
                    continue;
                }
                collect_labeled_strings(v, out, depth + 1);
            }
        }
        serde_json::Value::Array(arr) => {
            for item in arr {
                collect_labeled_strings(item, out, depth + 1);
            }
        }
        serde_json::Value::String(s) => {
            let trimmed = s.trim();
            if !trimmed.is_empty() && !trimmed.starts_with("data:") && !trimmed.starts_with("var(--")
            {
                out.push_str(trimmed);
                out.push(' ');
            }
        }
        _ => {}
    }
}

fn extract_wiki_links(body: &str) -> Vec<String> {
    let mut links = Vec::new();
    let mut rest = body;
    while let Some(open) = rest.find("[[") {
        let after = &rest[open + 2..];
        let Some(close) = after.find("]]") else {
            break;
        };
        let inner = &after[..close];
        let target = inner
            .split('|')
            .next()
            .unwrap_or("")
            .split('#')
            .next()
            .unwrap_or("")
            .trim();
        if !target.is_empty() && !links.iter().any(|l: &String| l == target) {
            links.push(target.to_string());
        }
        rest = &after[close + 2..];
    }
    links
}

fn extract_inline_tags(plain: &str) -> Vec<String> {
    let mut tags = Vec::new();
    for word in plain.split_whitespace() {
        if let Some(after) = word.strip_prefix('#') {
            if after.is_empty() || after.starts_with('#') {
                continue;
            }
            let cleaned: String = after
                .chars()
                .take_while(|c| c.is_alphanumeric() || *c == '-' || *c == '_' || *c == '/')
                .collect::<String>()
                .to_lowercase();
            if !cleaned.is_empty() && cleaned.chars().next().is_some_and(|c| c.is_alphabetic()) {
                if !tags.contains(&cleaned) {
                    tags.push(cleaned);
                }
            }
        }
    }
    tags
}

fn tokenize_text(input: &str) -> Vec<String> {
    let mut tokens: Vec<String> = Vec::new();
    let mut buf = String::new();
    for ch in input.chars() {
        if ch.is_alphanumeric() || ch == '_' {
            for lower in ch.to_lowercase() {
                buf.push(lower);
            }
        } else if !buf.is_empty() {
            if buf.len() >= 2 {
                tokens.push(std::mem::take(&mut buf));
            } else {
                buf.clear();
            }
        }
    }
    if buf.len() >= 2 {
        tokens.push(buf);
    }
    tokens
}

fn build_excerpt(plain_body: &str) -> Option<String> {
    if plain_body.is_empty() {
        return None;
    }
    let clean = plain_body.trim();
    if clean.chars().count() <= MAX_SNIPPET_CHARS {
        return Some(clean.to_string());
    }
    let truncated: String = clean.chars().take(MAX_SNIPPET_CHARS).collect();
    let cut = truncated.rfind(' ').unwrap_or(truncated.len());
    Some(format!("{}…", truncated[..cut].trim_end()))
}

fn walk_vault_markdown(
    dir: &Path,
    prefix: &str,
    out: &mut Vec<(String, PathBuf, u64, u64)>,
) -> TvcsResult<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().to_string();
        if DEFAULT_SKIP_DIRS.contains(&name.as_str()) || name.starts_with('.') {
            continue;
        }
        let rel = if prefix.is_empty() {
            name.clone()
        } else {
            format!("{prefix}/{name}")
        };
        let ft = entry.file_type()?;
        if ft.is_symlink() {
            continue;
        }
        if ft.is_dir() {
            walk_vault_markdown(&entry.path(), &rel, out)?;
        } else if ft.is_file() && is_indexable_markdown(&name) {
            let meta = entry.metadata()?;
            let size = meta.len();
            let mtime_ms = system_time_ms(meta.modified().ok());
            out.push((rel, entry.path(), size, mtime_ms));
        }
    }
    Ok(())
}

fn read_json<T: for<'de> Deserialize<'de>>(path: &Path) -> Option<T> {
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str(&raw).ok()
}

fn write_json_atomic<T: Serialize>(path: &Path, value: &T) -> TvcsResult<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let bytes = serde_json::to_vec(value)?;
    let tmp = path.with_extension("json.tmp");
    {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(&bytes)?;
        f.sync_all()?;
    }
    fs::rename(&tmp, path)?;
    Ok(())
}

fn normalize_rel_path(raw: &str) -> TvcsResult<String> {
    if raw.contains('\0') {
        return Err(TvcsError::InvalidPath("Null byte in path".into()));
    }
    let replaced = raw.trim().replace('\\', "/");
    let mut parts = Vec::new();
    for comp in Path::new(&replaced).components() {
        match comp {
            Component::Normal(os) => {
                let s = os.to_string_lossy().to_string();
                if !s.is_empty() {
                    parts.push(s);
                }
            }
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(TvcsError::InvalidPath(format!(
                    "Unsafe path component in '{raw}'"
                )));
            }
        }
    }
    if parts.is_empty() {
        return Err(TvcsError::InvalidPath("Empty relative path".into()));
    }
    Ok(parts.join("/"))
}

fn system_time_ms(time: Option<SystemTime>) -> u64 {
    time.and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn now_ms() -> u64 {
    system_time_ms(Some(SystemTime::now()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_vault(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "tvcs_idx_{name}_{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("mkdir vault");
        dir
    }

    #[test]
    fn builds_separate_index_files_and_supports_incremental_search_links_tags() {
        let dir = temp_vault("full");
        fs::create_dir_all(dir.join("notes")).expect("mkdir notes");
        fs::write(
            dir.join("notes/alpha.md"),
            "---\ntags: [architecture, rust]\n---\n\n# Alpha Plan\n\nExploring quantum caching and [[beta]]. #speed\n",
        )
        .expect("write alpha");
        fs::write(
            dir.join("notes/beta.md"),
            "# Beta Notes\n\nBacklink test for Alpha Plan.\n",
        )
        .expect("write beta");

        let idx = VaultIndex::open(&dir).expect("open index");
        let report = idx.sync_all().expect("sync all");
        assert_eq!(report.total_files, 2);
        assert_eq!(report.indexed, 2);

        // Separate derived index files exist inside .threadboard/index/
        let idx_dir = dir.join(".threadboard/index");
        for f in ["manifest.json", "search.json", "links.json", "tags.json"] {
            assert!(idx_dir.join(f).is_file(), "missing {f}");
        }

        // Second sync skips unchanged files
        let r2 = idx.sync_all().expect("sync 2");
        assert_eq!(r2.indexed, 0);
        assert_eq!(r2.skipped_unchanged, 2);

        // Prefix + body search works
        let hits = idx.search("quant cach", 10).expect("search");
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].path, "notes/alpha.md");

        // Backlinks resolve across wiki-link stem
        let beta_links = idx.links_for("notes/beta.md").expect("beta links");
        assert_eq!(beta_links.backlinks, vec!["notes/alpha.md".to_string()]);

        // Tags combine YAML frontmatter + inline #tags
        let tags = idx.tags().expect("tags");
        assert!(tags.iter().any(|t| t.tag == "rust"));
        assert!(tags.iter().any(|t| t.tag == "speed"));

        // Deletion updates all index files cleanly
        fs::remove_file(dir.join("notes/beta.md")).expect("rm beta");
        idx.remove_file("notes/beta.md").expect("remove beta");
        assert_eq!(idx.manifest().expect("manifest").len(), 1);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrupt_or_deleted_index_files_recover_from_markdown_safely() {
        let dir = temp_vault("recovery");
        fs::write(dir.join("important.md"), "# Keep Me\n\nCritical user note.\n")
            .expect("write note");

        let idx = VaultIndex::open(&dir).expect("open index");
        assert_eq!(idx.sync_all().expect("initial sync").total_files, 1);

        // Corrupt all 4 derived index files
        let idx_dir = dir.join(".threadboard/index");
        for f in ["manifest.json", "search.json", "links.json", "tags.json"] {
            fs::write(idx_dir.join(f), "{corrupt json").expect("corrupt index file");
        }

        // Recovery rebuilds everything from untouched .md source files
        let recovered = idx.sync_all().expect("recover after corruption");
        assert_eq!(recovered.total_files, 1);
        assert_eq!(recovered.indexed, 1);
        let hits = idx.search("critical", 10).expect("search after recovery");
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].path, "important.md");

        // User's Markdown file is completely untouched
        let note_after = fs::read_to_string(dir.join("important.md")).expect("read note");
        assert_eq!(note_after, "# Keep Me\n\nCritical user note.\n");

        let _ = fs::remove_dir_all(&dir);
    }
}
