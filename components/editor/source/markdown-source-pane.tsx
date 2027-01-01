"use client";

import * as React from "react";

export interface MarkdownSourcePaneProps {
  rawSource: string;
  isPageLocked: boolean;
  showLineNumbers: boolean;
  onChangeRaw: (nextRaw: string) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
}

export const MarkdownSourcePane = React.memo(function MarkdownSourcePane({
  rawSource,
  isPageLocked,
  showLineNumbers,
  onChangeRaw,
  onKeyDown,
}: MarkdownSourcePaneProps) {
  const gutterRef = React.useRef<HTMLDivElement | null>(null);
  const lineCount = React.useMemo(() => rawSource.split("\n").length, [rawSource]);

  return (
    <div className="flex flex-col gap-2 border-t border-border/70 bg-surface/35 px-2 py-3 sm:px-3">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span className="font-medium text-foreground">Markdown source</span>
        <span className="font-mono text-[11px] tabular-nums">
          {lineCount} lines · Synced with blocks
        </span>
      </div>
      {showLineNumbers ? (
        <div className="flex h-[min(70vh,42rem)] w-full overflow-hidden rounded-lg border border-border bg-background focus-within:ring-2 focus-within:ring-brand-purple">
          <div
            ref={gutterRef}
            aria-hidden="true"
            className="shrink-0 overflow-hidden border-r border-border/70 bg-surface/55 py-3 pr-2.5 pb-6 pl-2 text-right font-mono text-[13px] leading-[1.6] text-muted-foreground/55 tabular-nums select-none"
          >
            {Array.from({ length: lineCount }, (_, idx) => (
              <div key={idx} className="h-[1.6em]">
                {idx + 1}
              </div>
            ))}
          </div>
          <textarea
            value={rawSource}
            readOnly={isPageLocked}
            aria-label="Raw Markdown source editor"
            wrap="off"
            onChange={(e) => onChangeRaw(e.target.value)}
            onKeyDown={onKeyDown}
            onScroll={(e) => {
              if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop;
            }}
            spellCheck={false}
            className="h-full w-full flex-1 resize-none overflow-auto bg-transparent px-3 py-3 pb-6 font-mono text-[13px] leading-[1.6] whitespace-pre text-foreground outline-none"
          />
        </div>
      ) : (
        <textarea
          value={rawSource}
          readOnly={isPageLocked}
          aria-label="Raw Markdown source editor"
          onChange={(e) => onChangeRaw(e.target.value)}
          onKeyDown={onKeyDown}
          rows={22}
          spellCheck={false}
          className="min-h-104 w-full resize-y rounded-lg border border-border bg-background p-3 font-mono text-[13px] leading-[1.6] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-brand-purple"
        />
      )}
    </div>
  );
});
