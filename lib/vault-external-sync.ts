/**
 * Obsidian-style external file reconciliation shared by desktop (Tauri), browser
 * (File System Access API), and mobile (Android SAF / native app vault).
 *
 * A baseline is the disk state Threadboard last loaded or wrote. Comparing the
 * live disk state against that baseline tells us whether another editor changed
 * the file, without relying on platform-specific file watchers or hash formats.
 */

export interface DiskFileState {
  content: string;
  lastModified: number;
  size: number;
  /** BLAKE3 hex when read through the native Rust bridge; optional elsewhere. */
  hash?: string;
}

export interface ExternalConflict {
  path: string;
  /** Last disk state Threadboard knew about before the external edit. */
  baseline: DiskFileState | null;
  /** In-memory Threadboard draft that could not be saved safely. */
  localContent: string;
  /** Actual disk content written by the external editor. */
  external: DiskFileState;
}

export interface CheckedWriteConflict {
  status: "conflict";
  current: DiskFileState;
  config: null;
  savedState: null;
}

export interface CheckedWriteSuccess {
  status: "saved" | "cache-only";
  config: unknown;
  savedState: DiskFileState | null;
}

export type CheckedWriteOutcome = CheckedWriteSuccess | CheckedWriteConflict;

const baselinesByVault = new Map<string, Map<string, DiskFileState>>();
const pausedPathsByVault = new Map<string, Set<string>>();

function vaultMap<T>(store: Map<string, T>, vaultId: string): T {
  let map = store.get(vaultId);
  if (!map) {
    map = new Map<string, DiskFileState>() as unknown as T;
    store.set(vaultId, map);
  }
  return map;
}

export function setExternalSyncBaseline(
  vaultId: string,
  relPath: string,
  state: DiskFileState | null,
): void {
  const map = vaultMap(baselinesByVault, vaultId) as Map<string, DiskFileState>;
  if (state) {
    map.set(relPath, state);
  } else {
    map.delete(relPath);
  }
}

export function getExternalSyncBaseline(vaultId: string, relPath: string): DiskFileState | null {
  return (baselinesByVault.get(vaultId)?.get(relPath) ?? null) as DiskFileState | null;
}

export function deleteExternalSyncBaseline(vaultId: string, relPath: string): void {
  baselinesByVault.get(vaultId)?.delete(relPath);
}

export function clearExternalSyncState(vaultId?: string): void {
  if (vaultId) {
    baselinesByVault.delete(vaultId);
    pausedPathsByVault.delete(vaultId);
    return;
  }
  baselinesByVault.clear();
  pausedPathsByVault.clear();
}

/** Pause autosave for a path while a conflict awaits the user's decision. */
export function pauseExternalSyncPath(vaultId: string, relPath: string): void {
  (vaultMap(pausedPathsByVault, vaultId) as Set<string>).add(relPath);
}

export function resumeExternalSyncPath(vaultId: string, relPath: string): void {
  pausedPathsByVault.get(vaultId)?.delete(relPath);
}

export function isExternalSyncPaused(vaultId: string, relPath: string): boolean {
  return pausedPathsByVault.get(vaultId)?.has(relPath) ?? false;
}

/**
 * Detects a real external edit. Metadata-only touches (same content, new mtime)
 * are ignored so an external editor saving identical bytes does not cause a
 * false conflict.
 */
export function hasExternalDiskChange(
  current: DiskFileState,
  baseline: DiskFileState | null,
): boolean {
  if (!baseline) return true;
  if (current.hash && baseline.hash) return current.hash !== baseline.hash;
  if (current.content === baseline.content) return false;
  return (
    current.lastModified !== baseline.lastModified ||
    current.size !== baseline.size ||
    current.content !== baseline.content
  );
}

export interface ThreeWayMergeResult {
  content: string;
  conflictCount: number;
  /** True when every change merged cleanly with no conflict markers. */
  clean: boolean;
}

interface LineEdit {
  baseStart: number;
  baseEnd: number;
  replacement: string[];
}

const CONFLICT_START = "<<<<<<< THREADBOARD (your edits)";
const CONFLICT_MIDDLE = "=======";
const CONFLICT_END = ">>>>>>> EXTERNAL (changed on disk)";

function splitLines(text: string): { lines: string[]; trailingNewline: boolean } {
  const normalized = text.replace(/\r\n/g, "\n");
  const trailingNewline = normalized.endsWith("\n");
  const trimmed = trailingNewline ? normalized.slice(0, -1) : normalized;
  return {
    lines: trimmed.length === 0 ? [] : trimmed.split("\n"),
    trailingNewline,
  };
}

