/**
 * GitHub-style line/word diff used by the local encrypted version history.
 *
 * Uses common prefix/suffix trimming, Patience-style unique-line anchor splitting
 * (O(K log K) LIS) for large files, and compact-trace Myers diff per gap so
 * files of any length show every single diff line without truncation.
 */

export type DiffLineType = "equal" | "add" | "remove";

export interface DiffWordSegment {
  type: "equal" | "add" | "remove";
  text: string;
}

export interface DiffLine {
  type: DiffLineType;
  text: string;
  oldLine: number | null;
  newLine: number | null;
  /** Present on modified lines to highlight the exact words that changed. */
  wordSegments?: DiffWordSegment[];
}

export interface DiffHunk {
  header: string;
  lines: DiffLine[];
}

export interface TextDiffResult {
  hunks: DiffHunk[];
  lines: DiffLine[];
  additions: number;
  deletions: number;
  truncated: boolean;
}

const MYERS_MAX_COMBINED_LINES = 2000;
const MYERS_MAX_EDIT_DISTANCE = 600;
const MAX_WORD_TOKENS = 300;
const HUNK_CONTEXT = 3;

type RawOp = "equal" | "delete" | "insert";

function backtrackMyers(trace: Int32Array[], n: number, m: number): RawOp[] {
  const ops: RawOp[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    const v = trace[d];
    const k = x - y;
    const readV = (diag: number) => v[diag + d];
    const prevK =
      k === -d || (k !== d && readV(k - 1) < readV(k + 1)) ? k + 1 : k - 1;
    const prevX = d === 0 ? 0 : readV(prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      ops.push("equal");
      x--;
      y--;
    }
    if (d > 0) {
      if (x === prevX) {
        ops.push("insert");
        y--;
      } else {
        ops.push("delete");
        x--;
      }
    }
  }
  return ops.reverse();
}

/**
 * Exact Myers diff storing only the active diagonal band `[-d, d]` per step,
 * cutting memory dramatically compared to copying the full diagonal vector.
 */
function myersDiff(a: string[], b: string[], maxEdits: number): RawOp[] | null {
  const n = a.length;
  const m = b.length;
  if (n === 0) return Array<RawOp>(m).fill("insert");
  if (m === 0) return Array<RawOp>(n).fill("delete");

  const limit = Math.min(n + m, maxEdits);
  const offset = limit + 1;
  const v = new Int32Array(2 * limit + 3);
  const trace: Int32Array[] = [];

  for (let d = 0; d <= limit; d++) {
    // Store only diagonals [-d, d] needed to backtrack step d.
    trace.push(v.slice(offset - d, offset + d + 1));
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
        x = v[offset + k + 1];
      } else {
        x = v[offset + k - 1] + 1;
      }
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        return backtrackMyers(trace, n, m);
      }
    }
  }
  return null;
}

/**
 * Finds Patience-style anchor pairs: lines that appear exactly once in both
 * slices, ordered by Longest Increasing Subsequence of their positions in `b`.
 */
function findUniqueAnchors(
  a: string[],
  aStart: number,
  aEnd: number,
  b: string[],
  bStart: number,
  bEnd: number,
): Array<[number, number]> {
  const countsA = new Map<string, number>();
  for (let i = aStart; i < aEnd; i++) {
    const line = a[i];
    const prev = countsA.get(line);
    if (prev === undefined) countsA.set(line, i);
    else if (prev >= 0) countsA.set(line, -1); // duplicate
  }

  const countsB = new Map<string, number>();
  for (let j = bStart; j < bEnd; j++) {
    const line = b[j];
    const prev = countsB.get(line);
    if (prev === undefined) countsB.set(line, j);
    else if (prev >= 0) countsB.set(line, -1); // duplicate
  }

  const matches: Array<[number, number]> = [];
  for (let i = aStart; i < aEnd; i++) {
    const posA = countsA.get(a[i]);
    if (posA === undefined || posA < 0) continue;
    const posB = countsB.get(a[i]);
    if (posB === undefined || posB < 0) continue;
    matches.push([posA, posB]);
  }
  if (matches.length <= 1) return matches;

  // O(K log K) LIS on match[i][1] (index in b)
  const tails: number[] = [];
  const prevIdx = new Int32Array(matches.length).fill(-1);

  for (let i = 0; i < matches.length; i++) {
    const val = matches[i][1];
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (matches[tails[mid]][1] < val) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prevIdx[i] = tails[lo - 1];
    if (lo === tails.length) tails.push(i);
    else tails[lo] = i;
  }

  const lis: Array<[number, number]> = [];
  let curr = tails[tails.length - 1];
  while (curr >= 0) {
    lis.push(matches[curr]);
    curr = prevIdx[curr];
  }
  return lis.reverse();
}

