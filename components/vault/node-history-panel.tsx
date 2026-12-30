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
  deleteNodeVersionSnapshot,
  forceAddNodeVersionSnapshot,
  listNodeVersionHistory,
  readNodeVersionSnapshot,
  recordNodeVersionSnapshot,
  type NodeVersionEntry,
} from "@/lib/modus-vault";
import {
  computeTextDiff,
  type DiffHunk,
  type DiffLine,
  type DiffWordSegment,
  type TextDiffResult,
} from "@/lib/text-diff";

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
type DiffLayout = "unified" | "split";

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
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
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
  const [diffLayout, setDiffLayout] = React.useState<DiffLayout>("unified");
  const [diffState, setDiffState] = React.useState<{
    key: string;
    base: string | null;
    target: string | null;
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
    void listNodeVersionHistory(filePath).then(
      (result) => {
        if (!cancelled) applyListResult(result);
      },
      (err) => {
        if (!cancelled) applyListError(err);
      },
    );
    return () => {
      cancelled = true;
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
    void Promise.all([basePromise, targetPromise]).then(([base, target]) => {
      if (!cancelled) setDiffState({ key: diffKey, base, target });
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
    return computeTextDiff(diffState.base, diffState.target);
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

function DiffSegments({ segments }: { segments?: DiffWordSegment[] }) {
  if (!segments || segments.length === 0) return <> </>;
  return (
    <>
      {segments.map((segment, idx) => {
        if (segment.type === "equal")
          return <React.Fragment key={idx}>{segment.text}</React.Fragment>;
        const highlight =
          segment.type === "add"
            ? "rounded-[2px] bg-emerald-500/30 dark:bg-emerald-400/30"
            : "rounded-[2px] bg-red-500/30 dark:bg-red-400/30";
        return (
          <mark key={idx} className={cn("text-inherit", highlight)}>
            {segment.text}
          </mark>
        );
      })}
    </>
  );
}

interface SplitRow {
  key: string;
  hunkHeader?: string;
  left?: DiffLine;
  right?: DiffLine;
}

function buildSplitRows(hunks: DiffHunk[]): SplitRow[] {
  const rows: SplitRow[] = [];
  for (let h = 0; h < hunks.length; h++) {
    const hunk = hunks[h];
    rows.push({ key: `hunk-${h}`, hunkHeader: hunk.header });
    const lines = hunk.lines;
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (line.type === "equal") {
        rows.push({ key: `eq-${h}-${i}`, left: line, right: line });
        i++;
        continue;
      }
      const removed: DiffLine[] = [];
      const added: DiffLine[] = [];
      while (i < lines.length && lines[i].type !== "equal") {
        const current = lines[i++];
        if (current.type === "remove") removed.push(current);
        else if (current.type === "add") added.push(current);
      }
      const count = Math.max(removed.length, added.length);
      for (let p = 0; p < count; p++) {
        rows.push({ key: `chg-${h}-${i}-${p}`, left: removed[p], right: added[p] });
      }
    }
  }
  return rows;
}

/** VS Code-style unified diff with line numbers, change gutter, hunk headers and word highlights. */
function UnifiedDiffView({ diff }: { diff: TextDiffResult }) {
  if (diff.hunks.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center px-6 py-12 text-xs text-muted-foreground">
        No differences between these versions.
      </div>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-auto bg-background font-mono text-[12px] leading-[20px]">
      <table className="w-full border-collapse">
        <colgroup>
          <col className="w-12" />
          <col className="w-12" />
          <col className="w-6" />
          <col />
        </colgroup>
        <tbody>
          {diff.hunks.map((hunk, hIdx) => (
            <React.Fragment key={`hunk-${hIdx}`}>
              <tr className="border-y border-sky-500/20 bg-sky-500/10 text-sky-800 dark:text-sky-200">
                <td colSpan={4} className="px-3 py-0.5 select-none">
                  {hunk.header}
                </td>
              </tr>
              {hunk.lines.map((line, lIdx) => {
                const isAdd = line.type === "add";
                const isRemove = line.type === "remove";
                const rowClass = isAdd
                  ? "bg-emerald-500/10 text-emerald-950 dark:text-emerald-100"
                  : isRemove
                    ? "bg-red-500/10 text-red-950 dark:text-red-100"
                    : "text-foreground";
                const gutterClass = isAdd
                  ? "bg-emerald-500/20 text-emerald-800 dark:text-emerald-200"
                  : isRemove
                    ? "bg-red-500/20 text-red-800 dark:text-red-200"
                    : "text-muted-foreground/60";
                return (
                  <tr key={`${hIdx}-${lIdx}`} className={rowClass}>
                    <td
                      className={cn(
                        "border-r border-border/40 px-2 text-right tabular-nums select-none",
                        gutterClass,
                      )}
                    >
                      {line.oldLine ?? ""}
                    </td>
                    <td
                      className={cn(
                        "border-r border-border/40 px-2 text-right tabular-nums select-none",
                        gutterClass,
                      )}
                    >
                      {line.newLine ?? ""}
                    </td>
                    <td className={cn("px-1 text-center select-none", gutterClass)}>
                      {isAdd ? "+" : isRemove ? "-" : " "}
                    </td>
                    <td className="whitespace-pre-wrap break-words pr-4">
                      {line.type === "equal" ? (
                        line.text || " "
                      ) : (
                        <DiffSegments segments={line.wordSegments} />
                      )}
                    </td>
                  </tr>
                );
              })}
            </React.Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SplitDiffSide({ line, side }: { line?: DiffLine; side: "left" | "right" }) {
  if (!line) {
    return (
      <td className="w-1/2 border-r border-border/60 bg-muted/20">
        <table className="w-full table-fixed border-collapse">
          <colgroup>
            <col className="w-10" />
            <col className="w-5" />
            <col />
          </colgroup>
          <tbody>
            <tr>
              <td className="border-r border-border/30 px-2 text-right select-none" />
              <td className="px-1 text-center select-none" />
              <td className="pr-2"> </td>
            </tr>
          </tbody>
        </table>
      </td>
    );
  }
  const isAdd = line.type === "add";
  const isRemove = line.type === "remove";
  const rowBg =
    isAdd && side === "right"
      ? "bg-emerald-500/10 text-emerald-950 dark:text-emerald-100"
      : isRemove && side === "left"
        ? "bg-red-500/10 text-red-950 dark:text-red-100"
        : "text-foreground";
  const gutterBg =
    isAdd && side === "right"
      ? "bg-emerald-500/20 text-emerald-800 dark:text-emerald-200"
      : isRemove && side === "left"
        ? "bg-red-500/20 text-red-800 dark:text-red-200"
        : "text-muted-foreground/60";
  const marker = isAdd ? "+" : isRemove ? "-" : " ";
  return (
    <td className={cn("w-1/2 border-r border-border/60", side === "right" && "border-r-0", rowBg)}>
      <table className="w-full table-fixed border-collapse">
        <colgroup>
          <col className="w-10" />
          <col className="w-5" />
          <col />
        </colgroup>
        <tbody>
          <tr>
            <td
              className={cn(
                "border-r border-border/30 px-2 text-right tabular-nums select-none",
                gutterBg,
              )}
            >
              {(side === "left" ? line.oldLine : line.newLine) ?? ""}
            </td>
            <td className={cn("px-1 text-center select-none", gutterBg)}>{marker}</td>
            <td className="whitespace-pre-wrap break-words pr-2">
              {line.type === "equal" ? (
                line.text || " "
              ) : (
                <DiffSegments segments={line.wordSegments} />
              )}
            </td>
          </tr>
        </tbody>
      </table>
    </td>
  );
}

function SplitDiffView({ diff }: { diff: TextDiffResult }) {
  if (diff.hunks.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center px-6 py-12 text-xs text-muted-foreground">
        No differences between these versions.
      </div>
    );
  }
  const rows = buildSplitRows(diff.hunks);
  return (
    <div className="min-h-0 flex-1 overflow-auto bg-background font-mono text-[12px] leading-[20px]">
      <table className="w-full border-collapse table-fixed">
        <tbody>
          {rows.map((row) =>
            row.hunkHeader ? (
              <tr
                key={row.key}
                className="border-y border-sky-500/20 bg-sky-500/10 text-sky-800 dark:text-sky-200"
              >
                <td colSpan={2} className="px-3 py-0.5 select-none">
                  {row.hunkHeader}
                </td>
              </tr>
            ) : (
              <tr key={row.key}>
                <SplitDiffSide line={row.left} side="left" />
                <SplitDiffSide line={row.right} side="right" />
              </tr>
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Main page area: VS Code-style diff editor for the selected version. */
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
    diff,
    setCompareWith,
    setDiffLayout,
    restoreSelected,
  } = state;
  const compareOptions = entries.filter((entry) => entry.hash !== selectedHash);

  return (
    <section
      aria-label="Version diff editor"
      className="flex min-h-0 flex-1 flex-col bg-background"
    >
      {/* Editor tab strip */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border bg-muted/40 px-2">
        <div className="flex min-w-0 items-center gap-1">
          <div className="flex h-9 max-w-72 items-center gap-2 border-t-2 border-brand-purple bg-background px-3 text-xs text-foreground">
            <PikaIcon
              icon={GitBranchIcon}
              className="size-3.5 shrink-0 text-brand-purple"
              aria-hidden="true"
            />
            <span className="truncate font-medium">{fileTitle.trim() || "Untitled"}</span>
            <span className="text-[10px] text-muted-foreground">Version diff</span>
            <button
              type="button"
              aria-label="Close version diff and return to editor"
              onClick={onClose}
              className="ml-1 cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <PikaIcon icon={MultipleCrossCancelIcon} className="size-3" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {diff && (
            <span className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
              <span className="text-emerald-700 dark:text-emerald-300">+{diff.additions}</span>
              <span className="text-red-700 dark:text-red-300">-{diff.deletions}</span>
            </span>
          )}
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={previewContent === null || previewLoading}
            onClick={() => void restoreSelected()}
          >
            <PikaIcon icon={RefreshIcon} data-icon="inline-start" />
            Restore version
          </Button>
        </div>
      </div>

      {/* Diff toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-surface/40 px-3 py-1.5 text-[11px]">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="truncate font-mono text-muted-foreground" title={filePath}>
            {filePath}
          </span>
          <label className="flex items-center gap-1.5 text-muted-foreground">
            <span>Compare</span>
            <select
              aria-label="Compare versions"
              value={effectiveCompareWith}
              onChange={(e) => setCompareWith(e.target.value)}
              className="h-7 max-w-72 rounded-md border border-border bg-background px-1.5 text-[11px] text-foreground"
            >
              <option value="previous">
                {previousEntry
                  ? `Previous → selected (${versionLabel(previousEntry)})`
                  : "Empty file → selected"}
              </option>
              <option value="current">Selected → current file</option>
              {compareOptions.map((entry) => (
                <option key={entry.hash} value={entry.hash}>
                  {versionLabel(entry)} → selected
                </option>
              ))}
            </select>
          </label>
          <div
            aria-label="Diff layout"
            className="flex items-center gap-0.5 rounded-md border border-border/70 bg-muted/30 p-0.5"
          >
            <button
              type="button"
              onClick={() => setDiffLayout("unified")}
              aria-pressed={diffLayout === "unified"}
              className={cn(
                "cursor-pointer rounded px-2 py-0.5 transition-colors",
                diffLayout === "unified"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Unified
            </button>
            <button
              type="button"
              onClick={() => setDiffLayout("split")}
              aria-pressed={diffLayout === "split"}
              className={cn(
                "cursor-pointer rounded px-2 py-0.5 transition-colors",
                diffLayout === "split"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Split
            </button>
          </div>
        </div>
        {selectedEntry && (
          <span className="truncate font-mono text-muted-foreground">
            Selected: {versionLabel(selectedEntry)}
          </span>
        )}
      </div>

      {diff?.truncated && (
        <div className="shrink-0 border-b border-border/60 bg-amber-500/10 px-3 py-1 text-[11px] text-amber-800 dark:text-amber-200">
          Diff is truncated for very large files; showing the leading 1,500 lines.
        </div>
      )}

      {!diskAvailable ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center text-xs text-muted-foreground">
          <span>
            {error ?? "Reconnect your vault folder to inspect encrypted version history."}
          </span>
          <Button type="button" size="xs" variant="outline" onClick={() => void state.reload()}>
            Retry
          </Button>
        </div>
      ) : loading || previewLoading ? (
        <div className="flex flex-1 items-center justify-center px-6 text-xs text-muted-foreground">
          Loading version diff…
        </div>
      ) : entries.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center text-xs text-muted-foreground">
          <span>No saved versions for this node yet.</span>
          <span className="text-[11px]">
            Versions are captured automatically as you edit, or save one manually in the sidebar.
          </span>
        </div>
      ) : !snapshotReady || previewContent === null ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center text-xs text-muted-foreground">
          <span>This version snapshot could not be decrypted or is missing from the vault.</span>
          <span className="text-[11px]">Select another version in the sidebar to compare.</span>
        </div>
      ) : diff === null ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center text-xs text-muted-foreground">
          <span>Unable to load the comparison snapshot.</span>
          <Button type="button" size="xs" variant="outline" onClick={() => void state.reload()}>
            Retry
          </Button>
        </div>
      ) : diffLayout === "split" ? (
        <SplitDiffView diff={diff} />
      ) : (
        <UnifiedDiffView diff={diff} />
      )}
    </section>
  );
}

/** Docked right sidebar listing every encrypted version snapshot for the active node. */
export function NodeHistorySidebar({
  state,
  filePath,
  onClose,
}: {
  state: NodeHistoryState;
  filePath: string;
  onClose: () => void;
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
    saveVersion,
    deleteVersion,
  } = state;

  return (
    <aside
      aria-label="Version history"
      className="flex w-72 shrink-0 flex-col border-l border-border bg-background lg:w-80"
    >
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <PikaIcon
            icon={ClockIcon}
            className="size-4 shrink-0 text-brand-purple"
            aria-hidden="true"
          />
          <h2 className="truncate text-[13px] font-semibold text-foreground">Version history</h2>
          {entries.length > 0 && (
            <Badge variant="secondary" className="font-mono text-[10px]">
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

      <div className="shrink-0 border-b border-border/70 px-3 py-2">
        <p className="truncate font-mono text-[10px] text-muted-foreground" title={filePath}>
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
            placeholder="Label (optional)"
            aria-label="Version label"
            className="h-7 flex-1 text-[11px]"
            disabled={!diskAvailable || saving}
          />
          <Button type="submit" size="xs" disabled={!diskAvailable || saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </form>
      </div>

      {statusMessage && (
        <output className="block shrink-0 border-b border-border/60 bg-surface/60 px-3 py-1.5 text-[11px] text-muted-foreground">
          {statusMessage}
        </output>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {!diskAvailable ? (
          <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-xs text-muted-foreground">
            <span>{error ?? "Reconnect your vault folder to view or save versions."}</span>
            <Button type="button" size="xs" variant="outline" onClick={() => void state.reload()}>
              Retry
            </Button>
          </div>
        ) : loading ? (
          <div className="px-4 py-8 text-center text-xs text-muted-foreground">
            Loading versions…
          </div>
        ) : entries.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-muted-foreground">
            No saved versions yet. Versions are captured as you edit, or save one manually above.
          </div>
        ) : (
          <div className="divide-y divide-border/70">
            {entries.map((entry) => {
              const active = entry.hash === selectedHash;
              return (
                <div
                  key={`${entry.hash}-${entry.timestamp}`}
                  className={cn(
                    "flex items-start gap-2 border-l-2 px-3 py-2.5 transition-colors",
                    active
                      ? "border-brand-purple bg-brand-purple-soft/50"
                      : "border-transparent hover:bg-muted/40",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedHash(entry.hash)}
                    aria-pressed={active}
                    className="min-w-0 flex-1 cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-medium text-foreground">
                        {formatTimestamp(entry.timestamp)}
                      </span>
                      {entry.label && (
                        <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                          {entry.label}
                        </Badge>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground tabular-nums">
                      <span>{formatWordCount(entry.wordCount)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatBytes(entry.size)}</span>
                      {entry.storedSize !== undefined && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span title="Encrypted size on disk">
                            {formatBytes(entry.storedSize)} enc
                          </span>
                        </>
                      )}
                    </div>
                  </button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Delete version from ${formatTimestamp(entry.timestamp)}`}
                    onClick={() => void deleteVersion(entry.hash)}
                    className="shrink-0 hover:text-destructive"
                  >
                    <PikaIcon icon={DeleteDustbin01Icon} aria-hidden="true" />
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-border/70 px-3 py-2 text-[10px] text-muted-foreground">
        Encrypted locally in <span className="font-mono">.threadboard/history</span>
      </div>
    </aside>
  );
}
