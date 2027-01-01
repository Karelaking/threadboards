"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { AlertCircleIcon } from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";

export interface DiskSyncBannerProps {
  vaultName: string;
  pendingDiskSync: boolean;
  onResumeSync: () => void;
}

/** One-click disk sync resume strip shown when browser storage permission was reset. */
export function DiskSyncBanner({ vaultName, pendingDiskSync, onResumeSync }: DiskSyncBannerProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/45 px-3 py-1.5 text-xs text-foreground sm:px-4"
    >
      <span className="min-w-0 truncate text-muted-foreground">
        {pendingDiskSync
          ? `Unsynced edits cached for ${vaultName}.`
          : `Disk sync paused for ${vaultName} — loaded from browser cache.`}
      </span>
      <Button type="button" size="xs" variant="outline" onClick={onResumeSync} className="shrink-0">
        Resume sync
      </Button>
    </div>
  );
}

export interface WorkspaceErrorBannerProps {
  error: string;
  needsPermissionRecovery: boolean;
  onReconnectDisk: () => void;
  onRefreshVault: () => void;
  onDismiss: () => void;
}

/** Dismissible alert banner for vault I/O, permission, or deletion errors. */
export function WorkspaceErrorBanner({
  error,
  needsPermissionRecovery,
  onReconnectDisk,
  onRefreshVault,
  onDismiss,
}: WorkspaceErrorBannerProps) {
  const showReconnect = needsPermissionRecovery || /permission|access/i.test(error);
  return (
    <div
      role="alert"
      className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2 text-xs text-destructive sm:mx-6"
    >
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <PikaIcon icon={AlertCircleIcon} className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 wrap-break-word">{error}</span>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {showReconnect ? (
          <button
            type="button"
            onClick={onReconnectDisk}
            className="min-h-7 cursor-pointer rounded px-1.5 font-medium underline underline-offset-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple"
          >
            Reconnect disk
          </button>
        ) : (
          <button
            type="button"
            onClick={onRefreshVault}
            className="min-h-7 cursor-pointer rounded px-1.5 font-medium underline underline-offset-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple"
          >
            {error.toLowerCase().includes("does not support deleting") ? "Refresh" : "Sync disk"}
          </button>
        )}
        <button
          type="button"
          onClick={onDismiss}
          className="min-h-7 cursor-pointer rounded px-1.5 font-medium text-foreground/85 hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple"
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}