function computeLineEdits(base: string[], target: string[]): LineEdit[] {
  const n = base.length;
  const m = target.length;
  // Guard against pathological memory use on very large notes.
  if (n * m > 4_000_000) {
    return [{ baseStart: 0, baseEnd: n, replacement: target }];
  }

  const lcs: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] =
        base[i] === target[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }

  const edits: LineEdit[] = [];
  let i = 0;
  let j = 0;
  let pending: LineEdit | null = null;

  const flush = () => {
    if (pending) {
      edits.push(pending);
      pending = null;
    }
  };

  while (i < n && j < m) {
    if (base[i] === target[j]) {
      flush();
      i++;
      j++;
      continue;
    }
    if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      if (!pending) pending = { baseStart: i, baseEnd: i, replacement: [] };
      pending.baseEnd = i + 1;
      i++;
    } else {
      if (!pending) pending = { baseStart: i, baseEnd: i, replacement: [] };
      pending.replacement.push(target[j]);
      j++;
    }
  }
  while (i < n) {
    if (!pending) pending = { baseStart: i, baseEnd: i, replacement: [] };
    pending.baseEnd = i + 1;
    i++;
  }
  while (j < m) {
    if (!pending) pending = { baseStart: i, baseEnd: i, replacement: [] };
    pending.replacement.push(target[j]);
    j++;
  }
  flush();
  return edits;
}

/**
 * Line-level 3-way merge of a common ancestor with Threadboard's draft and the
 * external editor's disk content. Non-overlapping edits from both sides are
 * combined; overlapping edits produce standard conflict markers that the user
 * can resolve in the merge editor.
 */
export function mergeThreeWay(
  baseText: string,
  localText: string,
  externalText: string,
): ThreeWayMergeResult {
  if (!baseText) {
    if (localText === externalText) {
      return { content: localText, conflictCount: 0, clean: true };
    }
    return {
      content: [
        CONFLICT_START,
        ...splitLines(localText).lines,
        CONFLICT_MIDDLE,
        ...splitLines(externalText).lines,
        CONFLICT_END,
      ].join("\n"),
      conflictCount: 1,
      clean: false,
    };
  }

  const base = splitLines(baseText);
  const localSide = splitLines(localText);
  const externalSide = splitLines(externalText);
  const localEdits = computeLineEdits(base.lines, localSide.lines);
  const externalEdits = computeLineEdits(base.lines, externalSide.lines);

  const output: string[] = [];
  let a = 0;
  let b = 0;
  let cursor = 0;
  let conflictCount = 0;

  const appendBaseRange = (end: number) => {
    while (cursor < end && cursor < base.lines.length) {
      output.push(base.lines[cursor++]);
    }
  };

  while (a < localEdits.length || b < externalEdits.length) {
    const left = localEdits[a];
    const right = externalEdits[b];
    const pickLeft =
      right === undefined || (left !== undefined && left.baseStart <= right.baseStart);
    const first = pickLeft ? left : right;
    const second = pickLeft ? right : left;

    if (!first) break;
    const overlaps =
      second !== undefined &&
      Math.max(first.baseStart, second.baseStart) < Math.min(first.baseEnd, second.baseEnd);

    if (!overlaps && (!second || first.baseEnd <= second.baseStart)) {
      appendBaseRange(first.baseStart);
      output.push(...first.replacement);
      cursor = Math.max(cursor, first.baseEnd);
      if (pickLeft) a++;
      else b++;
      continue;
    }

    // Overlapping or same-position edits from both sides.
    const start = Math.min(first.baseStart, second?.baseStart ?? first.baseStart);
    const end = Math.max(first.baseEnd, second?.baseEnd ?? first.baseEnd);
    appendBaseRange(start);
    const leftReplacement = pickLeft ? first.replacement : (second?.replacement ?? []);
    const rightReplacement = pickLeft ? (second?.replacement ?? []) : first.replacement;
    if (leftReplacement.join("\n") === rightReplacement.join("\n")) {
      output.push(...leftReplacement);
    } else {
      output.push(
        CONFLICT_START,
        ...leftReplacement,
        CONFLICT_MIDDLE,
        ...rightReplacement,
        CONFLICT_END,
      );
      conflictCount++;
    }
    cursor = Math.max(cursor, end);
    if (pickLeft) {
      a++;
      if (second && second.baseEnd <= end) b++;
    } else {
      b++;
      if (first && first.baseEnd <= end) a++;
    }
  }
  appendBaseRange(base.lines.length);

  const trailingNewline = localSide.trailingNewline || externalSide.trailingNewline;
  const content = output.join("\n") + (trailingNewline && output.length > 0 ? "\n" : "");
  return { content, conflictCount, clean: conflictCount === 0 };
}
