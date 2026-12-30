import { invoke } from "@tauri-apps/api/core";

import { isTauriRuntime } from "@/lib/platform";
import type { DiffLine as TextDiffLine, TextDiffResult } from "@/lib/text-diff";

export type TvcsTrigger = "auto" | "manual" | "restore" | "undo";

export type TvcsFileChange =
  | { type: "added"; path: string; hash: string; size: number }
  | { type: "modified"; path: string; old_hash: string; new_hash: string; size: number }
  | { type: "deleted"; path: string; old_hash: string }
  | { type: "renamed"; from: string; to: string; hash: string; size: number };

export interface TvcsSnapshotRecord {
  id: string;
  parent: string | null;
  timestamp_ms: number;
  trigger: TvcsTrigger;
  label?: string;
  tree_hash: string;
  file_count: number;
  total_bytes: number;
  changes: TvcsFileChange[];
}

export interface TvcsFileVersionEntry {
  snapshot_id: string;
  path: string;
  blob_hash: string;
  timestamp_ms: number;
  size: number;
  trigger: TvcsTrigger;
  label?: string;
  renamed_from: string | null;
}

export interface TvcsDiffWordSegment {
  kind: "equal" | "add" | "remove";
  text: string;
}

export interface TvcsDiffLine {
  kind: "equal" | "add" | "remove";
  text: string;
  old_line: number | null;
  new_line: number | null;
  word_segments?: TvcsDiffWordSegment[];
}

export interface TvcsDiffHunk {
  header: string;
  lines: TvcsDiffLine[];
}

export interface TvcsDiffResult {
  hunks: TvcsDiffHunk[];
  additions: number;
  deletions: number;
  truncated: boolean;
}

export interface TvcsGcReport {
  kept_snapshots: number;
  pruned_snapshots: number;
  deleted_objects: number;
  reclaimed_bytes: number;
}

export interface TvcsStats {
  snapshots: number;
  objects: number;
  stored_bytes: number;
  latest_files: number;
  latest_raw_bytes: number;
  encrypted: boolean;
}

export interface TvcsVerifyReport {
  total_snapshots: number;
  checked_objects: number;
  missing_objects: string[];
  corrupt_objects: string[];
  healthy: boolean;
}

export function isTvcsNativeAvailable(): boolean {
  return isTauriRuntime();
}

export async function tvcsCapture(
  root: string,
  options?: { label?: string; manual?: boolean; encrypt?: boolean },
): Promise<TvcsSnapshotRecord | null> {
  return invoke<TvcsSnapshotRecord | null>("tvcs_capture", {
    root,
    label: options?.label ?? null,
    manual: options?.manual ?? false,
    encrypt: options?.encrypt ?? true,
  });
}

export async function tvcsCaptureFile(
  root: string,
  relPath: string,
  options?: { label?: string; manual?: boolean; encrypt?: boolean },
): Promise<TvcsSnapshotRecord | null> {
  return invoke<TvcsSnapshotRecord | null>("tvcs_capture_file", {
    root,
    relPath,
    label: options?.label ?? null,
    manual: options?.manual ?? false,
    encrypt: options?.encrypt ?? true,
  });
}

export async function tvcsHistory(
  root: string,
  limit = 50,
  encrypt = true,
): Promise<TvcsSnapshotRecord[]> {
  return invoke<TvcsSnapshotRecord[]>("tvcs_history", { root, limit, encrypt });
}

export async function tvcsFileHistory(
  root: string,
  relPath: string,
  limit = 50,
  encrypt = true,
): Promise<TvcsFileVersionEntry[]> {
  return invoke<TvcsFileVersionEntry[]>("tvcs_file_history", { root, relPath, limit, encrypt });
}

export async function tvcsReadBlob(root: string, hash: string, encrypt = true): Promise<string> {
  return invoke<string>("tvcs_read_blob", { root, hash, encrypt });
}

export async function tvcsDiffBlobs(
  root: string,
  oldHash: string,
  newHash: string,
  encrypt = true,
): Promise<TvcsDiffResult> {
  return invoke<TvcsDiffResult>("tvcs_diff_blobs", { root, oldHash, newHash, encrypt });
}

export async function tvcsDiffTexts(before: string, after: string): Promise<TvcsDiffResult> {
  return invoke<TvcsDiffResult>("tvcs_diff_texts", { before, after });
}

/** Converts a Rust `TvcsDiffResult` into the UI's `TextDiffResult` shape. */
export function convertTvcsDiffToTextDiff(result: TvcsDiffResult): TextDiffResult {
  const hunks = result.hunks.map((hunk) => ({
    header: hunk.header,
    lines: hunk.lines.map(
      (line): TextDiffLine => ({
        type: line.kind,
        text: line.text,
        oldLine: line.old_line,
        newLine: line.new_line,
        ...(line.word_segments
          ? {
              wordSegments: line.word_segments.map((seg) => ({
                type: seg.kind,
                text: seg.text,
              })),
            }
          : {}),
      }),
    ),
  }));
  return {
    hunks,
    lines: hunks.flatMap((h) => h.lines),
    additions: result.additions,
    deletions: result.deletions,
    truncated: result.truncated,
  };
}

export async function tvcsRestoreFile(
  root: string,
  relPath: string,
  blobHash: string,
  encrypt = true,
): Promise<void> {
  await invoke("tvcs_restore_file", { root, relPath, blobHash, encrypt });
}

export async function tvcsRestoreSnapshot(
  root: string,
  snapshotId: string,
  encrypt = true,
): Promise<TvcsSnapshotRecord> {
  return invoke<TvcsSnapshotRecord>("tvcs_restore_snapshot", { root, snapshotId, encrypt });
}

export async function tvcsUndo(root: string, encrypt = true): Promise<TvcsSnapshotRecord> {
  return invoke<TvcsSnapshotRecord>("tvcs_undo", { root, encrypt });
}

export async function tvcsGc(
  root: string,
  options?: { keepDays?: number; maxSnapshots?: number; encrypt?: boolean },
): Promise<TvcsGcReport> {
  return invoke<TvcsGcReport>("tvcs_gc", {
    root,
    keepDays: options?.keepDays ?? 7,
    maxSnapshots: options?.maxSnapshots ?? 200,
    encrypt: options?.encrypt ?? true,
  });
}

export async function tvcsStats(root: string, encrypt = true): Promise<TvcsStats> {
  return invoke<TvcsStats>("tvcs_stats", { root, encrypt });
}

export async function tvcsVerify(root: string, encrypt = true): Promise<TvcsVerifyReport> {
  return invoke<TvcsVerifyReport>("tvcs_verify", { root, encrypt });
}
