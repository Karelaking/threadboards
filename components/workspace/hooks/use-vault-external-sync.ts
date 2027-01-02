"use client";

import * as React from "react";

import {
  computeVaultFileStats,
  getAbsoluteVaultPath,
  readVaultDiskFileState,
  recordNodeVersionSnapshot,
  saveVaultFileChecked,
  type VaultConnectionState,
  type VaultFileRecord,
} from "@/lib/modus-vault";
import { isTvcsNativeAvailable, tvcsCaptureFile } from "@/lib/tvcs-native";
import {
  getExternalSyncBaseline,
  hasExternalDiskChange,
  isExternalSyncPaused,
  pauseExternalSyncPath,
  resumeExternalSyncPath,
  setExternalSyncBaseline,
  type DiskFileState,
  type ExternalConflict,
} from "@/lib/vault-external-sync";
import type { WorkspaceSaveState } from "@/components/workspace/hooks/use-vault-autosave";

export interface ExternalSyncNotice {
  id: number;
  path: string;
  message: string;
}

interface UseVaultExternalSyncOptions {
  vaultIdRef: React.MutableRefObject<string | null>;
  displayedEditorPathRef: React.MutableRefObject<string | null>;
  pendingWriteRef: React.MutableRefObject<{ path: string; content: string } | null>;
  saveTimerRef: React.MutableRefObject<number | null>;
  dirtyHistoryPathsRef: React.MutableRefObject<Set<string>>;
  saveStateRef: React.MutableRefObject<WorkspaceSaveState>;
  setSaveState: React.Dispatch<React.SetStateAction<WorkspaceSaveState>>;
  setVaultState: React.Dispatch<React.SetStateAction<VaultConnectionState>>;
  reportDraftPending: (pending: boolean) => void;
}

export interface UseVaultExternalSyncResult {
  conflict: ExternalConflict | null;
  conflictBarOpen: boolean;
  setConflictBarOpen: React.Dispatch<React.SetStateAction<boolean>>;
  conflictViewOpen: boolean;
  setConflictViewOpen: (open: boolean) => void;
  notice: ExternalSyncNotice | null;
  dismissNotice: () => void;
  /** Bumped when external content is accepted so every editor resyncs cleanly. */
  externalRevisionNonce: number;
  cancelPendingForPath: (relPath: string) => void;
  handleExternalConflict: (conflict: ExternalConflict) => void;
  handleSavedState: (relPath: string, state: DiskFileState | null) => void;
  syncBaselinesFromSnapshot: (snapshot: VaultConnectionState) => void;
  reconcileActivePath: (
    diskState?: DiskFileState | null,
    baseline?: DiskFileState | null,
  ) => Promise<void>;
  resolveKeepExternal: () => Promise<void>;
  resolveKeepLocal: () => Promise<void>;
  resolveMerged: (mergedContent: string) => Promise<void>;
}

async function captureExternalVersion(
  relPath: string,
  content: string,
  label: string,
): Promise<void> {
  await Promise.allSettled([
    recordNodeVersionSnapshot(relPath, content, { manual: true, label, force: true }),
    ...(getAbsoluteVaultPath() && isTvcsNativeAvailable()
      ? [tvcsCaptureFile(getAbsoluteVaultPath()!, relPath, { label, manual: true })]
      : []),
  ]);
}

/**
 * Implements Obsidian-style external file sync:
 * - clean editor   -> accept disk changes and resync every node editor
 * - dirty editor   -> never clobber either side: capture both into encrypted
 *                     history, pause autosave, and offer explicit resolution
 */
