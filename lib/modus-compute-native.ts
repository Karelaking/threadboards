import { invoke } from "@tauri-apps/api/core";

import { isTauriRuntime } from "@/lib/platform";

export interface NativeLayoutNodeInput {
  id: string;
  x?: number;
  y?: number;
  mass?: number;
}

export interface NativeLayoutLinkInput {
  source: string;
  target: string;
}

export interface NativeGraphLayoutRequest {
  nodes: NativeLayoutNodeInput[];
  links: NativeLayoutLinkInput[];
  iterations?: number;
  charge_strength?: number;
  link_distance?: number;
  gravity?: number;
}

export interface NativeGraphLayoutResponse {
  positions: Array<{ id: string; x: number; y: number }>;
  iterations: number;
}

export interface NativeCanvasSummary {
  total_elements: number;
  active_elements: number;
  deleted_elements: number;
  invalid_entries: number;
  text_snippets: string[];
  linked_targets: string[];
  bounds: {
    min_x: number;
    min_y: number;
    max_x: number;
    max_y: number;
    width: number;
    height: number;
  } | null;
}

export function isComputeNativeAvailable(): boolean {
  return isTauriRuntime();
}

export async function graphLayoutBarnesHut(
  req: NativeGraphLayoutRequest,
): Promise<NativeGraphLayoutResponse> {
  return invoke<NativeGraphLayoutResponse>("graph_layout_barnes_hut", { req });
}

export interface NativeMarkdownHeading {
  level: number;
  text: string;
  line: number;
}

export interface NativeMarkdownAnalysis {
  word_count: number;
  char_count: number;
  line_count: number;
  reading_minutes: number;
  tasks_total: number;
  tasks_done: number;
  code_blocks: number;
  headings: NativeMarkdownHeading[];
  tags: string[];
  frontmatter: Record<string, string>;
}

export interface NativeAssetStoreResult {
  rel_path: string;
  hash: string;
  size: number;
  deduplicated: boolean;
}

export async function canvasExtractSummary(raw: string): Promise<NativeCanvasSummary> {
  return invoke<NativeCanvasSummary>("canvas_extract_summary", { raw });
}

export async function markdownAnalyzeNative(raw: string): Promise<NativeMarkdownAnalysis> {
  return invoke<NativeMarkdownAnalysis>("markdown_analyze_native", { raw });
}

export async function assetStoreDedupNative(
  root: string,
  bytes: Uint8Array,
  extension: string,
): Promise<NativeAssetStoreResult> {
  return invoke<NativeAssetStoreResult>("asset_store_dedup_native", {
    root,
    bytes: Array.from(bytes),
    extension,
  });
}

/**
 * Uses Rust `canvas_extract_summary` when running on desktop and returns `null`
 * otherwise so callers fall back cleanly to lightweight JS parsing.
 */
export async function tryExtractCanvasSummaryNative(
  raw: string,
): Promise<NativeCanvasSummary | null> {
  if (!isComputeNativeAvailable()) return null;
  try {
    return await canvasExtractSummary(raw);
  } catch {
    return null;
  }
}

/**
 * Uses Rust `markdown_analyze_native` when running on desktop and returns `null`
 * otherwise so callers fall back cleanly to JS analysis.
 */
export async function tryAnalyzeMarkdownNative(
  raw: string,
): Promise<NativeMarkdownAnalysis | null> {
  if (!isComputeNativeAvailable()) return null;
  try {
    return await markdownAnalyzeNative(raw);
  } catch {
    return null;
  }
}
