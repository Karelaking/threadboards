"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { MultipleCrossCancelIcon } from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import { FriendlySideBySideDiff } from "@/components/history/friendly-diff-view";
import { computeTextDiff } from "@/lib/text-diff";
import { mergeThreeWay, type ExternalConflict } from "@/lib/vault-external-sync";

export interface ExternalConflictDiffViewProps {
  conflict: ExternalConflict;
  onClose: () => void;
  onSaveMerged: (content: string) => void;
}

/**
 * Two-mode conflict workspace: compare the external and Threadboard versions
 * using the same diff renderer as the version-history sidebar, or edit the
 * 3-way automatic merge before saving it.
 */
export function ExternalConflictDiffView({
  conflict,
  onClose,
  onSaveMerged,
}: ExternalConflictDiffViewProps) {
  const initialMerge = React.useMemo(
    () =>
      mergeThreeWay(
        conflict.baseline?.content ?? "",
        conflict.localContent,
        conflict.external.content,
      ),
    [conflict],
  );
  const [mode, setMode] = React.useState<"compare" | "merge">("compare");
  const [merged, setMerged] = React.useState(initialMerge.content);

  const diff = React.useMemo(
    () => computeTextDiff(conflict.external.content, conflict.localContent),
    [conflict],
  );
  const fileName = conflict.path.split("/").pop() ?? conflict.path;
  const hasMarkers = /^<<<<<<< THREADBOARD \(your edits\)$/m.test(merged);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-background">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground">
              Resolve conflict · {fileName}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {initialMerge.clean
                ? "Both sides changed different lines and merged automatically."
                : `${initialMerge.conflictCount} overlapping change${initialMerge.conflictCount === 1 ? "" : "s"} — edit the markers below before saving.`}
            </p>
          </div>
          <div className="flex items-center rounded-md border border-border bg-muted/40 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMode("compare")}
              className={`min-h-7 cursor-pointer rounded px-2.5 font-medium ${
                mode === "compare"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Compare
            </button>
            <button
              type="button"
              onClick={() => setMode("merge")}
              className={`min-h-7 cursor-pointer rounded px-2.5 font-medium ${
                mode === "merge"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Merge editor
            </button>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {mode === "merge" && (
            <Button
              type="button"
              size="xs"
              variant="default"
              disabled={hasMarkers}
              onClick={() => onSaveMerged(merged)}
            >
              Save merged version
            </Button>
          )}
          <Button type="button" size="xs" variant="ghost" onClick={onClose}>
            <PikaIcon icon={MultipleCrossCancelIcon} aria-hidden="true" />
            Close
          </Button>
        </div>
      </div>

      {mode === "compare" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <FriendlySideBySideDiff
            diff={diff}
            leftTitle="External (on disk)"
            rightTitle="Threadboard (your edits)"
          />
          <div className="flex shrink-0 justify-end border-t border-border px-3 py-2 sm:px-5">
            <Button type="button" size="xs" variant="outline" onClick={() => setMode("merge")}>
              Open merge editor
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col p-3 sm:p-5">
          <textarea
            aria-label={`Merged content for ${fileName}`}
            value={merged}
            onChange={(e) => setMerged(e.target.value)}
            spellCheck={false}
            className="min-h-0 w-full flex-1 resize-none rounded-lg border border-border bg-card p-3 font-mono text-[13px] leading-relaxed text-foreground outline-none focus-visible:border-brand-purple"
          />
          {hasMarkers && (
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
              Resolve the conflict markers (&lt;&lt;&lt;&lt;&lt;&lt;&lt;, =======,
              &gt;&gt;&gt;&gt;&gt;&gt;&gt;) before saving.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
