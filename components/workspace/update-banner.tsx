"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { MultipleCrossCancelIcon, RefreshIcon } from "@pikaicons/core-free";

import { BrandLogo } from "@/components/shared/brand-logo";
import { Button } from "@/components/ui/button";
import type { UpdateStatus } from "@/lib/auto-updater";

interface UpdateBannerProps {
  status: UpdateStatus;
  installing: boolean;
  onRestartAndUpdate: () => void;
  onDismiss: () => void;
  onOpenReleaseNotes?: () => void;
}

/**
 * Calm, desktop-native bottom-right update prompt shown when a signed update is
 * downloading in the background or ready to install after flushing unsaved edits.
 */
export function UpdateBanner({
  status,
  installing,
  onRestartAndUpdate,
  onDismiss,
  onOpenReleaseNotes,
}: UpdateBannerProps) {
  const isMobileAvailable = status.phase === "available" && Boolean(status.downloadUrl);
  if (status.phase !== "downloading" && status.phase !== "ready" && !isMobileAvailable) {
    return null;
  }

  const isDownloading = status.phase === "downloading";
  const isDeterminate = isDownloading && status.progress !== null;
  const clampedProgress = isDeterminate
    ? Math.max(0, Math.min(100, Math.round(status.progress ?? 0)))
    : null;

  return (
    <aside
      aria-label="App update"
      aria-live="polite"
      className="fixed right-4 bottom-4 z-50 w-[min(22rem,calc(100vw-2rem))] rounded-xl bg-popover p-3.5 text-popover-foreground shadow-lg animate-in fade-in-0 slide-in-from-bottom-2 duration-200 motion-reduce:animate-none"
    >
      <div className="flex items-start gap-3">
        <BrandLogo size={28} className="mt-0.5 rounded-lg" />

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[13px] font-medium leading-tight tracking-[-0.01em] text-foreground">
                {isDownloading
                  ? "Downloading update"
                  : isMobileAvailable
                    ? "New update available"
                    : "Update ready to install"}
              </p>
              <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground tabular-nums">
                Threadboard v{status.version}
              </p>
            </div>

            {isDownloading ? (
              <span className="mt-0.5 shrink-0 text-[11px] font-medium text-foreground tabular-nums">
                {clampedProgress !== null ? `${clampedProgress}%` : "Preparing…"}
              </span>
            ) : null}
          </div>

          {isDownloading ? (
            <div className="mt-3 space-y-2">
              <progress
                aria-label={`Downloading Threadboard v${status.version}`}
                value={clampedProgress ?? undefined}
                max={100}
                className="modus-update-progress block h-1.5 w-full overflow-hidden rounded-full"
              />

              <p className="text-[11px] leading-snug text-muted-foreground">
                Continues in the background while you write.
              </p>
            </div>
          ) : isMobileAvailable ? (
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              Download the latest APK to update this device.
            </p>
          ) : (
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              Your open edits save automatically before restarting.
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss update notification"
          className="-mt-1 -mr-1 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-purple pointer-coarse:min-h-10 pointer-coarse:min-w-10 motion-reduce:transition-none"
        >
          <PikaIcon icon={MultipleCrossCancelIcon} className="size-3.5" aria-hidden="true" />
        </button>
      </div>

      {!isDownloading && (
        <div className="mt-3.5 flex items-center justify-between gap-3 pt-2.5 border-t border-border/70">
          {onOpenReleaseNotes ? (
            <button
              type="button"
              onClick={onOpenReleaseNotes}
              className="cursor-pointer rounded-sm text-[11px] font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-purple pointer-coarse:min-h-10 motion-reduce:transition-none"
            >
              Release notes
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={installing}
              onClick={onDismiss}
              className="h-7 rounded-md px-2.5 text-[11px] font-medium text-muted-foreground hover:bg-surface hover:text-foreground pointer-coarse:min-h-10"
            >
              Later
            </Button>
            {isMobileAvailable && status.phase === "available" && status.downloadUrl ? (
              <Button
                type="button"
                size="xs"
                render={
                  <a
                    href={status.downloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Download Threadboard APK v${status.version}`}
                  />
                }
                className="h-7 shrink-0 gap-1.5 rounded-md bg-brand-purple px-3 text-[11px] font-medium text-brand-purple-foreground hover:bg-brand-purple/90 pointer-coarse:min-h-10"
              >
                Download APK
              </Button>
            ) : (
              <Button
                type="button"
                size="xs"
                disabled={installing}
                onClick={onRestartAndUpdate}
                className="h-7 shrink-0 gap-1.5 rounded-md bg-brand-purple px-3 text-[11px] font-medium text-brand-purple-foreground hover:bg-brand-purple/90 pointer-coarse:min-h-10"
              >
                <PikaIcon
                  icon={RefreshIcon}
                  className={
                    installing ? "size-3 animate-spin motion-reduce:animate-none" : "size-3"
                  }
                  aria-hidden="true"
                />
                {installing ? "Restarting…" : "Restart & update"}
              </Button>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
