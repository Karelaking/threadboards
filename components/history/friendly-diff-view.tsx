"use client";

import * as React from "react";
import { cn } from "cn";

import type { DiffHunk, DiffLine, DiffWordSegment, TextDiffResult } from "@/lib/text-diff";

const HEADING_RE = /^(#{1,6})\s+(.*)$/;
const TASK_RE = /^[-*+]\s+\[([ xX])\]\s+(.*)$/;
const BULLET_RE = /^[-*+]\s+(.*)$/;
const ORDERED_RE = /^(\d+)\.\s+(.*)$/;
const CALLOUT_RE = /^>\s*\[!([A-Z]+)\]\s*(.*)$/i;
const QUOTE_RE = /^>\s?(.*)$/;
const TABLE_SEP_RE = /^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?\s*$/;
const FENCE_RE = /^```([a-z0-9_-]*)\s*$/i;
const FRONTMATTER_DELIM_RE = /^---\s*$/;
const INLINE_RE =
  /(\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]|\[([^\]]+)\]\(([^)]*)\)|\*\*([^*\n]+)\*\*|__([^_\n]+)__|~~([^~\n]+)~~|`([^`\n]+)`|(?<!\w)\*([^*\n]+)\*(?!\w))/g;

type VisualKind =
  | "heading"
  | "task"
  | "task-done"
  | "bullet"
  | "ordered"
  | "callout"
  | "quote"
  | "table"
  | "code-fence"
  | "divider"
  | "blank"
  | "paragraph";

interface ParsedVisualLine {
  kind: VisualKind;
  level?: number;
  label?: string;
  content: string;
}

function parseVisualLine(raw: string): ParsedVisualLine {
  const trimmed = raw.trim();
  if (!trimmed) return { kind: "blank", content: "" };
  if (TABLE_SEP_RE.test(trimmed)) return { kind: "blank", content: "" };
  if (FRONTMATTER_DELIM_RE.test(trimmed) || /^\*{3,}$|^_{3,}$/.test(trimmed)) {
    return { kind: "divider", content: "" };
  }

  const fence = trimmed.match(FENCE_RE);
  if (fence) {
    const lang = (fence[1] || "").toLowerCase();
    const friendly =
      lang === "modus-calendar"
        ? "Calendar block"
        : lang === "modus-chart"
          ? "Chart block"
          : lang === "modus-db"
            ? "Database block"
            : lang === "modus-bookmark"
              ? "Bookmark card"
              : lang === "modus-excalidraw" || lang === "excalidraw-json" || lang === "excalidraw"
                ? "Canvas drawing"
                : lang
                  ? `${lang.toUpperCase()} block`
                  : "";
    return { kind: "code-fence", label: friendly, content: "" };
  }

  const callout = trimmed.match(CALLOUT_RE);
  if (callout) {
    const word = callout[1] ?? "Note";
    return {
      kind: "callout",
      label: word[0].toUpperCase() + word.slice(1).toLowerCase(),
      content: callout[2] ?? "",
    };
  }

  const quote = trimmed.match(QUOTE_RE);
  if (quote) return { kind: "quote", content: quote[1] ?? "" };

  const heading = trimmed.match(HEADING_RE);
  if (heading) {
    return { kind: "heading", level: heading[1].length, content: heading[2] ?? "" };
  }

  const task = trimmed.match(TASK_RE);
  if (task) {
    return {
      kind: task[1].toLowerCase() === "x" ? "task-done" : "task",
      content: task[2] ?? "",
    };
  }

  const bullet = trimmed.match(BULLET_RE);
  if (bullet) return { kind: "bullet", content: bullet[1] ?? "" };

  const ordered = trimmed.match(ORDERED_RE);
  if (ordered) return { kind: "ordered", label: `${ordered[1]}.`, content: ordered[2] ?? "" };

  if (trimmed.replace(/\[\[[^\]]*\]\]/g, "").includes("|")) {
    const cells = trimmed
      .replace(/^\||\|$/g, "")
      .split(/\|(?![^[]*\]\])/)
      .map((c) => c.trim())
      .filter(Boolean);
    if (cells.length >= 2) {
      return { kind: "table", content: cells.join("  ·  ") };
    }
  }

  return { kind: "paragraph", content: raw };
}

