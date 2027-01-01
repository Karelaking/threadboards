"use client";

import * as React from "react";
import { cn } from "cn";

import type { DiffHunk, DiffLine, TextDiffResult } from "@/lib/text-diff";

import { VisualBlockLine } from "@/components/history/diff-markdown-parser";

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
