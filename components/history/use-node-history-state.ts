"use client";

import * as React from "react";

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
export function useIsMobile(): boolean {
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

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatWordCount(count: number): string {
  return count === 1 ? "1 word" : `${count} words`;
}

export function formatTimestamp(iso: string): string {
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

export function versionLabel(entry: NodeVersionEntry | undefined): string {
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