/**
 * Renders inline Markdown syntax visually (bold, italic, links, wiki-links, inline code)
 * without exposing raw Markdown symbols to non-technical readers.
 */
function renderFriendlyInline(text: string, tone: "normal" | "add" | "remove"): React.ReactNode {
  if (!text) return null;
  const parts: React.ReactNode[] = [];
  let cursor = 0;

  INLINE_RE.lastIndex = 0;
  let keyIdx = 0;
  for (const match of text.matchAll(INLINE_RE)) {
    const idx = match.index ?? 0;
    const full = match[0] ?? "";
    if (!full) continue;
    if (idx > cursor) {
      parts.push(
        <React.Fragment key={`t-${keyIdx++}`}>
          {text.slice(cursor, idx).replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, "$1")}
        </React.Fragment>,
      );
    }

    const wikiTarget = match[2];
    const wikiAlias = match[3];
    const linkLabel = match[4];
    const bold = match[6] ?? match[7];
    const strike = match[8];
    const code = match[9];
    const italic = match[10];

    if (wikiTarget !== undefined) {
      parts.push(
        <span
          key={`w-${keyIdx++}`}
          className="inline rounded bg-brand-purple-soft px-1 py-px text-[12px] font-medium text-brand-purple"
        >
          {(wikiAlias || wikiTarget).trim()}
        </span>,
      );
    } else if (linkLabel !== undefined) {
      parts.push(
        <span key={`l-${keyIdx++}`} className="underline decoration-border underline-offset-2">
          {linkLabel.trim()}
        </span>,
      );
    } else if (bold !== undefined) {
      parts.push(
        <strong key={`b-${keyIdx++}`} className="font-semibold">
          {bold}
        </strong>,
      );
    } else if (strike !== undefined) {
      parts.push(
        <del key={`s-${keyIdx++}`} className="line-through opacity-75">
          {strike}
        </del>,
      );
    } else if (code !== undefined) {
      parts.push(
        <code
          key={`c-${keyIdx++}`}
          className={cn(
            "rounded px-1.5 py-0.5 font-mono text-[12px]",
            tone === "add"
              ? "bg-emerald-500/15"
              : tone === "remove"
                ? "bg-rose-500/15"
                : "bg-surface",
          )}
        >
          {code}
        </code>,
      );
    } else if (italic !== undefined) {
      parts.push(
        <em key={`i-${keyIdx++}`} className="italic">
          {italic}
        </em>,
      );
    }
    cursor = idx + full.length;
  }

  if (cursor < text.length) {
    parts.push(
      <React.Fragment key={`t-${keyIdx++}`}>
        {text.slice(cursor).replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, "$1")}
      </React.Fragment>,
    );
  }

  return parts;
}

function stripRawMarkdownChars(text: string): string {
  return text
    .replace(/^(#{1,6}\s+|>\s*\[![A-Z]+\]\s*|>\s?|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+)/i, "")
    .replace(
      /\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]/g,
      (_m, target: string, alias?: string) => (alias || target).trim(),
    )
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/(?<!\w)\*([^*\n]+)\*(?!\w)/g, "$1")
    .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, "$1");
}

function renderFriendlyWordSegments(segments: DiffWordSegment[], isAdd: boolean): React.ReactNode {
  return segments.map((seg, idx) => {
    const clean = stripRawMarkdownChars(seg.text);
    if (!clean) return null;
    if (seg.type === "equal") {
      return <React.Fragment key={idx}>{clean}</React.Fragment>;
    }
    if (isAdd) {
      return (
        <mark
          key={idx}
          className="rounded-[4px] bg-emerald-500/24 px-0.5 font-medium text-foreground underline decoration-emerald-600/45 decoration-2 underline-offset-2 dark:bg-emerald-400/24 dark:decoration-emerald-400/55"
        >
          {clean}
        </mark>
      );
    }
    return (
      <del
        key={idx}
        className="rounded-[4px] bg-rose-500/18 px-0.5 text-muted-foreground line-through decoration-rose-500/70 decoration-1.5 dark:bg-rose-400/20"
      >
        {clean}
      </del>
    );
  });
}

