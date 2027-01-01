export interface ParsedVisualLine {
  kind: SnippetBlockKind;
  badge?: string;
  /** Raw inline markdown kept intact until the matched line is rendered visually. */
  rawInline: string;
  /** Pure plain text used for fast matching and offset anchoring. */
  plainText: string;
  isLeadingTitle: boolean;
}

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

export type InlineRunKind = "text" | "bold" | "italic" | "strike" | "code" | "link" | "wikilink";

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
