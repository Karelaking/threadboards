"use client";

import * as React from "react";
import { cn } from "cn";

import type { SearchSnippet, VisualInlineRun } from "@/lib/vault-search";

const MARK_CLASS =
  "rounded-[3px] bg-brand-purple/20 px-0.5 font-semibold text-foreground ring-1 ring-brand-purple/25 dark:bg-brand-purple/30 dark:ring-brand-purple/40";

function renderInlineRun(run: VisualInlineRun, key: string): React.ReactNode {
  const inner = run.highlight ? <mark className={MARK_CLASS}>{run.text}</mark> : run.text;

  switch (run.kind) {
    case "bold":
      return (
        <strong key={key} className="font-semibold text-foreground">
          {inner}
        </strong>
      );
    case "italic":
      return (
        <em key={key} className="italic">
          {inner}
        </em>
      );
    case "strike":
      return (
        <del key={key} className="line-through opacity-75">
          {inner}
        </del>
      );
    case "code":
      return (
        <code
          key={key}
          className="rounded bg-muted px-1 py-px font-mono text-[11px] text-foreground"
        >
          {inner}
        </code>
      );
    case "link":
      return (
        <span
          key={key}
          className="underline decoration-border underline-offset-2 text-foreground/85"
        >
          {inner}
        </span>
      );
    case "wikilink":
      return (
        <span
          key={key}
          className="inline rounded bg-brand-purple-soft/80 px-1 py-px text-[11px] font-medium text-brand-purple"
        >
          {inner}
        </span>
      );
    default:
      return <React.Fragment key={key}>{inner}</React.Fragment>;
  }
}

export function SearchSnippetPreview({
  snippet,
  className,
}: {
  snippet: SearchSnippet;
  className?: string;
}) {
  const isQuote = snippet.blockKind === "quote" || snippet.blockKind === "callout";
  const isTask = snippet.blockKind === "task" || snippet.blockKind === "task-done";

  return (
    <span
      className={cn(
        "line-clamp-2 break-words text-xs leading-relaxed font-normal text-muted-foreground",
        isQuote && "border-l-2 border-brand-purple/45 pl-2",
        snippet.blockKind === "heading" && "font-medium text-foreground/85",
        className,
      )}
    >
      {snippet.badge && (
        <span className="mr-1.5 inline-flex items-center rounded bg-surface px-1 py-px align-baseline font-mono text-[11px] leading-tight text-muted-foreground">
          {snippet.badge}
        </span>
      )}
      {isTask && (
        <span
          aria-hidden="true"
          className={cn(
            "mr-1.5 inline-flex size-3 items-center justify-center rounded-[3px] border align-[-1px] text-[9px] leading-none",
            snippet.blockKind === "task-done"
              ? "border-brand-purple bg-brand-purple text-brand-purple-foreground"
              : "border-muted-foreground/50 bg-transparent",
          )}
        >
          {snippet.blockKind === "task-done" ? "✓" : ""}
        </span>
      )}
      {snippet.runs.map((run, idx) => renderInlineRun(run, `${run.kind}-${idx}`))}
    </span>
  );
}