function VisualBlockLine({
  line,
  mode,
}: {
  line: DiffLine;
  mode: "readable" | "split-left" | "split-right";
}) {
  const parsed = parseVisualLine(line.text);
  const isAdd = line.type === "add";
  const isRemove = line.type === "remove";
  const tone = isAdd ? "add" : isRemove ? "remove" : "normal";

  if (parsed.kind === "blank") {
    return <div className="h-2.5" aria-hidden="true" />;
  }

  if (parsed.kind === "divider") {
    return (
      <div className="my-2 px-3">
        <hr className="border-border/70" />
      </div>
    );
  }

  if (parsed.kind === "code-fence") {
    if (!parsed.label) return null;
    return (
      <div className="my-1 px-3">
        <span className="inline-flex items-center rounded-md bg-surface px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
          {parsed.label}
        </span>
      </div>
    );
  }

  const hasWordDiff = !!(line.wordSegments && line.wordSegments.length > 0 && (isAdd || isRemove));
  const body = hasWordDiff
    ? renderFriendlyWordSegments(line.wordSegments!, isAdd)
    : renderFriendlyInline(parsed.content, tone);

  const lineTint = isAdd
    ? "border-l-[3px] border-emerald-500/70 bg-emerald-500/8 text-foreground dark:bg-emerald-400/10"
    : isRemove
      ? "border-l-[3px] border-rose-500/60 bg-rose-500/7 text-muted-foreground dark:bg-rose-400/10"
      : "border-l-[3px] border-transparent text-foreground/90";

  const showBadge = mode === "readable" && (isAdd || isRemove);

  return (
    <div
      className={cn(
        "group relative flex items-start gap-2.5 rounded-r-md px-3 py-1.5 text-[14px] leading-relaxed transition-colors",
        lineTint,
      )}
    >
      <div className="min-w-0 flex-1 break-words">
        {parsed.kind === "heading" && (
          <div
            className={cn(
              "font-heading font-semibold tracking-tight",
              parsed.level === 1 ? "text-lg" : parsed.level === 2 ? "text-base" : "text-[15px]",
            )}
          >
            {body}
          </div>
        )}
        {parsed.kind === "callout" && (
          <div className="rounded-lg bg-surface/70 px-3 py-2">
            {parsed.label && (
              <span className="mr-2 inline-flex rounded bg-brand-purple-soft px-1.5 py-0.5 text-[11px] font-medium text-brand-purple">
                {parsed.label}
              </span>
            )}
            <span>{body}</span>
          </div>
        )}
        {parsed.kind === "quote" && (
          <div className="border-l-2 border-border pl-3 italic text-foreground/80">{body}</div>
        )}
        {(parsed.kind === "task" || parsed.kind === "task-done") && (
          <div className="flex items-start gap-2">
            <span
              aria-hidden="true"
              className={cn(
                "mt-1 inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] border text-[11px] leading-none",
                parsed.kind === "task-done"
                  ? "border-brand-purple bg-brand-purple text-brand-purple-foreground"
                  : "border-muted-foreground/45 bg-background",
              )}
            >
              {parsed.kind === "task-done" ? "✓" : ""}
            </span>
            <span className={cn(parsed.kind === "task-done" && "line-through opacity-75")}>
              {body}
            </span>
          </div>
        )}
        {parsed.kind === "bullet" && (
          <div className="flex items-start gap-2">
            <span
              aria-hidden="true"
              className="mt-2 size-1.5 shrink-0 rounded-full bg-muted-foreground/65"
            />
            <span className="min-w-0 flex-1">{body}</span>
          </div>
        )}
        {parsed.kind === "ordered" && (
          <div className="flex items-start gap-2">
            <span className="shrink-0 font-medium text-muted-foreground tabular-nums">
              {parsed.label}
            </span>
            <span className="min-w-0 flex-1">{body}</span>
          </div>
        )}
        {parsed.kind === "table" && (
          <div className="rounded-md bg-surface/65 px-2.5 py-1 text-[13px]">{body}</div>
        )}
        {parsed.kind === "paragraph" && (
          <p className={cn(isRemove && !hasWordDiff && "line-through decoration-rose-500/55")}>
            {body}
          </p>
        )}
      </div>

      {showBadge && (
        <span
          className={cn(
            "mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
            isAdd
              ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200"
              : "bg-rose-500/14 text-rose-800 dark:text-rose-200",
          )}
        >
          {isAdd ? "Added" : "Removed"}
        </span>
      )}
    </div>
  );
}