/**
 * Fallback anchor matcher for large slices with only repeated lines: finds
 * matching lines by rarest occurrence first and picks a monotonic chain.
 */
function findLowFreqAnchor(
  a: string[],
  aStart: number,
  aEnd: number,
  b: string[],
  bStart: number,
  bEnd: number,
): [number, number] | null {
  const bPositions = new Map<string, number[]>();
  for (let j = bStart; j < bEnd; j++) {
    const line = b[j];
    const list = bPositions.get(line);
    if (!list) bPositions.set(line, [j]);
    else if (list.length < 16) list.push(j);
  }

  let bestA = -1;
  let bestB = -1;
  let bestFreq = Infinity;
  const aLen = aEnd - aStart;
  const step = aLen > 4000 ? Math.floor(aLen / 2000) : 1;

  for (let i = aStart; i < aEnd; i += step) {
    const list = bPositions.get(a[i]);
    if (!list) continue;
    if (list.length < bestFreq) {
      // Pick the occurrence in `b` whose relative position best matches `a`.
      const rel = (i - aStart) / Math.max(1, aLen);
      const targetB = bStart + rel * (bEnd - bStart);
      let closestB = list[0];
      let closestDist = Math.abs(closestB - targetB);
      for (let k = 1; k < list.length; k++) {
        const dist = Math.abs(list[k] - targetB);
        if (dist < closestDist) {
          closestDist = dist;
          closestB = list[k];
        }
      }
      bestFreq = list.length;
      bestA = i;
      bestB = closestB;
      if (bestFreq === 1) break;
    }
  }

  return bestA >= 0 ? [bestA, bestB] : null;
}

/**
 * Iterative divide-and-conquer diff that preserves 100% of lines from both
 * sides (never drops or truncates content regardless of file length).
 */
