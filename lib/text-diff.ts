/**
 * GitHub-style line/word diff used by the local encrypted version history.
 *
 * Computes a Myers line diff with hunk grouping (unified diff `@@ ... @@`
 * headers) and intra-line word highlights for modified lines.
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

const MAX_DIFF_LINES = 1500;
const MAX_EDIT_DISTANCE = 4000;
const MAX_WORD_TOKENS = 300;
const HUNK_CONTEXT = 3;

type RawOp = "equal" | "delete" | "insert";

function backtrackMyers(trace: Int32Array[], offset: number, n: number, m: number): RawOp[] {
  const ops: RawOp[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    const v = trace[d];
    const k = x - y;
    const prevK = k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1]) ? k + 1 : k - 1;
    const prevX = v[offset + prevK];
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

function myersDiff(a: string[], b: string[], maxEdits: number): RawOp[] | null {
  const n = a.length;
  const m = b.length;
  const max = n + m;
  const limit = Math.min(max, maxEdits);
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  v[offset + 1] = 0;
  const trace: Int32Array[] = [];

  for (let d = 0; d <= limit; d++) {
    trace.push(v.slice());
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
      if (x >= n && y >= m) return backtrackMyers(trace, offset, n, m);
    }
  }
  return null;
}

function diffRawLines(before: string[], after: string[]): { ops: RawOp[]; truncated: boolean } {
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix++;
  }

  const midA = before.slice(prefix, before.length - suffix);
  const midB = after.slice(prefix, after.length - suffix);
  const truncated =
    before.length > MAX_DIFF_LINES ||
    after.length > MAX_DIFF_LINES ||
    midA.length + midB.length > 2 * MAX_DIFF_LINES;

  const cappedA = midA.slice(0, MAX_DIFF_LINES);
  const cappedB = midB.slice(0, MAX_DIFF_LINES);
  const ops = myersDiff(cappedA, cappedB, MAX_EDIT_DISTANCE);
  if (!ops) {
    const fallback: RawOp[] = [
      ...Array.from(cappedA, (): RawOp => "delete"),
      ...Array.from(cappedB, (): RawOp => "insert"),
    ];
    return {
      ops: [
        ...Array<RawOp>(prefix).fill("equal"),
        ...fallback,
        ...Array<RawOp>(suffix).fill("equal"),
      ],
      truncated: true,
    };
  }

  // Re-attach any middle lines that exceeded the per-side cap as a clear fallback tail.
  const tail: RawOp[] = [
    ...midA.slice(MAX_DIFF_LINES).map((): RawOp => "delete"),
    ...midB.slice(MAX_DIFF_LINES).map((): RawOp => "insert"),
  ];
  return {
    ops: [
      ...Array<RawOp>(prefix).fill("equal"),
      ...ops,
      ...tail,
      ...Array<RawOp>(suffix).fill("equal"),
    ],
    truncated,
  };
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
 * Computes a GitHub-style diff from `before` (base) to `after` (selected).
 */
export function computeTextDiff(before: string, after: string): TextDiffResult {
  const { ops, truncated } = diffRawLines(before.split("\n"), after.split("\n"));
  let oldLine = 1;
  let newLine = 1;
  let additions = 0;
  let deletions = 0;

  const lines: DiffLine[] = ops.map((op) => {
    if (op === "equal") {
      const line: DiffLine = { type: "equal", text: "", oldLine: oldLine++, newLine: newLine++ };
      return line;
    }
    if (op === "delete") {
      deletions++;
      return { type: "remove", text: "", oldLine: oldLine++, newLine: null };
    }
    additions++;
    return { type: "add", text: "", oldLine: null, newLine: newLine++ };
  });

  // Pair line texts back to the original arrays by walking the ops once.
  const beforeArr = before.split("\n");
  const afterArr = after.split("\n");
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
