"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { AlertCircleIcon, RefreshIcon } from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import type { ExternalConflict } from "@/lib/vault-external-sync";

export interface ExternalConflictBarProps {
  conflict: ExternalConflict;
  open: boolean;
  onExpand: () => void;
  onKeepExternal: () => void;
  onKeepLocal: () => void;
  onCompareMerge: () => void;
}

/**
 * Compact, non-blocking inline banner for genuine concurrent edits.
 * Never takes focus and never blocks the editor; autosave stays paused until
 * one of the three explicit resolutions is chosen.
 */
export function ExternalConflictBar({
  conflict,
  open,
  onExpand,
  onKeepExternal,
  onKeepLocal,
  onCompareMerge,
}: ExternalConflictBarProps) {
  if (!open) {
    return (
      <div className="flex shrink-0 justify-end px-3 sm:px-4">
        <button
          type="button"
          onClick={onExpand}
          className="inline-flex min-h-7 cursor-pointer items-center gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 text-xs font-medium text-amber-700 hover:bg-amber-500/15 focus-visible:outline-2 focus-visible:outline-brand-purple dark:text-amber-300"
        >
          <PikaIcon icon={AlertCircleIcon} className="size-3.5" aria-hidden="true" />1 conflict
          needs attention
        </button>
      </div>
    );
  }

  const fileName = conflict.path.split("/").pop() ?? conflict.path;
  return (
    <section
      aria-label="External file conflict"
      className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-foreground sm:px-4"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <PikaIcon
          icon={AlertCircleIcon}
          className="size-4 shrink-0 text-amber-600 dark:text-amber-400"
          aria-hidden="true"
        />
        <span className="min-w-0 truncate">
          <strong className="font-medium">{fileName}</strong> changed on disk while you were
          editing. Autosave is paused — both versions are saved in history.
        </span>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        <Button type="button" size="xs" variant="default" onClick={onKeepExternal}>
          Keep external
        </Button>
        <Button type="button" size="xs" variant="outline" onClick={onKeepLocal}>
          Keep Threadboard
        </Button>
        <Button type="button" size="xs" variant="ghost" onClick={onCompareMerge}>
          <PikaIcon icon={RefreshIcon} aria-hidden="true" />
          Compare / merge
        </Button>
        <button
          type="button"
          onClick={onExpand}
          className="min-h-7 cursor-pointer rounded px-1.5 font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple"
        >
          Dismiss
        </button>
      </div>
    </section>
  );
}

export interface ExternalSyncNoticeBarProps {
  message: string;
}

/** Quiet one-line status strip when an external edit was auto-accepted. */
export function ExternalSyncNoticeBar({ message }: ExternalSyncNoticeBarProps) {
  return (
    <output
      aria-live="polite"
      className="flex shrink-0 items-center gap-1.5 border-b border-border/60 bg-muted/35 px-3 py-1 text-[11px] text-muted-foreground sm:px-4"
    >
      <PikaIcon icon={RefreshIcon} className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 truncate">{message}</span>
    </output>
  );
}