function diffSliceInto(
  a: string[],
  b: string[],
  startA: number,
  endA: number,
  startB: number,
  endB: number,
  out: RawOp[],
): void {
  const stack: Array<[number, number, number, number]> = [[startA, endA, startB, endB]];

  while (stack.length > 0) {
    let [a0, a1, b0, b1] = stack.pop()!;

    // Trim common prefix
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) {
      out.push("equal");
      a0++;
      b0++;
    }

    // Trim common suffix (emitted after the inner diff)
    let suffixCount = 0;
    while (a1 > a0 && b1 > b0 && a[a1 - 1] === b[b1 - 1]) {
      suffixCount++;
      a1--;
      b1--;
    }

    const pushSuffix = () => {
      for (let s = 0; s < suffixCount; s++) out.push("equal");
    };

    if (a0 === a1) {
      for (let j = b0; j < b1; j++) out.push("insert");
      pushSuffix();
      continue;
    }
    if (b0 === b1) {
      for (let i = a0; i < a1; i++) out.push("delete");
      pushSuffix();
      continue;
    }

    const n = a1 - a0;
    const m = b1 - b0;

    // Small gap: run exact Myers diff
    if (n + m <= MYERS_MAX_COMBINED_LINES) {
      const ops = myersDiff(a.slice(a0, a1), b.slice(b0, b1), MYERS_MAX_EDIT_DISTANCE);
      if (ops) {
        for (const op of ops) out.push(op);
        pushSuffix();
        continue;
      }
    }

    // Large gap: split along unique Patience anchors
    const anchors = findUniqueAnchors(a, a0, a1, b, b0, b1);
    if (anchors.length > 0) {
      // Push sub-ranges in reverse order so the stack processes them left-to-right.
      const segments: Array<{
        kind: "gap" | "eq";
        ga0: number;
        ga1: number;
        gb0: number;
        gb1: number;
      }> = [];
      let curA = a0;
      let curB = b0;
      for (const [ancA, ancB] of anchors) {
        if (curA < ancA || curB < ancB) {
          segments.push({ kind: "gap", ga0: curA, ga1: ancA, gb0: curB, gb1: ancB });
        }
        segments.push({ kind: "eq", ga0: ancA, ga1: ancA + 1, gb0: ancB, gb1: ancB + 1 });
        curA = ancA + 1;
        curB = ancB + 1;
      }
      if (curA < a1 || curB < b1) {
        segments.push({ kind: "gap", ga0: curA, ga1: a1, gb0: curB, gb1: b1 });
      }
      if (suffixCount > 0) {
        segments.push({
          kind: "eq",
          ga0: a1,
          ga1: a1 + suffixCount,
          gb0: b1,
          gb1: b1 + suffixCount,
        });
      }
      for (let s = segments.length - 1; s >= 0; s--) {
        const seg = segments[s];
        stack.push([seg.ga0, seg.ga1, seg.gb0, seg.gb1]);
      }
      continue;
    }

    // Secondary anchor for large slices with only repeated lines
    if (n + m > MYERS_MAX_COMBINED_LINES) {
      const anchor = findLowFreqAnchor(a, a0, a1, b, b0, b1);
      if (anchor) {
        const [ancA, ancB] = anchor;
        if (suffixCount > 0) stack.push([a1, a1 + suffixCount, b1, b1 + suffixCount]);
        if (ancA + 1 < a1 || ancB + 1 < b1) stack.push([ancA + 1, a1, ancB + 1, b1]);
        stack.push([ancA, ancA + 1, ancB, ancB + 1]);
        if (a0 < ancA || b0 < ancB) stack.push([a0, ancA, b0, ancB]);
        continue;
      }
    }

    // Final exact fallback: include every deleted and inserted line (zero truncation)
    for (let i = a0; i < a1; i++) out.push("delete");
    for (let j = b0; j < b1; j++) out.push("insert");
    pushSuffix();
  }
}

function diffRawLines(before: string[], after: string[]): { ops: RawOp[]; truncated: boolean } {
  const ops: RawOp[] = [];
  diffSliceInto(before, after, 0, before.length, 0, after.length, ops);
  return { ops, truncated: false };
}

function tokenizeLine(line: string): string[] {
  return line.match(/\s+|[A-Za-z0-9_]+|[^\sA-Za-z0-9_]/g) ?? [];
}

function wordSegments(
  before: string,
  after: string,
  type: "add" | "remove",
): DiffWordSegment[] | undefined {
  const a = tokenizeLine(before);
  const b = tokenizeLine(after);
  if (a.length > MAX_WORD_TOKENS || b.length > MAX_WORD_TOKENS) return undefined;
  if (a.join("") === b.join("")) return undefined;

  const n = a.length;
  const m = b.length;
  const table: number[][] = Array.from({ length: n + 1 }, () =>
    Array.from({ length: m + 1 }, () => 0),
  );
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i][j] =
        a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }

  const wanted: "add" | "remove" = type;
  const segments: DiffWordSegment[] = [];
  let i = 0;
  let j = 0;
  const push = (segType: DiffWordSegment["type"], text: string) => {
    const last = segments[segments.length - 1];
    if (last && last.type === segType) last.text += text;
    else segments.push({ type: segType, text });
  };

  while (i < n && j < m) {
    if (a[i] === b[j]) {
      push("equal", b[j]);
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      if (wanted === "remove") push("remove", a[i]);
      i++;
    } else {
      if (wanted === "add") push("add", b[j]);
      j++;
    }
  }
  while (i < n) {
    if (wanted === "remove") push("remove", a[i]);
    i++;
  }
  while (j < m) {
    if (wanted === "add") push("add", b[j]);
    j++;
  }
  return segments.length > 0 ? segments : undefined;
}

