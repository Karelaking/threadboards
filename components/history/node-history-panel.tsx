"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  ClockIcon,
  DeleteDustbin01Icon,
  GitBranchIcon,
  MultipleCrossCancelIcon,
  RefreshIcon,
} from "@pikaicons/core-free";
import { cn } from "cn";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  FriendlyRawDiff,
  FriendlyReadableDiff,
  FriendlySideBySideDiff,
  summarizeDiffPlainEnglish,
} from "@/components/history/friendly-diff-view";
import {
  deleteNodeVersionSnapshot,
  forceAddNodeVersionSnapshot,
  listNodeVersionHistory,
  readNodeVersionSnapshot,
  recordNodeVersionSnapshot,
  type NodeVersionEntry,
} from "@/lib/modus-vault";
import { computeTextDiff, type TextDiffResult } from "@/lib/text-diff";
import { convertTvcsDiffToTextDiff, isTvcsNativeAvailable, tvcsDiffTexts } from "@/lib/tvcs-native";

export interface NodeHistoryPanelProps {
  active: boolean;
  filePath: string;
  fileTitle: string;
  currentContent: string;
  /** Returns the freshest editor draft, if different from `currentContent`. */
  getCurrentContent?: () => string;
  onClose: () => void;
  onRestoreContent: (content: string) => void;
}

type CompareWith = "previous" | "current" | (string & {});
type DiffLayout = "readable" | "split" | "raw";
type MobileTab = "diff" | "versions";

/** SSR-safe media query hook for the mobile breakpoint (768px). */
function useIsMobile(): boolean {
  return React.useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia("(max-width: 767px)");
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(max-width: 767px)").matches,
    () => false,
  );
}

