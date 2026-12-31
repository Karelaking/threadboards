import { invoke } from "@tauri-apps/api/core";

import { isTauriRuntime } from "@/lib/platform";

export type IndexedFileKind = "note" | "canvas" | "database";

export interface IndexedFileMeta {
  path: string;
  name: string;
  title: string;
  icon?: string;
  folder: string;
  kind: IndexedFileKind;
  size: number;
  mtime_ms: number;
  hash: string;
  word_count: number;
  block_count: number;
  tags: string[];
  excerpt?: string;
}

export interface IndexSearchHit {
  path: string;
  title: string;
  folder: string;
  kind: IndexedFileKind;
  score: number;
  excerpt?: string;
  tags: string[];
}

export interface IndexSyncReport {
  total_files: number;
  indexed: number;
  skipped_unchanged: number;
  removed: number;
}

export interface FileLinksResult {
  path: string;
  outgoing: string[];
  backlinks: string[];
}

export interface VaultGraphSnapshot {
  nodes: IndexedFileMeta[];
  links: Array<{ source: string; target: string }>;
}

export interface TagCount {
  tag: string;
  count: number;
}

export interface IndexStats {
  index_dir: string;
  files: number;
  terms: number;
  links: number;
  tags: number;
  total_index_bytes: number;
}

export function isVaultIndexNativeAvailable(): boolean {
  return isTauriRuntime();
}

export async function vaultIndexSync(root: string): Promise<IndexSyncReport> {
  return invoke<IndexSyncReport>("vault_index_sync", { root });
}

export async function vaultIndexUpdateFile(
  root: string,
  relPath: string,
): Promise<IndexedFileMeta | null> {
  return invoke<IndexedFileMeta | null>("vault_index_update_file", { root, relPath });
}

export async function vaultIndexRemoveFile(root: string, relPath: string): Promise<void> {
  await invoke("vault_index_remove_file", { root, relPath });
}

export async function vaultIndexManifest(root: string): Promise<IndexedFileMeta[]> {
  return invoke<IndexedFileMeta[]>("vault_index_manifest", { root });
}

export async function vaultIndexSearch(
  root: string,
  query: string,
  limit = 40,
): Promise<IndexSearchHit[]> {
  return invoke<IndexSearchHit[]>("vault_index_search", { root, query, limit });
}

export async function vaultIndexLinks(root: string, relPath: string): Promise<FileLinksResult> {
  return invoke<FileLinksResult>("vault_index_links", { root, relPath });
}

export async function vaultIndexGraph(root: string): Promise<VaultGraphSnapshot> {
  return invoke<VaultGraphSnapshot>("vault_index_graph", { root });
}

/**
 * Fetches the graph snapshot as raw UTF-8 bytes via Tauri binary IPC to avoid
 * double serde JSON serialization across the WebView bridge on large vaults.
 */
export async function vaultIndexGraphBinary(root: string): Promise<VaultGraphSnapshot> {
  try {
    const raw = await invoke<ArrayBuffer | Uint8Array>("vault_index_graph_binary", { root });
    const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    const decoded = new TextDecoder().decode(bytes);
    return JSON.parse(decoded) as VaultGraphSnapshot;
  } catch {
    return vaultIndexGraph(root);
  }
}

export async function vaultIndexTags(root: string): Promise<TagCount[]> {
  return invoke<TagCount[]>("vault_index_tags", { root });
}

export async function vaultIndexStats(root: string): Promise<IndexStats> {
  return invoke<IndexStats>("vault_index_stats", { root });
}