/** Plain-English summary of changes for non-technical users. */
export function summarizeDiffPlainEnglish(diff: TextDiffResult): string {
  const { additions, deletions } = diff;
  if (additions === 0 && deletions === 0) {
    return "No differences between these versions";
  }
  const parts: string[] = [];
  if (additions > 0) {
    parts.push(`${additions} ${additions === 1 ? "line" : "lines"} added`);
  }
  if (deletions > 0) {
    parts.push(`${deletions} ${deletions === 1 ? "line" : "lines"} removed`);
  }
  return parts.join(" · ");
}

function EmptyDiffState() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-16 text-center">
      <div className="flex size-10 items-center justify-center rounded-full bg-surface text-muted-foreground">
        <span className="text-base" aria-hidden="true">
          ✓
        </span>
      </div>
      <p className="text-sm font-medium text-foreground">These two versions are identical</p>
      <p className="max-w-sm text-xs text-muted-foreground">
        Pick an earlier snapshot from the sidebar or compare with your current draft to see what
        changed.
      </p>
    </div>
  );
}

/** Calm, editorial reading view showing visual formatted changes without developer clutter. */
export function FriendlyReadableDiff({ diff }: { diff: TextDiffResult }) {
  if (diff.hunks.length === 0) return <EmptyDiffState />;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-surface/35 px-3 py-4 sm:px-8 sm:py-6">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        {diff.hunks.map((hunk, hIdx) => (
          <React.Fragment key={`section-${hIdx}`}>
            {hIdx > 0 && (
              <div className="flex items-center gap-3 py-1" aria-hidden="true">
                <span className="h-px flex-1 bg-border/70" />
                <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] text-muted-foreground">
                  Unchanged text hidden
                </span>
                <span className="h-px flex-1 bg-border/70" />
              </div>
            )}
            <article className="overflow-hidden rounded-xl border border-border/80 bg-card py-2.5 shadow-xs">
              {hunk.lines.map((line, lIdx) => (
                <VisualBlockLine key={`${hIdx}-${lIdx}`} line={line} mode="readable" />
              ))}
            </article>
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

interface SidePair {
  key: string;
  left?: DiffLine;
  right?: DiffLine;
}

function pairHunkLines(hunks: DiffHunk[]): Array<{ pairs: SidePair[] }> {
  return hunks.map((hunk, hIdx) => {
    const pairs: SidePair[] = [];
    const lines = hunk.lines;
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (line.type === "equal") {
        pairs.push({ key: `eq-${hIdx}-${i}`, left: line, right: line });
        i++;
        continue;
      }
      const removed: DiffLine[] = [];
      const added: DiffLine[] = [];
      while (i < lines.length && lines[i].type !== "equal") {
        const curr = lines[i++];
        if (curr.type === "remove") removed.push(curr);
        else if (curr.type === "add") added.push(curr);
      }
      const count = Math.max(removed.length, added.length);
      for (let p = 0; p < count; p++) {
        pairs.push({ key: `chg-${hIdx}-${i}-${p}`, left: removed[p], right: added[p] });
      }
    }
    return { pairs };
  });
}

