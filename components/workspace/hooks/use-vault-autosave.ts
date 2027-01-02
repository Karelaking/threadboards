"use client";

import * as React from "react";

import {
  getCachedVaultSnapshot,
  loadVaultSnapshot,
  recordNodeVersionSnapshot,
  saveVaultFile,
  VaultFileConflictError,
  type VaultConnectionState,
  type VaultFileRecord,
} from "@/lib/modus-vault";
import type { DiskFileState, ExternalConflict } from "@/lib/vault-external-sync";

export type WorkspaceSaveState = "saved" | "saving" | "dirty" | "error";

interface UseVaultAutosaveOptions {
  displayedEditorPathRef: React.MutableRefObject<string | null>;
  filesRef: React.MutableRefObject<VaultFileRecord[]>;
  autoSaveMsRef: React.MutableRefObject<number>;
  setVaultState: React.Dispatch<React.SetStateAction<VaultConnectionState>>;
  setWorkspaceError: React.Dispatch<React.SetStateAction<string | null>>;
  reportDraftPending: (pending: boolean) => void;
  notifyFileSaved: (relPath: string, content: string) => void;
  getExpectedDiskState: (relPath: string) => DiskFileState | null;
  isSavePaused: (relPath: string) => boolean;
  onExternalConflict: (conflict: ExternalConflict) => void;
}

export interface UseVaultAutosaveResult {
  saveState: WorkspaceSaveState;
  setSaveState: React.Dispatch<React.SetStateAction<WorkspaceSaveState>>;
  saveStateRef: React.MutableRefObject<WorkspaceSaveState>;
  pendingWriteRef: React.MutableRefObject<{ path: string; content: string } | null>;
  saveTimerRef: React.MutableRefObject<number | null>;
  dirtyHistoryPathsRef: React.MutableRefObject<Set<string>>;
  flushPendingSave: () => Promise<boolean>;
  commitVersionSnapshot: (
    targetPath: string | null | undefined,
    contentOverride?: string,
  ) => Promise<void>;
  handleMarkdownChange: (nextContent: string, sourcePath?: string) => void;
  handleRetrySave: () => void;
}

/**
 * Owns debounced local-disk autosave, encrypted version snapshot commits, and
 * event-driven draft-pending notifications for native LAN sync.
 */
export function useVaultAutosave({
  displayedEditorPathRef,
  filesRef,
  autoSaveMsRef,
  setVaultState,
  setWorkspaceError,
  reportDraftPending,
  notifyFileSaved,
  getExpectedDiskState,
  isSavePaused,
  onExternalConflict,
}: UseVaultAutosaveOptions): UseVaultAutosaveResult {
  const [saveState, setSaveState] = React.useState<WorkspaceSaveState>("saved");
  const saveTimerRef = React.useRef<number | null>(null);
  const pendingWriteRef = React.useRef<{ path: string; content: string } | null>(null);
  const dirtyHistoryPathsRef = React.useRef<Set<string>>(new Set());
  const saveStateRef = React.useRef<WorkspaceSaveState>(saveState);

  React.useEffect(() => {
    saveStateRef.current = saveState;
    reportDraftPending(
      pendingWriteRef.current !== null ||
        saveTimerRef.current !== null ||
        saveState === "dirty" ||
        saveState === "saving",
    );
  }, [reportDraftPending, saveState]);

  const flushPendingSave = React.useCallback(async (): Promise<boolean> => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingWriteRef.current;
    if (!pending) return true;
    if (isSavePaused(pending.path)) return false;
    setSaveState("saving");
    try {
      const expectedState = getExpectedDiskState(pending.path);
      const updatedConfig = await saveVaultFile(pending.path, pending.content, { expectedState });
      const hasNewerDraft = pendingWriteRef.current !== pending;
      if (!hasNewerDraft) {
        pendingWriteRef.current = null;
      }
      const cached = getCachedVaultSnapshot();
      const next = cached ?? (await loadVaultSnapshot());
      setVaultState({
        ...next,
        config: updatedConfig ?? next.config,
      });
      if (!hasNewerDraft) {
        setSaveState("saved");
        reportDraftPending(false);
      } else {
        setSaveState("dirty");
      }
      // Capture automatic encrypted versions on save (throttled to 5 min; deduped by SHA-256).
      void recordNodeVersionSnapshot(pending.path, pending.content, { manual: false }).catch(() => {
        // Non-fatal: version history must never block saving the active note.
      });
      notifyFileSaved(pending.path, pending.content);
      setWorkspaceError(null);
      return true;
    } catch (err) {
      if (err instanceof VaultFileConflictError) {
        // Keep the pending draft intact and pause autosave until the user chooses
        // a resolution. Both sides are archived in encrypted history by the handler.
        onExternalConflict({
          path: pending.path,
          baseline: getExpectedDiskState(pending.path),
          localContent: pending.content,
          external: err.current,
        });
        setSaveState("dirty");
        reportDraftPending(true);
        return false;
      }
      setSaveState("error");
      setWorkspaceError(
        err instanceof Error
          ? err.message
          : "Failed to save note to local disk. Check folder permissions and retry.",
      );
      return false;
    }
  }, [
    getExpectedDiskState,
    isSavePaused,
    notifyFileSaved,
    onExternalConflict,
    reportDraftPending,
    setVaultState,
    setWorkspaceError,
  ]);

  const commitVersionSnapshot = React.useCallback(
    async (targetPath: string | null | undefined, contentOverride?: string): Promise<void> => {
      if (!targetPath || !dirtyHistoryPathsRef.current.has(targetPath)) return;
      const content =
        contentOverride ??
        (pendingWriteRef.current?.path === targetPath
          ? pendingWriteRef.current.content
          : filesRef.current.find((f) => f.path === targetPath)?.content);
      if (content === undefined) return;
      dirtyHistoryPathsRef.current.delete(targetPath);
      try {
        const saved = await recordNodeVersionSnapshot(targetPath, content, {
          manual: false,
          bypassThrottle: true,
        });
        if (!saved) {
          dirtyHistoryPathsRef.current.add(targetPath);
        }
      } catch (err) {
        dirtyHistoryPathsRef.current.add(targetPath);
        console.warn("[threadboard] failed to save version snapshot", targetPath, err);
      }
    },
    [filesRef],
  );

  const handleMarkdownChange = React.useCallback(
    (nextContent: string, sourcePath?: string) => {
      const targetPath = sourcePath ?? displayedEditorPathRef.current;
      if (!targetPath) return;

      pendingWriteRef.current = { path: targetPath, content: nextContent };
      dirtyHistoryPathsRef.current.add(targetPath);
      reportDraftPending(true);
      setSaveState((prev) => (prev === "dirty" ? prev : "dirty"));

      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      if (isSavePaused(targetPath)) return;
      const delay = autoSaveMsRef.current || 500;
      saveTimerRef.current = window.setTimeout(() => {
        void flushPendingSave();
      }, delay);
    },
    [autoSaveMsRef, displayedEditorPathRef, flushPendingSave, isSavePaused, reportDraftPending],
  );

  const handleRetrySave = React.useCallback(() => {
    void flushPendingSave();
  }, [flushPendingSave]);

  return {
    saveState,
    setSaveState,
    saveStateRef,
    pendingWriteRef,
    saveTimerRef,
    dirtyHistoryPathsRef,
    flushPendingSave,
    commitVersionSnapshot,
    handleMarkdownChange,
    handleRetrySave,
  };
}