export function useVaultExternalSync({
  vaultIdRef,
  displayedEditorPathRef,
  pendingWriteRef,
  saveTimerRef,
  dirtyHistoryPathsRef,
  saveStateRef,
  setSaveState,
  setVaultState,
  reportDraftPending,
}: UseVaultExternalSyncOptions): UseVaultExternalSyncResult {
  const [conflict, setConflict] = React.useState<ExternalConflict | null>(null);
  const [conflictBarOpen, setConflictBarOpen] = React.useState(true);
  const [conflictViewOpen, setConflictViewOpen] = React.useState(false);
  const [notice, setNotice] = React.useState<ExternalSyncNotice | null>(null);
  const [externalRevisionNonce, setExternalRevisionNonce] = React.useState(0);
  const noticeIdRef = React.useRef(0);
  const conflictRef = React.useRef<ExternalConflict | null>(null);
  const reconcileInFlightRef = React.useRef(false);

  const showNotice = React.useCallback((path: string, message: string) => {
    setNotice({ id: ++noticeIdRef.current, path, message });
  }, []);

  const dismissNotice = React.useCallback(() => setNotice(null), []);

  React.useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const cancelPendingForPath = React.useCallback(
    (relPath: string) => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (pendingWriteRef.current?.path === relPath) {
        pendingWriteRef.current = null;
        reportDraftPending(false);
        saveStateRef.current = "saved";
        setSaveState("saved");
      }
      dirtyHistoryPathsRef.current.delete(relPath);
    },
    [
      dirtyHistoryPathsRef,
      pendingWriteRef,
      reportDraftPending,
      saveStateRef,
      saveTimerRef,
      setSaveState,
    ],
  );

  const patchVaultFile = React.useCallback(
    (relPath: string, content: string, state: DiskFileState) => {
      setVaultState((prev) => {
        if (prev.status !== "ready") return prev;
        const stats = computeVaultFileStats(relPath, content);
        const name = relPath.split("/").pop() ?? relPath;
        const updatedAt = new Date(state.lastModified || Date.now()).toISOString();
        return {
          ...prev,
          files: prev.files.map((file): VaultFileRecord =>
            file.path === relPath
              ? {
                  ...file,
                  name,
                  content,
                  updatedAt,
                  size: state.size || content.length,
                  wordCount: stats.wordCount,
                  blockCount: stats.blockCount,
                }
              : file,
          ),
        };
      });
    },
    [setVaultState],
  );

  const handleExternalConflict = React.useCallback(
    (nextConflict: ExternalConflict) => {
      const vaultId = vaultIdRef.current;
      if (vaultId) pauseExternalSyncPath(vaultId, nextConflict.path);
      conflictRef.current = nextConflict;
      setConflict(nextConflict);
      setConflictBarOpen(true);
      setSaveState("dirty");
      saveStateRef.current = "dirty";
      reportDraftPending(true);
      // Preserve both sides in encrypted history before asking the user to choose.
      void captureExternalVersion(
        nextConflict.path,
        nextConflict.external.content,
        "External edit",
      );
      void captureExternalVersion(
        nextConflict.path,
        nextConflict.localContent,
        "Before external conflict",
      );
    },
    [reportDraftPending, saveStateRef, setSaveState, vaultIdRef],
  );

  const handleSavedState = React.useCallback(
    (relPath: string, state: DiskFileState | null) => {
      const vaultId = vaultIdRef.current;
      if (!vaultId || !state) return;
      setExternalSyncBaseline(vaultId, relPath, state);
      resumeExternalSyncPath(vaultId, relPath);
      if (conflictRef.current?.path === relPath) {
        conflictRef.current = null;
        setConflict(null);
        setConflictViewOpen(false);
      }
    },
    [vaultIdRef],
  );

  const syncBaselinesFromSnapshot = React.useCallback(
    (snapshot: VaultConnectionState) => {
      const vaultId = snapshot.config?.vaultId ?? vaultIdRef.current;
      if (!vaultId || snapshot.status !== "ready") return;
      const pending = pendingWriteRef.current;
      for (const file of snapshot.files) {
        if (pending?.path === file.path || isExternalSyncPaused(vaultId, file.path)) continue;
        if (getExternalSyncBaseline(vaultId, file.path)) continue;
        const lastModified = Date.parse(file.updatedAt);
        setExternalSyncBaseline(vaultId, file.path, {
          content: file.content,
          lastModified: Number.isFinite(lastModified) ? lastModified : 0,
          size: file.size || file.content.length,
        });
      }
    },
    [pendingWriteRef, vaultIdRef],
  );

  const reconcileActivePath = React.useCallback(
    async (diskState?: DiskFileState | null, baseline?: DiskFileState | null) => {
      const vaultId = vaultIdRef.current;
      const path = displayedEditorPathRef.current;
      if (!vaultId || !path || reconcileInFlightRef.current) return;
      if (isExternalSyncPaused(vaultId, path)) return;
      reconcileInFlightRef.current = true;
      try {
        const current = diskState === undefined ? await readVaultDiskFileState(path) : diskState;
        if (!current) return;
        const base = baseline ?? getExternalSyncBaseline(vaultId, path);
        if (base && !hasExternalDiskChange(current, base)) {
          setExternalSyncBaseline(vaultId, path, current);
          return;
        }
        const pending = pendingWriteRef.current?.path === path ? pendingWriteRef.current : null;
        if (pending) {
          if (pending.content === current.content) {
            // Both editors converged on the same text.
            cancelPendingForPath(path);
            setExternalSyncBaseline(vaultId, path, current);
            patchVaultFile(path, current.content, current);
            setExternalRevisionNonce((n) => n + 1);
            showNotice(path, "Synced changes from disk");
            return;
          }
          handleExternalConflict({
            path,
            baseline: base,
            localContent: pending.content,
            external: current,
          });
          return;
        }

        // Clean editor: Obsidian-style auto-accept, but archive the external
        // version first so it remains recoverable in encrypted history.
        void captureExternalVersion(path, current.content, "External edit");
        setExternalSyncBaseline(vaultId, path, current);
        patchVaultFile(path, current.content, current);
        setExternalRevisionNonce((n) => n + 1);
        showNotice(path, "Updated from disk");
      } finally {
        reconcileInFlightRef.current = false;
      }
    },
    [
      cancelPendingForPath,
      displayedEditorPathRef,
      handleExternalConflict,
      patchVaultFile,
      pendingWriteRef,
      showNotice,
      vaultIdRef,
    ],
  );

  const liveLocalContent = React.useCallback(
    (active: ExternalConflict) =>
      pendingWriteRef.current?.path === active.path
        ? pendingWriteRef.current.content
        : active.localContent,
    [pendingWriteRef],
  );

  const resolveKeepExternal = React.useCallback(async () => {
    const active = conflictRef.current;
    const vaultId = vaultIdRef.current;
    if (!active || !vaultId) return;
    void captureExternalVersion(active.path, liveLocalContent(active), "Before external conflict");
    cancelPendingForPath(active.path);
    resumeExternalSyncPath(vaultId, active.path);
    setExternalSyncBaseline(vaultId, active.path, active.external);
    patchVaultFile(active.path, active.external.content, active.external);
    conflictRef.current = null;
    setConflict(null);
    setConflictViewOpen(false);
    setExternalRevisionNonce((n) => n + 1);
    showNotice(active.path, "Kept the external version");
  }, [cancelPendingForPath, liveLocalContent, patchVaultFile, showNotice, vaultIdRef]);

  const resolveKeepLocal = React.useCallback(async () => {
    const active = conflictRef.current;
    const vaultId = vaultIdRef.current;
    if (!active || !vaultId) return;
    const localContent = liveLocalContent(active);
    const outcome = await saveVaultFileChecked(active.path, localContent, {
      expectedState: active.external,
    });
    if (outcome.status === "conflict") {
      const updated: ExternalConflict = { ...active, external: outcome.current };
      conflictRef.current = updated;
      setConflict(updated);
      void captureExternalVersion(active.path, outcome.current.content, "External edit");
      return;
    }
    cancelPendingForPath(active.path);
    handleSavedState(active.path, outcome.savedState);
    patchVaultFile(active.path, localContent, {
      ...active.external,
      ...outcome.savedState,
    });
    setExternalRevisionNonce((n) => n + 1);
    showNotice(active.path, "Kept the Threadboard version");
  }, [
    cancelPendingForPath,
    handleSavedState,
    liveLocalContent,
    patchVaultFile,
    showNotice,
    vaultIdRef,
  ]);

  const resolveMerged = React.useCallback(
    async (mergedContent: string) => {
      const active = conflictRef.current;
      const vaultId = vaultIdRef.current;
      if (!active || !vaultId) return;
      const outcome = await saveVaultFileChecked(active.path, mergedContent, {
        expectedState: active.external,
      });
      if (outcome.status === "conflict") {
        const updated: ExternalConflict = { ...active, external: outcome.current };
        conflictRef.current = updated;
        setConflict(updated);
        void captureExternalVersion(active.path, outcome.current.content, "External edit");
        return;
      }
      cancelPendingForPath(active.path);
      handleSavedState(active.path, outcome.savedState);
      patchVaultFile(active.path, mergedContent, {
        ...active.external,
        ...outcome.savedState,
      });
      void recordNodeVersionSnapshot(active.path, mergedContent, {
        manual: true,
        label: "Conflict merge",
        force: true,
      }).catch(() => {});
      setExternalRevisionNonce((n) => n + 1);
      showNotice(active.path, "Saved merged version");
    },
    [cancelPendingForPath, handleSavedState, patchVaultFile, showNotice, vaultIdRef],
  );

  return {
    conflict,
    conflictBarOpen,
    setConflictBarOpen,
    conflictViewOpen,
    setConflictViewOpen,
    notice,
    dismissNotice,
    externalRevisionNonce,
    cancelPendingForPath,
    handleExternalConflict,
    handleSavedState,
    syncBaselinesFromSnapshot,
    reconcileActivePath,
    resolveKeepExternal,
    resolveKeepLocal,
    resolveMerged,
  };
}