/** Gentle two-column visual comparison ("Earlier version" vs "This version"). */
export function FriendlySideBySideDiff({
  diff,
  leftTitle,
  rightTitle,
}: {
  diff: TextDiffResult;
  leftTitle: string;
  rightTitle: string;
}) {
  if (diff.hunks.length === 0) return <EmptyDiffState />;
  const sections = pairHunkLines(diff.hunks);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-surface/35 px-3 py-4 sm:px-6 sm:py-6">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
        {/* Column headers */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="flex items-center gap-2 px-1">
            <span className="size-2 rounded-full bg-rose-500/70" aria-hidden="true" />
            <span className="text-xs font-semibold text-foreground">Earlier version</span>
            <span className="truncate text-[11px] text-muted-foreground">{leftTitle}</span>
          </div>
          <div className="flex items-center gap-2 px-1">
            <span className="size-2 rounded-full bg-emerald-500/75" aria-hidden="true" />
            <span className="text-xs font-semibold text-foreground">This version</span>
            <span className="truncate text-[11px] text-muted-foreground">{rightTitle}</span>
          </div>
        </div>

        {sections.map((section, sIdx) => (
          <React.Fragment key={`split-sec-${sIdx}`}>
            {sIdx > 0 && (
              <div className="flex items-center gap-3 py-1" aria-hidden="true">
                <span className="h-px flex-1 bg-border/70" />
                <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] text-muted-foreground">
                  Unchanged text hidden
                </span>
                <span className="h-px flex-1 bg-border/70" />
              </div>
            )}
            <div className="overflow-hidden rounded-xl border border-border/80 bg-card py-2 shadow-xs">
              {section.pairs.map((pair) => (
                <div
                  key={pair.key}
                  className="grid grid-cols-1 divide-y divide-border/40 md:grid-cols-2 md:divide-x md:divide-y-0"
                >
                  <div className={cn("min-w-0", !pair.left && "hidden md:block")}>
                    {pair.left ? (
                      <VisualBlockLine line={pair.left} mode="split-left" />
                    ) : (
                      <div className="h-full min-h-7 bg-surface/40" aria-hidden="true" />
                    )}
                  </div>
                  <div className={cn("min-w-0", !pair.right && "hidden md:block")}>
                    {pair.right ? (
                      <VisualBlockLine line={pair.right} mode="split-right" />
                    ) : (
                      <div className="h-full min-h-7 bg-surface/40" aria-hidden="true" />
                    )}
                  </div>
                </div>
              ))}
            </div>
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

/** Optional clean source view for users who want to inspect raw Markdown lines. */
export function FriendlyRawDiff({ diff }: { diff: TextDiffResult }) {
  if (diff.hunks.length === 0) return <EmptyDiffState />;

  return (
    <div className="min-h-0 flex-1 overflow-auto bg-background px-3 py-3 font-mono text-xs leading-5 sm:px-4 sm:py-4">
      <div className="mx-auto flex max-w-4xl flex-col gap-3">
        {diff.hunks.map((hunk, hIdx) => (
          <div key={`raw-${hIdx}`} className="overflow-hidden rounded-xl border border-border/80">
            {hIdx > 0 && (
              <div className="border-b border-border/60 bg-surface/60 px-3 py-1 text-[11px] font-sans text-muted-foreground">
                Skipped unchanged lines
              </div>
            )}
            <div className="divide-y divide-border/30">
              {hunk.lines.map((line, lIdx) => {
                const isAdd = line.type === "add";
                const isRemove = line.type === "remove";
                return (
                  <div
                    key={`${hIdx}-${lIdx}`}
                    className={cn(
                      "flex items-start gap-2.5 px-3 py-0.5",
                      isAdd
                        ? "bg-emerald-500/10 text-foreground"
                        : isRemove
                          ? "bg-rose-500/8 text-muted-foreground"
                          : "text-foreground/85",
                    )}
                  >
                    <span className="w-8 shrink-0 text-right text-[11px] text-muted-foreground/70 tabular-nums select-none">
                      {(isAdd ? line.newLine : line.oldLine) ?? ""}
                    </span>
                    <span className="w-3 shrink-0 text-center select-none">
                      {isAdd ? "+" : isRemove ? "−" : " "}
                    </span>
                    <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">
                      {line.text || " "}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