export interface NodeHistoryState {
  entries: NodeVersionEntry[];
  diskAvailable: boolean;
  loading: boolean;
  selectedHash: string | null;
  selectedEntry: NodeVersionEntry | null;
  selectedIndex: number;
  previousEntry: NodeVersionEntry | undefined;
  previewContent: string | null;
  /** True once the selected snapshot read has finished, whether or not it succeeded. */
  snapshotReady: boolean;
  previewLoading: boolean;
  error: string | null;
  compareWith: CompareWith;
  effectiveCompareWith: CompareWith;
  diffLayout: DiffLayout;
  mobileTab: MobileTab;
  isMobile: boolean;
  setMobileTab: (tab: MobileTab) => void;
  selectVersion: (hash: string) => void;
  diff: TextDiffResult | null;
  statusMessage: string | null;
  saving: boolean;
  snapshotLabel: string;
  setSnapshotLabel: (value: string) => void;
  setSelectedHash: (hash: string) => void;
  setCompareWith: (value: CompareWith) => void;
  setDiffLayout: (value: DiffLayout) => void;
  saveVersion: () => Promise<void>;
  restoreSelected: () => Promise<void>;
  deleteVersion: (hash: string) => Promise<void>;
  reload: () => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatWordCount(count: number): string {
  return count === 1 ? "1 word" : `${count} words`;
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const now = new Date();
  const time = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.round((startOfToday - startOfDate) / (24 * 60 * 60 * 1000));
  if (dayDiff === 0) return `Today, ${time}`;
  if (dayDiff === 1) return `Yesterday, ${time}`;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function versionLabel(entry: NodeVersionEntry | undefined): string {
  if (!entry) return "Empty file";
  const label = entry.label ? ` · ${entry.label}` : "";
  return `${formatTimestamp(entry.timestamp)}${label}`;
}

/** Shared state for the docked history sidebar and the main-area diff editor. */
export function useNodeHistoryState({
  active,
  filePath,
  currentContent,
  getCurrentContent,
  onClose,
  onRestoreContent,
}: NodeHistoryPanelProps): NodeHistoryState {
  const [entries, setEntries] = React.useState<NodeVersionEntry[]>([]);
  const [diskAvailable, setDiskAvailable] = React.useState(true);
  const [loading, setLoading] = React.useState(false);
  const [loadedFilePath, setLoadedFilePath] = React.useState<string | null>(null);
  const [selectedHash, setSelectedHash] = React.useState<string | null>(null);
  const [previewState, setPreviewState] = React.useState<{
    hash: string;
    content: string | null;
  } | null>(null);
  const [compareWith, setCompareWith] = React.useState<CompareWith>("previous");
  const [diffLayout, setDiffLayout] = React.useState<DiffLayout>("readable");
  const [mobileTab, setMobileTab] = React.useState<MobileTab>("diff");
  const isMobile = useIsMobile();
  const [diffState, setDiffState] = React.useState<{
    key: string;
    base: string | null;
    target: string | null;
    nativeResult: TextDiffResult | null;
  } | null>(null);
  const [snapshotLabel, setSnapshotLabel] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const getLiveContent = React.useCallback(
    () => getCurrentContent?.() ?? currentContent,
    [currentContent, getCurrentContent],
  );

  const applyListResult = React.useCallback(
    (result: { entries: NodeVersionEntry[]; diskAvailable: boolean }) => {
      setDiskAvailable(result.diskAvailable);
      setEntries(result.entries);
      setSelectedHash((prev) => {
        if (prev && result.entries.some((e) => e.hash === prev)) return prev;
        return result.entries[0]?.hash ?? null;
      });
      setError(null);
      setLoadedFilePath(filePath);
      setLoading(false);
    },
    [filePath],
  );

  const applyListError = React.useCallback(
    (err: unknown) => {
      console.error("[threadboard] version history load failed", err);
      setDiskAvailable(false);
      setEntries([]);
      setSelectedHash(null);
      setError(err instanceof Error ? err.message : "Unable to load version history.");
      setLoadedFilePath(filePath);
      setLoading(false);
    },
    [filePath],
  );

  const reload = React.useCallback(async () => {
    setLoading(true);
    setStatusMessage(null);
    try {
      applyListResult(await listNodeVersionHistory(filePath));
    } catch (err) {
      applyListError(err);
    }
  }, [applyListError, applyListResult, filePath]);

  React.useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const refresh = () => {
      void listNodeVersionHistory(filePath).then(
        (result) => {
          if (!cancelled) applyListResult(result);
        },
        (err) => {
          if (!cancelled) applyListError(err);
        },
      );
    };
    refresh();
    const onHistoryUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ path?: string }>).detail;
      if (!detail?.path || detail.path === filePath) {
        refresh();
      }
    };
    window.addEventListener("modus:history-updated", onHistoryUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener("modus:history-updated", onHistoryUpdated);
    };
  }, [active, filePath, applyListResult, applyListError]);

  const snapshotReady = Boolean(selectedHash && previewState?.hash === selectedHash);
  const previewContent = snapshotReady ? (previewState?.content ?? null) : null;
  const previewLoading = Boolean(active && selectedHash && !snapshotReady);

  React.useEffect(() => {
    if (!active || !selectedHash) return;
    let cancelled = false;
    void readNodeVersionSnapshot(selectedHash).then(
      (content) => {
        if (!cancelled) setPreviewState({ hash: selectedHash, content });
      },
      (err) => {
        console.error("[threadboard] version snapshot read failed", selectedHash, err);
        if (!cancelled) setPreviewState({ hash: selectedHash, content: null });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [active, selectedHash]);

  const selectedIndex = entries.findIndex((e) => e.hash === selectedHash);
  const selectedEntry = selectedIndex >= 0 ? entries[selectedIndex] : null;
  const previousEntry = selectedIndex >= 0 ? entries[selectedIndex + 1] : undefined;

  const effectiveCompareWith: CompareWith =
    compareWith !== "previous" &&
    compareWith !== "current" &&
    !entries.some((entry) => entry.hash === compareWith)
      ? "previous"
      : compareWith;

  const baseHash =
    effectiveCompareWith === "previous"
      ? previousEntry?.hash
      : effectiveCompareWith === "current"
        ? null
        : effectiveCompareWith;
  const diffKey = `${selectedHash ?? ""}|${effectiveCompareWith}|${previousEntry?.hash ?? ""}|${snapshotReady ? "ready" : "pending"}`;

  React.useEffect(() => {
    if (!active || !snapshotReady || selectedHash === null) return;
    let cancelled = false;
    const catchNull = (promise: Promise<string | null>) => promise.catch(() => null);
    const basePromise =
      effectiveCompareWith === "current"
        ? Promise.resolve(previewContent ?? "")
        : baseHash
          ? catchNull(readNodeVersionSnapshot(baseHash))
          : Promise.resolve("");
    const targetPromise =
      effectiveCompareWith === "current"
        ? catchNull(Promise.resolve(getLiveContent()))
        : Promise.resolve(previewContent ?? "");
    void Promise.all([basePromise, targetPromise]).then(async ([base, target]) => {
      if (cancelled) return;
      let nativeResult: TextDiffResult | null = null;
      if (base !== null && target !== null && isTvcsNativeAvailable()) {
        try {
          nativeResult = convertTvcsDiffToTextDiff(await tvcsDiffTexts(base, target));
        } catch {
          nativeResult = null;
        }
      }
      if (!cancelled) setDiffState({ key: diffKey, base, target, nativeResult });
    });
    return () => {
      cancelled = true;
    };
  }, [
    active,
    snapshotReady,
    previewContent,
    selectedHash,
    effectiveCompareWith,
    baseHash,
    diffKey,
    getLiveContent,
  ]);

  const diff = React.useMemo(() => {
    if (
      !active ||
      diffState?.key !== diffKey ||
      diffState.base === null ||
      diffState.target === null
    ) {
      return null;
    }
    return diffState.nativeResult ?? computeTextDiff(diffState.base, diffState.target);
  }, [active, diffState, diffKey]);

  const saveVersion = React.useCallback(async () => {
    setSaving(true);
    setStatusMessage(null);
    try {
      const saved = await recordNodeVersionSnapshot(filePath, getLiveContent(), {
        manual: true,
        label: snapshotLabel,
      });
      if (!saved) {
        setStatusMessage("Reconnect your vault folder to save a version.");
        return;
      }
      setSnapshotLabel("");
      await reload();
      setSelectedHash(saved.hash);
      setStatusMessage("Encrypted version saved.");
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : "Unable to save version. Please try again.",
      );
    } finally {
      setSaving(false);
    }
  }, [filePath, getLiveContent, reload, snapshotLabel]);

  const selectVersion = React.useCallback(
    (hash: string) => {
      setSelectedHash(hash);
      if (isMobile) setMobileTab("diff");
    },
    [isMobile],
  );

  const restoreSelected = React.useCallback(async () => {
    if (previewContent === null) return;
    try {
      await forceAddNodeVersionSnapshot(filePath, getLiveContent(), "Before restore");
    } catch {
      // Non-fatal: still allow restoring the selected snapshot
    }
    onRestoreContent(previewContent);
    onClose();
  }, [filePath, getLiveContent, onClose, onRestoreContent, previewContent]);

  const deleteVersion = React.useCallback(
    async (hash: string) => {
      const next = await deleteNodeVersionSnapshot(filePath, hash);
      setEntries(next);
      setSelectedHash((prev) => (prev === hash ? (next[0]?.hash ?? null) : prev));
    },
    [filePath],
  );

  return {
    entries,
    diskAvailable,
    loading: loading || (active && loadedFilePath !== filePath),
    selectedHash,
    selectedEntry,
    selectedIndex,
    previousEntry,
    previewContent,
    snapshotReady,
    previewLoading,
    error,
    compareWith,
    effectiveCompareWith,
    diffLayout,
    mobileTab,
    isMobile,
    setMobileTab,
    selectVersion,
    diff,
    statusMessage,
    saving,
    snapshotLabel,
    setSnapshotLabel,
    setSelectedHash,
    setCompareWith,
    setDiffLayout,
    saveVersion,
    restoreSelected,
    deleteVersion,
    reload,
  };
}

/** Shared save-snapshot form + saved version list used by both desktop sidebar and mobile tab. */
function NodeHistoryListBody({
  state,
  filePath,
  useMobileSelect = false,
}: {
  state: NodeHistoryState;
  filePath: string;
  useMobileSelect?: boolean;
}) {
  const {
    entries,
    diskAvailable,
    loading,
    error,
    selectedHash,
    statusMessage,
    saving,
    snapshotLabel,
    setSnapshotLabel,
    setSelectedHash,
    selectVersion,
    saveVersion,
    deleteVersion,
  } = state;

  return (
    <>
      <div className="shrink-0 border-b border-border/70 px-3 py-2.5 sm:px-3.5">
        <p className="truncate font-mono text-[11px] text-muted-foreground" title={filePath}>
          {filePath}
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void saveVersion();
          }}
          className="mt-2 flex items-center gap-1.5"
        >
          <Input
            value={snapshotLabel}
            onChange={(e) => setSnapshotLabel(e.target.value)}
            placeholder="Name this version…"
            aria-label="Version name"
            className="h-9 min-w-0 flex-1 text-xs md:h-8 pointer-coarse:min-h-10"
            disabled={!diskAvailable || saving}
          />
          <Button
            type="submit"
            size="sm"
            className="h-9 shrink-0 px-3.5 text-xs md:h-8 pointer-coarse:min-h-10"
            disabled={!diskAvailable || saving}
          >
            {saving ? "Saving…" : "Save"}
          </Button>
        </form>
      </div>

      {statusMessage && (
        <output className="block shrink-0 border-b border-border/60 bg-surface/60 px-3 py-1.5 text-[11px] text-muted-foreground">
          {statusMessage}
        </output>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {!diskAvailable ? (
          <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-xs text-muted-foreground">
            <span>{error ?? "Reconnect your vault folder to view or save versions."}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs pointer-coarse:min-h-10"
              onClick={() => void state.reload()}
            >
              Try again
            </Button>
          </div>
        ) : loading ? (
          <div className="px-4 py-8 text-center text-xs text-muted-foreground">
            Loading saved versions…
          </div>
        ) : entries.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-muted-foreground">
            No saved versions yet. Versions are captured automatically as you write.
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {entries.map((entry, idx) => {
              const active = entry.hash === selectedHash;
              return (
                <div
                  key={`${entry.hash}-${entry.timestamp}`}
                  className={cn(
                    "group flex items-start gap-2 rounded-lg border px-2.5 py-2 transition-colors",
                    active
                      ? "border-brand-purple/40 bg-brand-purple-soft/55"
                      : "border-transparent hover:bg-surface/75",
                  )}
                >
                  <button
                    type="button"
                    onClick={() =>
                      useMobileSelect ? selectVersion(entry.hash) : setSelectedHash(entry.hash)
                    }
                    aria-pressed={active}
                    className="min-w-0 flex-1 cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-brand-purple pointer-coarse:min-h-10"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-medium text-foreground">
                        {formatTimestamp(entry.timestamp)}
                      </span>
                      {idx === 0 && !entry.label && (
                        <Badge variant="secondary" className="px-1.5 py-0 text-[11px]">
                          Latest
                        </Badge>
                      )}
                      {entry.label && (
                        <Badge className="bg-brand-purple-soft px-1.5 py-0 text-[11px] font-medium text-brand-purple">
                          {entry.label}
                        </Badge>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground tabular-nums">
                      <span>{formatWordCount(entry.wordCount)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatBytes(entry.size)}</span>
                    </div>
                  </button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Delete version from ${formatTimestamp(entry.timestamp)}`}
                    onClick={() => void deleteVersion(entry.hash)}
                    className="shrink-0 opacity-60 hover:text-destructive hover:opacity-100 pointer-coarse:min-h-10 pointer-coarse:min-w-10"
                  >
                    <PikaIcon icon={DeleteDustbin01Icon} aria-hidden="true" />
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-border/70 px-3 py-2 text-[11px] text-muted-foreground">
        Saved privately on this device
      </div>
    </>
  );
}

/** Main page area: calm, non-technical visual comparison between two versions of a file. */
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
