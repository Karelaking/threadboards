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

export async function canvasExtractSummary(raw: string): Promise<NativeCanvasSummary> {
  return invoke<NativeCanvasSummary>("canvas_extract_summary", { raw });
}
