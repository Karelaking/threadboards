"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  DownloadBarDownIcon,
  MultipleCrossCancelIcon,
  RefreshIcon,
} from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import type { UpdateStatus } from "@/lib/auto-updater";

interface UpdateBannerProps {
  status: UpdateStatus;
  installing: boolean;
  onRestartAndUpdate: () => void;
  onDismiss: () => void;
}

/**
 * Calm, non-intrusive bottom-right prompt shown only when a signed desktop update
 * is downloading or fully ready to install after flushing unsaved edits.
 */
export function UpdateBanner({
  status,
  installing,
  onRestartAndUpdate,
  onDismiss,
}: UpdateBannerProps) {
  if (status.phase !== "downloading" && status.phase !== "ready") {
    return null;
  }

  return (
    <output
      aria-live="polite"
      className="fixed right-4 bottom-4 z-50 flex max-w-sm items-center gap-3 rounded-xl border border-border bg-card/95 px-3.5 py-2.5 text-xs text-foreground shadow-lg backdrop-blur-md"
    >
      <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand-purple-soft text-brand-purple">
        <PikaIcon
          icon={status.phase === "ready" ? RefreshIcon : DownloadBarDownIcon}
          className={installing ? "size-3.5 animate-spin motion-reduce:animate-none" : "size-3.5"}
          aria-hidden="true"
        />
      </span>

      <div className="min-w-0 flex-1">
        {status.phase === "downloading" ? (
          <>
            <p className="truncate font-medium text-foreground">
              Downloading v{status.version}
            </p>
            <p className="text-[11px] text-muted-foreground tabular-nums">
              {status.progress !== null ? `${status.progress}% complete` : "Preparing update…"}
            </p>
          </>
        ) : (
          <>
            <p className="truncate font-medium text-foreground">
              Threadboard v{status.version} ready
            </p>
            <p className="text-[11px] text-muted-foreground">
              Unsaved edits flush safely before restart.
            </p>
          </>
        )}
      </div>

      {status.phase === "ready" && (
        <Button
          type="button"
          size="xs"
          disabled={installing}
          onClick={onRestartAndUpdate}
          className="h-7 shrink-0 rounded-md bg-brand-purple px-2.5 text-[11px] font-medium text-brand-purple-foreground hover:bg-brand-purple/90"
        >
          {installing ? "Restarting…" : "Restart"}
        </Button>
      )}

      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss update notification"
        className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple motion-reduce:transition-none"
      >
        <PikaIcon icon={MultipleCrossCancelIcon} className="size-3.5" aria-hidden="true" />
      </button>
    </output>
  );
}
