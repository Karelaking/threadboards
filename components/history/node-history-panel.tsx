"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  ClockIcon,
  GitBranchIcon,
  MultipleCrossCancelIcon,
  RefreshIcon,
} from "@pikaicons/core-free";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  FriendlyRawDiff,
  FriendlyReadableDiff,
  FriendlySideBySideDiff,
  summarizeDiffPlainEnglish,
} from "@/components/history/friendly-diff-view";
import { NodeHistoryListBody } from "@/components/history/node-history-list-body";
import {
  type NodeHistoryPanelProps,
  type NodeHistoryState,
  useNodeHistoryState,
  versionLabel,
} from "@/components/history/use-node-history-state";
import { cn } from "cn";

export { type NodeHistoryPanelProps, type NodeHistoryState, useNodeHistoryState };

export function NodeHistoryDiffView({
  state,
  filePath,
  fileTitle,
  onClose,
}: {
  state: NodeHistoryState;
  filePath: string;
  fileTitle: string;
  onClose: () => void;
}) {
  const {
    entries,
    diskAvailable,
    loading,
    selectedHash,
    selectedEntry,
    previousEntry,
    previewContent,
    snapshotReady,
    previewLoading,
    error,
    effectiveCompareWith,
    diffLayout,
    mobileTab,
    isMobile,
    setMobileTab,
    diff,
    setCompareWith,
    setDiffLayout,
    restoreSelected,
  } = state;
  const compareOptions = entries.filter((entry) => entry.hash !== selectedHash);
  const leftLabel =
    effectiveCompareWith === "current"
      ? selectedEntry
        ? versionLabel(selectedEntry)
        : "Selected version"
      : effectiveCompareWith === "previous"
        ? previousEntry
          ? versionLabel(previousEntry)
          : "Empty note"
        : versionLabel(entries.find((e) => e.hash === effectiveCompareWith));
  const rightLabel =
    effectiveCompareWith === "current"
      ? "Current note"
      : selectedEntry
        ? versionLabel(selectedEntry)
        : "Selected version";
  const showMobileVersions = isMobile && mobileTab === "versions";

  return (
    <section
      aria-label="Version comparison"
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-background"
    >
      {/* Calm minimal header matching the Notes & Canvas top bar */}
      <div className="flex min-h-12 shrink-0 items-center justify-between gap-2 border-b border-border bg-background px-3 py-2 sm:min-h-11 sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand-purple-soft text-brand-purple">
            <PikaIcon icon={GitBranchIcon} className="size-3.5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-heading text-sm font-semibold tracking-tight text-foreground">
              {fileTitle.trim() || "Untitled"}
            </h1>
            <p className="truncate text-[11px] text-muted-foreground" title={filePath}>
              {diff ? summarizeDiffPlainEnglish(diff) : "Comparing saved versions"}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Button
            type="button"
            size="sm"
            disabled={previewContent === null || previewLoading}
            onClick={() => void restoreSelected()}
            className="h-9 gap-1.5 rounded-lg px-2.5 text-xs sm:h-8 sm:px-3 pointer-coarse:min-h-10"
          >
            <PikaIcon icon={RefreshIcon} className="size-3.5" aria-hidden="true" />
            <span className="sm:hidden">Restore</span>
            <span className="hidden sm:inline">Restore this version</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Close version history and return to editor"
            onClick={onClose}
            className="size-9 text-muted-foreground hover:text-foreground sm:size-8 pointer-coarse:min-h-10 pointer-coarse:min-w-10"
          >
            <PikaIcon icon={MultipleCrossCancelIcon} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {/* Mobile-only segmented switcher so diff and version list each get 100% phone width */}
      <div
        role="tablist"
        aria-label="Version history view"
        className="flex shrink-0 items-center gap-1 border-b border-border/70 bg-surface/40 p-1.5 md:hidden"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "diff"}
          onClick={() => setMobileTab("diff")}
          className={cn(
            "flex min-h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple pointer-coarse:min-h-10",
            mobileTab === "diff"
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <PikaIcon icon={GitBranchIcon} className="size-3.5" aria-hidden="true" />
          <span>Comparison</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "versions"}
          onClick={() => setMobileTab("versions")}
          className={cn(
            "flex min-h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple pointer-coarse:min-h-10",
            mobileTab === "versions"
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <PikaIcon icon={ClockIcon} className="size-3.5" aria-hidden="true" />
          <span>Versions</span>
          {entries.length > 0 && (
            <Badge variant="secondary" className="px-1.5 py-0 text-[11px] tabular-nums">
              {entries.length}
            </Badge>
          )}
        </button>
      </div>

      {showMobileVersions ? (
        <div className="flex min-h-0 flex-1 flex-col bg-background md:hidden">
          <NodeHistoryListBody state={state} filePath={filePath} useMobileSelect />
        </div>
      ) : (
        <>
          {/* Friendly comparison bar */}
          <div className="flex flex-col gap-2 border-b border-border/70 bg-surface/45 px-3 py-2 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-4">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <label className="flex w-full items-center gap-2 text-[11px] font-medium text-muted-foreground sm:w-auto">
                <span className="shrink-0">Compare with</span>
                <select
                  aria-label="Compare versions"
                  value={effectiveCompareWith}
                  onChange={(e) => setCompareWith(e.target.value)}
                  className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-card px-2 text-xs font-normal text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple sm:h-7 sm:max-w-64 sm:flex-none pointer-coarse:min-h-10"
                >
                  <option value="previous">
                    {previousEntry ? `Previous (${versionLabel(previousEntry)})` : "Empty start"}
                  </option>
                  <option value="current">Current live note</option>
                  {compareOptions.map((entry) => (
                    <option key={entry.hash} value={entry.hash}>
                      {versionLabel(entry)}
                    </option>
                  ))}
                </select>
              </label>
              {selectedEntry && (
                <span className="hidden truncate rounded-full bg-card px-2.5 py-0.5 text-[11px] text-muted-foreground ring-1 ring-border/70 sm:inline">
                  Viewing {versionLabel(selectedEntry)}
                </span>
              )}
            </div>

            <div
              aria-label="Comparison style"
              className="flex w-full items-center gap-0.5 rounded-lg border border-border/70 bg-card p-0.5 text-[11px] sm:w-auto"
            >
              {(
                [
                  { id: "readable", label: "Readable" },
                  { id: "split", label: "Side by side" },
                  { id: "raw", label: "Raw" },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setDiffLayout(mode.id)}
                  aria-pressed={diffLayout === mode.id}
                  className={cn(
                    "flex min-h-8 flex-1 cursor-pointer items-center justify-center rounded-md px-2.5 py-1 font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple sm:min-h-0 sm:flex-none pointer-coarse:min-h-9",
                    diffLayout === mode.id
                      ? "bg-brand-purple-soft text-brand-purple"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>

          {diff?.truncated && (
            <div className="shrink-0 border-b border-border/60 bg-amber-500/10 px-4 py-1.5 text-[11px] text-amber-800 dark:text-amber-200">
              Simplified comparison view for a very large file.
            </div>
          )}

          {!diskAvailable ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2.5 px-6 text-center text-xs text-muted-foreground">
              <span>{error ?? "Reconnect your vault folder to view saved versions."}</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="pointer-coarse:min-h-10"
                onClick={() => void state.reload()}
              >
                Try again
              </Button>
            </div>
          ) : loading || previewLoading ? (
            <div className="flex flex-1 items-center justify-center px-6 text-xs text-muted-foreground">
              Loading comparison…
            </div>
          ) : entries.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-6 text-center">
              <p className="text-sm font-medium text-foreground">No saved versions yet</p>
              <p className="max-w-sm text-xs text-muted-foreground">
                Your versions are captured automatically as you edit. You can also save a named
                snapshot in the sidebar.
              </p>
            </div>
          ) : !snapshotReady || previewContent === null ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-6 text-center">
              <p className="text-sm font-medium text-foreground">Could not open this snapshot</p>
              <p className="text-xs text-muted-foreground">
                Select another saved version from the sidebar to compare.
              </p>
            </div>
          ) : diff === null ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2.5 px-6 text-center text-xs text-muted-foreground">
              <span>Unable to compare these two versions right now.</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="pointer-coarse:min-h-10"
                onClick={() => void state.reload()}
              >
                Try again
              </Button>
            </div>
          ) : diffLayout === "split" ? (
            <FriendlySideBySideDiff diff={diff} leftTitle={leftLabel} rightTitle={rightLabel} />
          ) : diffLayout === "raw" ? (
            <FriendlyRawDiff diff={diff} />
          ) : (
            <FriendlyReadableDiff diff={diff} />
          )}
        </>
      )}
    </section>
  );
}

/** Docked right sidebar listing every saved version snapshot for the active node (md+ only). */
export function NodeHistorySidebar({
  state,
  filePath,
  onClose,
}: {
  state: NodeHistoryState;
  filePath: string;
  onClose: () => void;
}) {
  const { entries } = state;

  return (
    <aside
      aria-label="Version history"
      className="hidden w-72 shrink-0 flex-col border-l border-border bg-background md:flex lg:w-80"
    >
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <PikaIcon
            icon={ClockIcon}
            className="size-4 shrink-0 text-brand-purple"
            aria-hidden="true"
          />
          <h2 className="truncate text-[13px] font-semibold text-foreground">History</h2>
          {entries.length > 0 && (
            <Badge variant="secondary" className="text-[11px] tabular-nums">
              {entries.length}
            </Badge>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Close version history"
          onClick={onClose}
        >
          <PikaIcon icon={MultipleCrossCancelIcon} aria-hidden="true" />
        </Button>
      </div>

      <NodeHistoryListBody state={state} filePath={filePath} />
    </aside>
  );
}