function withWordHighlights(lines: DiffLine[]): DiffLine[] {
  let i = 0;
  while (i < lines.length) {
    if (lines[i].type !== "remove") {
      i++;
      continue;
    }
    const delStart = i;
    while (i < lines.length && lines[i].type === "remove") i++;
    const delEnd = i;
    const addStart = i;
    while (i < lines.length && lines[i].type === "add") i++;
    const addEnd = i;
    if (addEnd === addStart) continue;

    const pairs = Math.min(delEnd - delStart, addEnd - addStart);
    for (let p = 0; p < pairs; p++) {
      const removed = lines[delStart + p];
      const added = lines[addStart + p];
      removed.wordSegments = wordSegments(removed.text, added.text, "remove");
      added.wordSegments = wordSegments(removed.text, added.text, "add");
    }
  }
  return lines;
}

function buildHunks(lines: DiffLine[], context = HUNK_CONTEXT): DiffHunk[] {
  const changes: number[] = [];
  lines.forEach((line, idx) => {
    if (line.type !== "equal") changes.push(idx);
  });
  if (changes.length === 0) return [];

  const ranges: Array<{ start: number; end: number }> = [];
  for (const idx of changes) {
    const start = Math.max(0, idx - context);
    const end = Math.min(lines.length - 1, idx + context);
    const last = ranges[ranges.length - 1];
    if (last && start <= last.end + 1) last.end = Math.max(last.end, end);
    else ranges.push({ start, end });
  }

  return ranges.map(({ start, end }) => {
    const hunkLines = lines.slice(start, end + 1);
    const oldLines = hunkLines.filter((l) => l.oldLine !== null);
    const newLines = hunkLines.filter((l) => l.newLine !== null);
    const oldStart = oldLines[0]?.oldLine ?? 0;
    const newStart = newLines[0]?.newLine ?? 0;
    const oldCount = oldLines.length;
    const newCount = newLines.length;
    const range = (startLine: number, count: number) =>
      `${startLine}${count === 1 ? "" : `,${count}`}`;
    return {
      header: `@@ -${range(oldStart, oldCount)} +${range(newStart, newCount)} @@`,
      lines: hunkLines,
    };
  });
}

/**
 * Computes a full, non-truncated GitHub-style diff from `before` (base) to `after` (selected).
 */
export function computeTextDiff(before: string, after: string): TextDiffResult {
  const beforeArr = before.replace(/\r\n/g, "\n").split("\n");
  const afterArr = after.replace(/\r\n/g, "\n").split("\n");
  const { ops, truncated } = diffRawLines(beforeArr, afterArr);
  let oldLine = 1;
  let newLine = 1;
  let additions = 0;
  let deletions = 0;

  const lines: DiffLine[] = ops.map((op) => {
    if (op === "equal") {
      return { type: "equal", text: "", oldLine: oldLine++, newLine: newLine++ };
    }
    if (op === "delete") {
      deletions++;
      return { type: "remove", text: "", oldLine: oldLine++, newLine: null };
    }
    additions++;
    return { type: "add", text: "", oldLine: null, newLine: newLine++ };
  });

  // Pair line texts back to the original arrays by walking the ops once.
  let a = 0;
  let b = 0;
  for (const line of lines) {
    if (line.type === "remove") line.text = beforeArr[a++] ?? "";
    else if (line.type === "add") line.text = afterArr[b++] ?? "";
    else {
      line.text = beforeArr[a] ?? "";
      a++;
      b++;
    }
  }

  withWordHighlights(lines);
  return {
    hunks: buildHunks(lines),
    lines,
    additions,
    deletions,
    truncated,
  };
}
