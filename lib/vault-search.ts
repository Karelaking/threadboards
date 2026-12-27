import { isCanvasFilePath } from "@/lib/modus-canvas";
import { isDatabaseFilePath } from "@/lib/modus-db";
import { safeJsonParseObject } from "@/lib/utils";

const MAX_STRUCTURED_JSON_CHARS = 25 * 1024 * 1024;
const FRONTMATTER_BLOCK_RE = /^---\s*\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const CANVAS_BLOCK_RE =
  /```(?:modus-excalidraw|excalidraw-json|excalidraw)\s*\r?\n([\s\S]*?)\r?\n```/gi;
const DB_BLOCK_RE = /```modus-db\s*\r?\n([\s\S]*?)\r?\n```/gi;
const CHART_BLOCK_RE = /```modus-chart\s*\r?\n([\s\S]*?)\r?\n```/gi;
const CALENDAR_BLOCK_RE = /```modus-calendar\s*\r?\n([\s\S]*?)\r?\n```/gi;
const BOOKMARK_BLOCK_RE = /```modus-bookmark\s*\r?\n([\s\S]*?)\r?\n```/gi;
const CODE_FENCE_RE = /```([a-z0-9_+-]*)\s*\r?\n([\s\S]*?)\r?\n```/gi;
const INLINE_DATA_IMAGE_RE = /!\[([^\]]*)\]\(data:[^)]*\)/gi;
const MARKDOWN_IMAGE_RE = /!\[([^\]]*)\]\([^)]*\)/g;
const HTML_TAG_RE = /<\/?[a-z][a-z0-9-]*(?:\s[^<>]{0,200})?\/?>/gi;
const TABLE_SEPARATOR_ROW_RE = /^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?\s*$/;
const CALLOUT_PREFIX_RE =
  /^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION|INFO|TODO|ABSTRACT|SUMMARY|SUCCESS|CHECK|DONE|QUESTION|HELP|FAQ|FAILURE|FAIL|MISSING|DANGER|ERROR|BUG|EXAMPLE|QUOTE|CITE)\]\s*(.*)$/i;
const TASK_PREFIX_RE = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/;
const BULLET_PREFIX_RE = /^\s*[-*+]\s+(.*)$/;
const ORDERED_PREFIX_RE = /^\s*\d+\.\s+(.*)$/;
const HEADING_PREFIX_RE = /^\s*(#{1,6})\s+(.*)$/;
const QUOTE_PREFIX_RE = /^\s*>\s?(.*)$/;
const CANVAS_BOILERPLATE_RE =
  /_Link notes or canvases from the toolbar to connect this board to your vault map\._/gi;
const DATA_URL_PREFIX_RE = /^data:/i;
const MARKDOWN_ESCAPE_RE = /\\([\\`*_{}[\]()#+\-.!|>~])/g;

const SKIPPED_DB_OBJECT_KEYS = new Set([
  "id",
  "color",
  "backgroundColor",
  "borderColor",
  "strokeColor",
  "icon",
  "formula",
  "createdAt",
  "updatedAt",
]);

const SKIPPED_CHART_OBJECT_KEYS = new Set([
  "id",
  "color",
  "colors",
  "fill",
  "stroke",
  "type",
  "kind",
  "key",
  "xKey",
  "yKey",
  "dataKey",
]);

const INLINE_TOKEN_RE =
  /(\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]|\[([^\]]+)\]\(([^)]*)\)|\*\*([^*\n]+)\*\*|__([^_\n]+)__|~~([^~\n]+)~~|`([^`\n]+)`|(?<!\w)\*([^*\n]+)\*(?!\w)|(?<!\w)_([^_\n]+)_(?!\w))/g;

export type SnippetBlockKind =
  | "paragraph"
  | "heading"
  | "quote"
  | "callout"
  | "task"
  | "task-done"
  | "code"
  | "table"
  | "canvas"
  | "database"
  | "calendar"
  | "chart"
  | "bookmark"
  | "tags";

export type InlineRunKind =
  | "text"
  | "bold"
  | "italic"
  | "strike"
  | "code"
  | "link"
  | "wikilink";

export interface VisualInlineRun {
  kind: InlineRunKind;
  text: string;
  highlight: boolean;
}

export interface SearchSnippet {
  blockKind: SnippetBlockKind;
  /** Optional short label for callouts (e.g. "Note", "Tip") or code language (e.g. "ts"). */
  badge?: string;
  runs: VisualInlineRun[];
  source: "body" | "tags";
}

interface ParsedVisualLine {
  kind: SnippetBlockKind;
  badge?: string;
  /** Raw inline markdown kept intact until the matched line is rendered visually. */
  rawInline: string;
  /** Pure plain text used for fast matching and offset anchoring. */
  plainText: string;
  isLeadingTitle: boolean;
}

export interface ExtractedSearchContent {
  /** Human-readable body prose used for matching and ranking (no raw YAML/JSON/base64). */
  bodyText: string;
  /** Frontmatter metadata such as tags/aliases (searchable, shown only if match isn't in body). */
  metaText: string;
  /** Structured visual lines for rich preview rendering. */
  visualLines: ParsedVisualLine[];
}

export interface FileSearchMatchResult {
  matched: boolean;
  score: number;
  snippetSource: "body" | "tags" | null;
}

interface SearchCacheEntry {
  content: string;
  extracted: ExtractedSearchContent;
}

const fileSearchCache = new WeakMap<object, SearchCacheEntry>();

function normalizeWhitespace(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function unescapeMarkdown(input: string): string {
  return input.replace(MARKDOWN_ESCAPE_RE, "$1");
}

function collectExcalidrawText(jsonText: string): string[] {
  if (jsonText.length > MAX_STRUCTURED_JSON_CHARS) return [];
  const parsed = safeJsonParseObject(jsonText);
  if (!parsed || !Array.isArray(parsed.elements)) return [];

  const parts: string[] = [];
  for (const rawEl of parsed.elements) {
    if (!rawEl || typeof rawEl !== "object" || Array.isArray(rawEl)) continue;
    const el = rawEl as Record<string, unknown>;
    if (el.isDeleted === true) continue;
    const original = typeof el.originalText === "string" ? el.originalText.trim() : "";
    const display = typeof el.text === "string" ? el.text.trim() : "";
    const picked = original || display;
    if (picked) {
      parts.push(normalizeWhitespace(picked));
    }
  }
  return parts;
}

function collectObjectStrings(
  value: unknown,
  out: string[],
  skipKeys: Set<string>,
  depth = 0,
): void {
  if (depth > 4 || value === null || value === undefined) return;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed && !DATA_URL_PREFIX_RE.test(trimmed) && !/^var\(--/i.test(trimmed)) {
      out.push(trimmed);
    }
    return;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    out.push(String(value));
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectObjectStrings(item, out, skipKeys, depth + 1);
    }
    return;
  }
  if (typeof value === "object") {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (skipKeys.has(key)) continue;
      collectObjectStrings(entry, out, skipKeys, depth + 1);
    }
  }
}

function collectDatabaseText(jsonText: string): string[] {
  if (jsonText.length > MAX_STRUCTURED_JSON_CHARS) return [];
  const parsed = safeJsonParseObject(jsonText);
  if (!parsed) return [];

  const parts: string[] = [];
  if (typeof parsed.description === "string" && parsed.description.trim()) {
    parts.push(parsed.description.trim());
  }
  if (Array.isArray(parsed.props)) {
    for (const rawProp of parsed.props) {
      if (!rawProp || typeof rawProp !== "object" || Array.isArray(rawProp)) continue;
      const prop = rawProp as Record<string, unknown>;
      if (typeof prop.name === "string" && prop.name.trim()) {
        parts.push(prop.name.trim());
      }
    }
  }
  if (Array.isArray(parsed.rows)) {
    for (const rawRow of parsed.rows) {
      if (!rawRow || typeof rawRow !== "object" || Array.isArray(rawRow)) continue;
      const row = rawRow as Record<string, unknown>;
      if (row.cells && typeof row.cells === "object" && !Array.isArray(row.cells)) {
        for (const cellVal of Object.values(row.cells as Record<string, unknown>)) {
          collectObjectStrings(cellVal, parts, SKIPPED_DB_OBJECT_KEYS);
        }
      }
      if (typeof row.title === "string" && row.title.trim()) {
        parts.push(row.title.trim());
      }
    }
  }
  return parts;
}

function collectChartText(jsonText: string): string[] {
  if (jsonText.length > MAX_STRUCTURED_JSON_CHARS) return [];
  const parsed = safeJsonParseObject(jsonText);
  if (!parsed) return [];
  const parts: string[] = [];
  collectObjectStrings(parsed, parts, SKIPPED_CHART_OBJECT_KEYS);
  return parts;
}

function collectCalendarText(jsonText: string): string[] {
  if (jsonText.length > MAX_STRUCTURED_JSON_CHARS) return [];
  const parsed = safeJsonParseObject(jsonText);
  if (!parsed) return [];
  const parts: string[] = [];
  if (typeof parsed.title === "string" && parsed.title.trim()) {
    parts.push(parsed.title.trim());
  }
  if (typeof parsed.description === "string" && parsed.description.trim()) {
    parts.push(parsed.description.trim());
  }
  if (Array.isArray(parsed.events)) {
    for (const rawEv of parsed.events) {
      if (!rawEv || typeof rawEv !== "object" || Array.isArray(rawEv)) continue;
      const ev = rawEv as Record<string, unknown>;
      if (typeof ev.title === "string" && ev.title.trim()) {
        parts.push(ev.title.trim());
      }
      if (typeof ev.notes === "string" && ev.notes.trim()) {
        parts.push(ev.notes.trim());
      }
    }
  }
  return parts;
}

function collectBookmarkText(jsonText: string): string[] {
  if (jsonText.length > MAX_STRUCTURED_JSON_CHARS) return [];
  const parsed = safeJsonParseObject(jsonText);
  if (!parsed) return [];
  const parts: string[] = [];
  for (const key of ["title", "description", "siteName", "author", "url"]) {
    const val = parsed[key];
    if (typeof val === "string" && val.trim() && !DATA_URL_PREFIX_RE.test(val.trim())) {
      if (key === "url") {
        try {
          parts.push(new URL(val.trim()).hostname);
        } catch {
          // Skip malformed URLs
        }
      } else {
        parts.push(val.trim());
      }
    }
  }
  return parts;
}

function splitFrontmatter(rawMarkdown: string): { metaText: string; bodyRaw: string } {
  const match = rawMarkdown.match(FRONTMATTER_BLOCK_RE);
  if (!match) {
    return { metaText: "", bodyRaw: rawMarkdown };
  }
  const yaml = match[1] ?? "";
  const metaText = normalizeWhitespace(
    yaml
      .replace(/\b(?:modus[-_]type|excalidraw-plugin)\s*:\s*[^\r\n]+/gi, " ")
      .replace(/[\[\]{},"']/g, " "),
  );
  return { metaText, bodyRaw: rawMarkdown.slice(match[0].length) };
}

function parseInlineRuns(rawInline: string): Array<{ kind: InlineRunKind; text: string }> {
  const runs: Array<{ kind: InlineRunKind; text: string }> = [];
  let cursor = 0;

  INLINE_TOKEN_RE.lastIndex = 0;
  for (const match of rawInline.matchAll(INLINE_TOKEN_RE)) {
    const idx = match.index ?? 0;
    const full = match[0] ?? "";
    if (!full) continue;

    if (idx > cursor) {
      const before = unescapeMarkdown(rawInline.slice(cursor, idx));
      if (before) runs.push({ kind: "text", text: before });
    }

    const wikiTarget = match[2];
    const wikiAlias = match[3];
    const linkLabel = match[4];
    const linkHref = match[5] ?? "";
    const boldStar = match[6];
    const boldUnder = match[7];
    const strike = match[8];
    const code = match[9];
    const italicStar = match[10];
    const italicUnder = match[11];

    if (wikiTarget !== undefined) {
      const label = (wikiAlias || wikiTarget).trim();
      if (label) runs.push({ kind: "wikilink", text: label });
    } else if (linkLabel !== undefined) {
      // Skip empty comment/citation marker anchors that add noise to previews.
      const cleanLabel = unescapeMarkdown(linkLabel.trim());
      if (cleanLabel && !/^#modus-comment-/i.test(linkHref.trim())) {
        runs.push({ kind: "link", text: cleanLabel });
      } else if (cleanLabel) {
        runs.push({ kind: "text", text: cleanLabel });
      }
    } else if (boldStar !== undefined || boldUnder !== undefined) {
      runs.push({ kind: "bold", text: unescapeMarkdown(boldStar ?? boldUnder ?? "") });
    } else if (strike !== undefined) {
      runs.push({ kind: "strike", text: unescapeMarkdown(strike) });
    } else if (code !== undefined) {
      runs.push({ kind: "code", text: code });
    } else if (italicStar !== undefined || italicUnder !== undefined) {
      runs.push({ kind: "italic", text: unescapeMarkdown(italicStar ?? italicUnder ?? "") });
    }

    cursor = idx + full.length;
  }

  if (cursor < rawInline.length) {
    const tail = unescapeMarkdown(rawInline.slice(cursor));
    if (tail) runs.push({ kind: "text", text: tail });
  }

  return runs;
}

function inlineToPlainText(rawInline: string): string {
  return normalizeWhitespace(
    parseInlineRuns(rawInline)
      .map((r) => r.text)
      .join(""),
  );
}

function titleCaseWord(raw: string): string {
  if (!raw) return "";
  return raw[0].toUpperCase() + raw.slice(1).toLowerCase();
}

function buildVisualLines(bodyRaw: string, filePath: string): ParsedVisualLine[] {
  const lines: ParsedVisualLine[] = [];
  const pushStructured = (kind: SnippetBlockKind, text: string, badge?: string) => {
    const clean = normalizeWhitespace(text);
    if (!clean) return;
    lines.push({
      kind,
      badge,
      rawInline: clean,
      plainText: clean,
      isLeadingTitle: false,
    });
  };

  const sentinelEntries: Array<() => void> = [];
  const makeSentinel = (fn: () => void) => {
    const idx = sentinelEntries.length;
    sentinelEntries.push(fn);
    return `\n\u0000BLOCK_${idx}\u0000\n`;
  };

  let prepared = bodyRaw;

  // Replace structured JSON blocks with sentinels so raw JSON never reaches line parsing.
  prepared = prepared.replace(CANVAS_BLOCK_RE, (_m, jsonText: string) => {
    const items = collectExcalidrawText(jsonText);
    return makeSentinel(() => {
      if (items.length > 0) {
        pushStructured("canvas", items.join(" · "), "Canvas");
      }
    });
  });

  prepared = prepared.replace(DB_BLOCK_RE, (_m, jsonText: string) => {
    const items = collectDatabaseText(jsonText);
    return makeSentinel(() => {
      if (items.length > 0) {
        pushStructured("database", items.join(" · "), "Database");
      }
    });
  });

  prepared = prepared.replace(CHART_BLOCK_RE, (_m, jsonText: string) => {
    const items = collectChartText(jsonText);
    return makeSentinel(() => {
      if (items.length > 0) {
        pushStructured("chart", items.join(" · "), "Chart");
      }
    });
  });

  prepared = prepared.replace(CALENDAR_BLOCK_RE, (_m, jsonText: string) => {
    const items = collectCalendarText(jsonText);
    return makeSentinel(() => {
      if (items.length > 0) {
        pushStructured("calendar", items.join(" · "), "Calendar");
      }
    });
  });

  prepared = prepared.replace(BOOKMARK_BLOCK_RE, (_m, jsonText: string) => {
    const items = collectBookmarkText(jsonText);
    return makeSentinel(() => {
      if (items.length > 0) {
        pushStructured("bookmark", items.join(" · "), "Bookmark");
      }
    });
  });

  prepared = prepared.replace(CODE_FENCE_RE, (_m, lang: string, body: string) => {
    const cleanCode = normalizeWhitespace(body);
    return makeSentinel(() => {
      if (cleanCode) {
        pushStructured("code", cleanCode, lang ? lang.toLowerCase() : "code");
      }
    });
  });

  prepared = prepared
    .replace(CANVAS_BOILERPLATE_RE, " ")
    .replace(INLINE_DATA_IMAGE_RE, " $1 ")
    .replace(MARKDOWN_IMAGE_RE, " $1 ")
    .replace(HTML_TAG_RE, " ");

  const rawRows = prepared.split(/\r?\n/);
  let pendingCalloutBadge: string | null = null;
  let seenContentLine = false;
  const isCanvas = isCanvasFilePath(filePath);

  for (const rawRow of rawRows) {
    const sentinelMatch = rawRow.trim().match(/^\u0000BLOCK_(\d+)\u0000$/);
    if (sentinelMatch) {
      pendingCalloutBadge = null;
      const fn = sentinelEntries[Number(sentinelMatch[1])];
      if (fn) fn();
      seenContentLine = true;
      continue;
    }

    const decodedRow = decodeHtmlEntities(rawRow).trim();
    if (!decodedRow) {
      pendingCalloutBadge = null;
      continue;
    }

    if (TABLE_SEPARATOR_ROW_RE.test(decodedRow)) continue;
    if (isCanvas && /^##\s+Linked Notes\s*&\s*Canvases$/i.test(decodedRow)) continue;
    if (/^-{3,}$|^\*{3,}$|^_{3,}$/.test(decodedRow)) continue;

    // Callout header `> [!NOTE]`
    const calloutMatch = decodedRow.match(CALLOUT_PREFIX_RE);
    if (calloutMatch) {
      const badge = titleCaseWord(calloutMatch[1] ?? "Note");
      const rest = (calloutMatch[2] ?? "").trim();
      if (rest) {
        const plain = inlineToPlainText(rest);
        if (plain) {
          lines.push({
            kind: "callout",
            badge,
            rawInline: rest,
            plainText: plain,
            isLeadingTitle: false,
          });
          seenContentLine = true;
        }
        pendingCalloutBadge = null;
      } else {
        pendingCalloutBadge = badge;
      }
      continue;
    }

    // Callout body continuation line `> ...`
    const quoteMatch = decodedRow.match(QUOTE_PREFIX_RE);
    if (quoteMatch) {
      const rest = (quoteMatch[1] ?? "").trim();
      const plain = inlineToPlainText(rest);
      if (plain) {
        lines.push({
          kind: pendingCalloutBadge ? "callout" : "quote",
          badge: pendingCalloutBadge ?? undefined,
          rawInline: rest,
          plainText: plain,
          isLeadingTitle: false,
        });
        seenContentLine = true;
      }
      continue;
    }

    pendingCalloutBadge = null;

    // Heading
    const headingMatch = decodedRow.match(HEADING_PREFIX_RE);
    if (headingMatch) {
      const level = headingMatch[1]?.length ?? 1;
      const rest = (headingMatch[2] ?? "").trim();
      const plain = inlineToPlainText(rest);
      if (plain) {
        lines.push({
          kind: "heading",
          rawInline: rest,
          plainText: plain,
          isLeadingTitle: level === 1 && !seenContentLine,
        });
        seenContentLine = true;
      }
      continue;
    }

    // Task checkbox
    const taskMatch = decodedRow.match(TASK_PREFIX_RE);
    if (taskMatch) {
      const done = (taskMatch[1] ?? "").toLowerCase() === "x";
      const rest = (taskMatch[2] ?? "").trim();
      const plain = inlineToPlainText(rest);
      if (plain) {
        lines.push({
          kind: done ? "task-done" : "task",
          rawInline: rest,
          plainText: plain,
          isLeadingTitle: false,
        });
        seenContentLine = true;
      }
      continue;
    }

    // Table row (ignore pipes inside [[wiki|aliases]])
    if (decodedRow.replace(/\[\[[^\]]*\]\]/g, "").includes("|")) {
      const cells = decodedRow
        .replace(/^\||\|$/g, "")
        .split(/\|(?![^\[]*\]\])/)
        .map((c) => c.trim())
        .filter(Boolean);
      if (cells.length >= 2) {
        const joinedRaw = cells.join(" · ");
        const plain = inlineToPlainText(joinedRaw);
        if (plain) {
          lines.push({
            kind: "table",
            rawInline: joinedRaw,
            plainText: plain,
            isLeadingTitle: false,
          });
          seenContentLine = true;
        }
        continue;
      }
    }

    // Bullet / ordered list
    const bulletMatch = decodedRow.match(BULLET_PREFIX_RE) ?? decodedRow.match(ORDERED_PREFIX_RE);
    if (bulletMatch) {
      const rest = (bulletMatch[1] ?? "").trim();
      const plain = inlineToPlainText(rest);
      if (plain) {
        lines.push({
          kind: "paragraph",
          rawInline: rest,
          plainText: plain,
          isLeadingTitle: false,
        });
        seenContentLine = true;
      }
      continue;
    }

    // Regular paragraph
    const plain = inlineToPlainText(decodedRow);
    if (plain) {
      lines.push({
        kind: "paragraph",
        rawInline: decodedRow,
        plainText: plain,
        isLeadingTitle: false,
      });
      seenContentLine = true;
    }
  }

  return lines;
}

/**
 * Extracts structured visual preview lines, plain body text, and frontmatter metadata
 * from a vault note, Excalidraw canvas, or database file.
 */
export function extractSearchContent(filePath: string, rawContent: string): ExtractedSearchContent {
  if (!rawContent) {
    return { bodyText: "", metaText: "", visualLines: [] };
  }

  const { metaText, bodyRaw } = splitFrontmatter(rawContent);
  const visualLines = buildVisualLines(bodyRaw, filePath);
  const bodyText = normalizeWhitespace(
    visualLines
      .filter((line) => !line.isLeadingTitle)
      .map((line) => line.plainText)
      .join(" "),
  );

  return { bodyText, metaText, visualLines };
}

export function extractSearchableText(filePath: string, rawContent: string): string {
  const { bodyText, metaText } = extractSearchContent(filePath, rawContent);
  return normalizeWhitespace(`${bodyText} ${metaText}`);
}

export function getFileSearchContent(file: {
  path: string;
  content: string;
}): ExtractedSearchContent {
  const cached = fileSearchCache.get(file);
  if (cached && cached.content === file.content) {
    return cached.extracted;
  }
  const extracted = extractSearchContent(file.path, file.content);
  fileSearchCache.set(file, { content: file.content, extracted });
  return extracted;
}

export function getFileSearchText(file: { path: string; content: string }): string {
  const { bodyText, metaText } = getFileSearchContent(file);
  return normalizeWhitespace(`${bodyText} ${metaText}`);
}

export function tokenizeSearchQuery(rawQuery: string): string[] {
  const trimmed = rawQuery.trim().toLowerCase();
  if (!trimmed) return [];
  return Array.from(new Set(trimmed.split(/\s+/).filter(Boolean)));
}

export function matchesAllTokens(haystackLower: string, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  for (const token of tokens) {
    if (!haystackLower.includes(token)) return false;
  }
  return true;
}

export function rankFileSearchMatch(
  params: {
    title: string;
    folder: string;
    typeLabel: string;
    bodyText: string;
    metaText: string;
    pinned?: boolean;
  },
  queryLower: string,
  tokens: string[],
): FileSearchMatchResult {
  if (tokens.length === 0) {
    return {
      matched: true,
      score: params.pinned ? 1 : 0,
      snippetSource: null,
    };
  }

  const titleLower = params.title.toLowerCase();
  const folderLower = params.folder.toLowerCase();
  const typeLower = params.typeLabel.toLowerCase();
  const bodyLower = params.bodyText.toLowerCase();
  const metaLower = params.metaText.toLowerCase();
  const fullHaystack = `${titleLower} ${folderLower} ${typeLower} ${bodyLower} ${metaLower}`;

  if (!matchesAllTokens(fullHaystack, tokens)) {
    return {
      matched: false,
      score: 0,
      snippetSource: null,
    };
  }

  let score = params.pinned ? 1 : 0;
  let anyInBody = false;
  let anyInMetaOnly = false;

  if (queryLower) {
    if (titleLower === queryLower) score += 100;
    else if (titleLower.startsWith(queryLower)) score += 60;
    else if (titleLower.includes(queryLower)) score += 40;

    if (bodyLower.includes(queryLower)) {
      score += 24;
      anyInBody = true;
    } else if (metaLower.includes(queryLower)) {
      score += 10;
      anyInMetaOnly = true;
    }
  }

  for (const token of tokens) {
    const inTitle = titleLower.includes(token);
    const inFolder = folderLower.includes(token);
    const inBody = bodyLower.includes(token);
    const inMeta = metaLower.includes(token);

    if (inTitle) score += 12;
    if (inFolder) score += 5;
    if (inBody) {
      score += 4;
      anyInBody = true;
    } else if (inMeta && !inTitle) {
      score += 2;
      anyInMetaOnly = true;
    }
  }

  const snippetSource: "body" | "tags" | null = anyInBody
    ? "body"
    : anyInMetaOnly
      ? "tags"
      : null;

  return {
    matched: true,
    score,
    snippetSource,
  };
}

function windowAndHighlightRuns(
  baseRuns: Array<{ kind: InlineRunKind; text: string }>,
  highlightTerms: string[],
  leadingRadius: number,
  trailingRadius: number,
): VisualInlineRun[] {
  const fullPlain = baseRuns.map((r) => r.text).join("");
  if (!fullPlain) return [];

  const lowerPlain = fullPlain.toLowerCase();
  const sortedTerms = Array.from(new Set(highlightTerms.filter((t) => t.length > 0))).sort(
    (a, b) => b.length - a.length,
  );

  let matchIndex = -1;
  let matchLength = 0;
  for (const term of sortedTerms) {
    const idx = lowerPlain.indexOf(term.toLowerCase());
    if (idx >= 0) {
      matchIndex = idx;
      matchLength = term.length;
      break;
    }
  }

  let windowStart = 0;
  let windowEnd = fullPlain.length;
  if (matchIndex >= 0 && fullPlain.length > leadingRadius + matchLength + trailingRadius) {
    windowStart = Math.max(0, matchIndex - leadingRadius);
    windowEnd = Math.min(fullPlain.length, matchIndex + matchLength + trailingRadius);

    if (windowStart > 0) {
      const nextSpace = fullPlain.indexOf(" ", windowStart);
      if (nextSpace > windowStart && nextSpace < matchIndex) {
        windowStart = nextSpace + 1;
      }
    }
    if (windowEnd < fullPlain.length) {
      const prevSpace = fullPlain.lastIndexOf(" ", windowEnd);
      if (prevSpace > matchIndex + matchLength && prevSpace < windowEnd) {
        windowEnd = prevSpace;
      }
    }
  }

  // Slice the parsed inline run stream by character offset so formatting tokens never tear.
  const slicedRuns: Array<{ kind: InlineRunKind; text: string }> = [];
  let pos = 0;
  for (const run of baseRuns) {
    const runStart = pos;
    const runEnd = pos + run.text.length;
    pos = runEnd;
    if (runEnd <= windowStart || runStart >= windowEnd) continue;
    const sliceStart = Math.max(0, windowStart - runStart);
    const sliceEnd = Math.min(run.text.length, windowEnd - runStart);
    const sliceText = run.text.slice(sliceStart, sliceEnd);
    if (sliceText) {
      slicedRuns.push({ kind: run.kind, text: sliceText });
    }
  }

  // Trim dangling separator dot if window cut right at a table separator.
  if (slicedRuns.length > 0) {
    slicedRuns[0] = {
      ...slicedRuns[0],
      text: slicedRuns[0].text.replace(/^[\s·]+/, ""),
    };
    const last = slicedRuns.length - 1;
    slicedRuns[last] = {
      ...slicedRuns[last],
      text: slicedRuns[last].text.replace(/[\s·]+$/, ""),
    };
  }

  const pattern =
    sortedTerms.length > 0
      ? new RegExp(`(${sortedTerms.map(escapeRegExp).join("|")})`, "gi")
      : null;

  const finalRuns: VisualInlineRun[] = [];
  if (windowStart > 0) {
    finalRuns.push({ kind: "text", text: "…", highlight: false });
  }

  for (const run of slicedRuns) {
    if (!run.text) continue;
    if (!pattern) {
      finalRuns.push({ kind: run.kind, text: run.text, highlight: false });
      continue;
    }
    let cursor = 0;
    for (const match of run.text.matchAll(pattern)) {
      const idx = match.index ?? 0;
      const matchedText = match[0] ?? "";
      if (!matchedText) continue;
      if (idx > cursor) {
        finalRuns.push({
          kind: run.kind,
          text: run.text.slice(cursor, idx),
          highlight: false,
        });
      }
      finalRuns.push({ kind: run.kind, text: matchedText, highlight: true });
      cursor = idx + matchedText.length;
    }
    if (cursor < run.text.length) {
      finalRuns.push({ kind: run.kind, text: run.text.slice(cursor), highlight: false });
    }
  }

  if (windowEnd < fullPlain.length) {
    finalRuns.push({ kind: "text", text: "…", highlight: false });
  }

  return finalRuns;
}

/**
 * Selects the best matching line and returns a visually formatted, highlight-segmented
 * snippet without leaking raw Markdown syntax or tearing formatting tokens.
 */
export function findSearchSnippet(
  extracted: ExtractedSearchContent,
  rawQuery: string,
  tokens: string[],
  source: "body" | "tags" = "body",
  leadingRadius = 26,
  trailingRadius = 96,
): SearchSnippet | null {
  if (tokens.length === 0) return null;

  const fullQuery = rawQuery.trim().toLowerCase();

  if (source === "tags") {
    if (!extracted.metaText) return null;
    const runs = windowAndHighlightRuns(
      [{ kind: "text", text: extracted.metaText }],
      fullQuery && extracted.metaText.toLowerCase().includes(fullQuery)
        ? [fullQuery, ...tokens]
        : tokens,
      leadingRadius,
      trailingRadius,
    );
    return runs.length > 0 ? { blockKind: "tags", badge: "Meta", runs, source: "tags" } : null;
  }

  const candidateLines = extracted.visualLines.filter((line) => !line.isLeadingTitle);
  const pool = candidateLines.length > 0 ? candidateLines : extracted.visualLines;
  if (pool.length === 0) return null;

  let bestLine: ParsedVisualLine | null = null;
  let bestScore = 0;

  for (const line of pool) {
    const lower = line.plainText.toLowerCase();
    let score = 0;
    if (fullQuery && lower.includes(fullQuery)) {
      score += 50;
    }
    for (const token of tokens) {
      if (lower.includes(token)) {
        score += 10 + Math.min(token.length, 10);
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestLine = line;
    }
  }

  if (!bestLine) return null;

  const baseRuns =
    bestLine.kind === "code" ||
    bestLine.kind === "canvas" ||
    bestLine.kind === "database" ||
    bestLine.kind === "calendar" ||
    bestLine.kind === "chart" ||
    bestLine.kind === "bookmark"
      ? [{ kind: bestLine.kind === "code" ? ("code" as const) : ("text" as const), text: bestLine.plainText }]
      : parseInlineRuns(bestLine.rawInline);

  const highlightTerms =
    fullQuery && bestLine.plainText.toLowerCase().includes(fullQuery)
      ? [fullQuery, ...tokens]
      : tokens;

  const runs = windowAndHighlightRuns(baseRuns, highlightTerms, leadingRadius, trailingRadius);
  if (runs.length === 0) return null;

  return {
    blockKind: bestLine.kind,
    badge: bestLine.badge,
    runs,
    source: "body",
  };
}
