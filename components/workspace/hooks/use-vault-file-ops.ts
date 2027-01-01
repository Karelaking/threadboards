"use client";

import * as React from "react";

import {
  downloadMarkdownFile,
  readSavedParentFolder,
  writeSavedParentFolder,
} from "@/components/workspace/utils/workspace-utils";
import type { WorkspaceSaveState } from "@/components/workspace/hooks/use-vault-autosave";
import { isCanvasFilePath, stripVaultExtension } from "@/lib/modus-canvas";
import { isDatabaseFilePath } from "@/lib/modus-db";
import {
  getBacklinksForFile,
  getOutgoingLinksForFile,
  resolveVaultTarget,
} from "@/lib/modus-graph";
import { generatePageId } from "@/lib/modus-routes";
import {
  createVaultFolder,
  createVaultNote,
  deleteVaultFolder,
  deleteVaultNote,
  findAvailableNotePath,
  getCachedVaultSnapshot,
  loadVaultSnapshot,
  normalizeVaultPath,
  renameOrMoveVaultNote,
  saveVaultFile,
  togglePinnedNote,
  type VaultConnectionState,
  type VaultFileRecord,
} from "@/lib/modus-vault";

interface UseVaultFileOpsOptions {
  vaultFiles: VaultFileRecord[];
  activeNotePath: string | null;
  displayedEditorFile: VaultFileRecord | null;
  saveParent: boolean;
  filesRef: React.MutableRefObject<VaultFileRecord[]>;
  pendingWriteRef: React.MutableRefObject<{ path: string; content: string } | null>;
  confirmBeforeDeleteRef: React.MutableRefObject<boolean>;
  setVaultState: React.Dispatch<React.SetStateAction<VaultConnectionState>>;
  setSaveState: React.Dispatch<React.SetStateAction<WorkspaceSaveState>>;
  setWorkspaceError: React.Dispatch<React.SetStateAction<string | null>>;
  setNewFolderModal: React.Dispatch<React.SetStateAction<{ open: boolean; name: string }>>;
  setRenameModal: React.Dispatch<
    React.SetStateAction<{ file: VaultFileRecord | null; targetPath: string }>
  >;
  setDeleteTarget: React.Dispatch<React.SetStateAction<VaultFileRecord | null>>;
  setDeleteFolderTarget: React.Dispatch<React.SetStateAction<string | null>>;
  flushPendingSave: () => Promise<boolean>;
  syncLocalSnapshot: () => Promise<VaultConnectionState | null>;
  openFileInWorkspace: (
    notePath: string,
    titleOverride?: string,
    query?: { showMoveTo?: boolean; saveParent?: boolean },
  ) => void;
  navigateToNote: (notePath: string) => Promise<void>;
  handleCloseActiveFile: () => Promise<void>;
  notifyFileDeleted: (relPath: string) => void;
}

/** Encapsulates vault CRUD operations: create, duplicate, rename/move, delete, import, favorite, and canvas linking. */
export function useVaultFileOps({
  vaultFiles,
  activeNotePath,
  displayedEditorFile,
  saveParent,
  filesRef,
  pendingWriteRef,
  confirmBeforeDeleteRef,
  setVaultState,
  setSaveState,
  setWorkspaceError,
  setNewFolderModal,
  setRenameModal,
  setDeleteTarget,
  setDeleteFolderTarget,
  flushPendingSave,
  syncLocalSnapshot,
  openFileInWorkspace,
  navigateToNote,
  handleCloseActiveFile,
  notifyFileDeleted,
}: UseVaultFileOpsOptions) {
  const handleOpenWikiLink = React.useCallback(
    async (rawTarget: string) => {
      try {
        const found = resolveVaultTarget(vaultFiles, rawTarget);
        if (found) {
          await navigateToNote(found.path);
          return;
        }
        const cleanStem = stripVaultExtension(normalizeVaultPath(rawTarget));
        await flushPendingSave();
        const createdPath = await createVaultNote("", cleanStem, undefined, {
          kind: isCanvasFilePath(rawTarget) ? "canvas" : "note",
        });
        await syncLocalSnapshot();
        setWorkspaceError(null);
        openFileInWorkspace(createdPath, cleanStem);
      } catch (err) {
        setWorkspaceError(
          err instanceof Error ? err.message : "Could not open or create linked note.",
        );
      }
    },
    [
      flushPendingSave,
      navigateToNote,
      openFileInWorkspace,
      setWorkspaceError,
      syncLocalSnapshot,
      vaultFiles,
    ],
  );

  const handleCreateFileDirect = React.useCallback(
    async (kind: "note" | "canvas" | "database", folder = "") => {
      try {
        await flushPendingSave();
        const targetFolder = folder || (saveParent ? readSavedParentFolder() : "");
        const createdPath = await createVaultNote(targetFolder, "", undefined, { kind });
        await syncLocalSnapshot();
        setWorkspaceError(null);
        openFileInWorkspace(createdPath, kind === "note" ? "" : undefined, {
          showMoveTo: true,
          saveParent: true,
        });
      } catch (err) {
        setWorkspaceError(err instanceof Error ? err.message : "Could not create file.");
      }
    },
    [flushPendingSave, openFileInWorkspace, saveParent, setWorkspaceError, syncLocalSnapshot],
  );

  const handleOpenOrCreateCanvas = React.useCallback(
    async (sourceFile: VaultFileRecord) => {
      try {
        await flushPendingSave();
        const linkedOutgoing = getOutgoingLinksForFile(vaultFiles, sourceFile).find((f) =>
          isCanvasFilePath(f.path),
        );
        if (linkedOutgoing) {
          await navigateToNote(linkedOutgoing.path);
          return;
        }
        const linkedIncoming = getBacklinksForFile(vaultFiles, sourceFile.path).find((f) =>
          isCanvasFilePath(f.path),
        );
        if (linkedIncoming) {
          await navigateToNote(linkedIncoming.path);
          return;
        }
        const sourceLabel = sourceFile.title.trim() || "New page";
        const createdPath = await createVaultNote(
          sourceFile.folder,
          `${sourceLabel} Canvas`,
          undefined,
          {
            kind: "canvas",
            linkedTargets: sourceFile.title.trim() ? [sourceFile.title] : [],
          },
        );
        await syncLocalSnapshot();
        setWorkspaceError(null);
        openFileInWorkspace(createdPath);
      } catch (err) {
        setWorkspaceError(
          err instanceof Error ? err.message : "Could not open or create linked canvas.",
        );
      }
    },
    [
      flushPendingSave,
      navigateToNote,
      openFileInWorkspace,
      setWorkspaceError,
      syncLocalSnapshot,
      vaultFiles,
    ],
  );

  const handleCreateFolder = React.useCallback(
    async (name: string) => {
      if (!name.trim()) return;
      try {
        await createVaultFolder(name);
        setNewFolderModal({ open: false, name: "" });
        await syncLocalSnapshot();
        setWorkspaceError(null);
      } catch (err) {
        setWorkspaceError(err instanceof Error ? err.message : "Could not create folder on disk.");
      }
    },
    [setNewFolderModal, setWorkspaceError, syncLocalSnapshot],
  );

  const handleRenameFile = React.useCallback(
    async (file: VaultFileRecord | null, targetPath: string) => {
      if (!file || !targetPath.trim()) return;
      try {
        await flushPendingSave();
        const oldPath = file.path;
        const nextPath = await renameOrMoveVaultNote(oldPath, targetPath);
        setRenameModal({ file: null, targetPath: "" });
        await syncLocalSnapshot();
        setWorkspaceError(null);
        if (activeNotePath === oldPath) openFileInWorkspace(nextPath);
      } catch (err) {
        setWorkspaceError(err instanceof Error ? err.message : "Could not rename or move page.");
      }
    },
    [
      activeNotePath,
      flushPendingSave,
      openFileInWorkspace,
      setRenameModal,
      setWorkspaceError,
      syncLocalSnapshot,
    ],
  );

  const handleMoveNoteToFolder = React.useCallback(
    async (targetFile: VaultFileRecord, targetFolder: string) => {
      const cleanFolder = targetFolder.trim().replace(/^\/+|\/+$/g, "");
      if (cleanFolder === targetFile.folder) return;
      try {
        await flushPendingSave();
        const oldPath = targetFile.path;
        const targetPath = cleanFolder ? `${cleanFolder}/${targetFile.name}` : targetFile.name;
        const nextPath = await renameOrMoveVaultNote(oldPath, targetPath);
        if (saveParent) writeSavedParentFolder(cleanFolder);
        await syncLocalSnapshot();
        setWorkspaceError(null);
        if (activeNotePath === oldPath) {
          openFileInWorkspace(nextPath, undefined, saveParent ? { saveParent: true } : undefined);
        }
      } catch (err) {
        setWorkspaceError(
          err instanceof Error ? err.message : "Could not move page to selected folder.",
        );
      }
    },
    [
      activeNotePath,
      flushPendingSave,
      openFileInWorkspace,
      saveParent,
      setWorkspaceError,
      syncLocalSnapshot,
    ],
  );

  const executeDeleteNote = React.useCallback(
    async (target: VaultFileRecord) => {
      try {
        const targetPath = target.path;
        if (pendingWriteRef.current?.path === targetPath) pendingWriteRef.current = null;
        await deleteVaultNote(targetPath);
        notifyFileDeleted(targetPath);
        setDeleteTarget(null);
        await syncLocalSnapshot();
        setWorkspaceError(null);
        if (activeNotePath === targetPath) {
          setSaveState("saved");
          void handleCloseActiveFile();
        }
      } catch (err) {
        setDeleteTarget(null);
        setWorkspaceError(err instanceof Error ? err.message : "Could not delete page from disk.");
      }
    },
    [
      activeNotePath,
      handleCloseActiveFile,
      notifyFileDeleted,
      pendingWriteRef,
      setDeleteTarget,
      setSaveState,
      setWorkspaceError,
      syncLocalSnapshot,
    ],
  );

  const executeDeleteFolder = React.useCallback(
    async (targetFolder: string) => {
      try {
        if (pendingWriteRef.current?.path.startsWith(`${targetFolder}/`)) {
          pendingWriteRef.current = null;
        }
        await deleteVaultFolder(targetFolder);
        setDeleteFolderTarget(null);
        await syncLocalSnapshot();
        setWorkspaceError(null);
        if (
          activeNotePath &&
          (activeNotePath === targetFolder || activeNotePath.startsWith(`${targetFolder}/`))
        ) {
          setSaveState("saved");
          void handleCloseActiveFile();
        }
      } catch (err) {
        setDeleteFolderTarget(null);
        setWorkspaceError(
          err instanceof Error ? err.message : "Could not delete folder from local disk.",
        );
      }
    },
    [
      activeNotePath,
      handleCloseActiveFile,
      pendingWriteRef,
      setDeleteFolderTarget,
      setSaveState,
      setWorkspaceError,
      syncLocalSnapshot,
    ],
  );

  const requestDeleteNote = React.useCallback(
    (target: VaultFileRecord) => {
      if (!confirmBeforeDeleteRef.current) {
        void executeDeleteNote(target);
        return;
      }
      setDeleteTarget(target);
    },
    [confirmBeforeDeleteRef, executeDeleteNote, setDeleteTarget],
  );

  const requestDeleteFolder = React.useCallback(
    (folderPath: string) => {
      if (!confirmBeforeDeleteRef.current) {
        void executeDeleteFolder(folderPath);
        return;
      }
      setDeleteFolderTarget(folderPath);
    },
    [confirmBeforeDeleteRef, executeDeleteFolder, setDeleteFolderTarget],
  );

  const handleImportFiles = React.useCallback(
    async (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      try {
        let lastImported = "";
        for (const f of Array.from(fileList)) {
          if (!f.name.toLowerCase().endsWith(".md") && !f.type.includes("markdown")) continue;
          const text = await f.text();
          const targetName = await findAvailableNotePath(normalizeVaultPath(f.name));
          await saveVaultFile(targetName, text, { requestPermission: true });
          lastImported = targetName;
        }
        await syncLocalSnapshot();
        setWorkspaceError(null);
        if (lastImported) openFileInWorkspace(lastImported);
      } catch (err) {
        setWorkspaceError(err instanceof Error ? err.message : "Could not import Markdown files.");
      }
    },
    [openFileInWorkspace, setWorkspaceError, syncLocalSnapshot],
  );

  const handleToggleFavorite = React.useCallback(
    async (target: VaultFileRecord) => {
      try {
        const updated = await togglePinnedNote(target.path);
        const next = getCachedVaultSnapshot() ?? (await loadVaultSnapshot());
        setVaultState({ ...next, config: updated ?? next.config });
        setWorkspaceError(null);
      } catch (err) {
        setWorkspaceError(err instanceof Error ? err.message : "Could not update Favorites.");
      }
    },
    [setVaultState, setWorkspaceError],
  );

  const handleDuplicatePage = React.useCallback(
    async (target: VaultFileRecord) => {
      try {
        await flushPendingSave();
        const latestContent =
          pendingWriteRef.current?.path === target.path
            ? pendingWriteRef.current.content
            : (filesRef.current.find((f) => f.path === target.path)?.content ?? target.content);
        const newId = generatePageId();
        let nextContent = latestContent;
        const fmMatch = nextContent.match(/^---\r?\n([\s\S]*?)\r?\n---/);
        if (fmMatch) {
          const updatedFm = /^id:\s*.*$/im.test(fmMatch[1])
            ? fmMatch[1].replace(/^id:\s*.*$/im, `id: ${newId}`)
            : `id: ${newId}\n${fmMatch[1]}`;
          nextContent = `---\n${updatedFm}\n---${nextContent.slice(fmMatch[0].length)}`;
        } else {
          nextContent = `---\nid: ${newId}\n---\n\n${nextContent}`;
        }
        const trimmedTitle = target.title.trim();
        const copyTitle = trimmedTitle ? `${trimmedTitle} (copy)` : "";
        if (copyTitle) {
          const h1Re = /^[ \t]*#[ \t]+[^\r\n]*/m;
          if (h1Re.test(nextContent)) nextContent = nextContent.replace(h1Re, `# ${copyTitle}`);
        }
        const createdPath = await createVaultNote(target.folder, copyTitle, nextContent, {
          kind: isCanvasFilePath(target.path)
            ? "canvas"
            : isDatabaseFilePath(target.path)
              ? "database"
              : "note",
        });
        await syncLocalSnapshot();
        setWorkspaceError(null);
        openFileInWorkspace(createdPath, copyTitle);
      } catch (err) {
        setWorkspaceError(err instanceof Error ? err.message : "Could not duplicate page.");
      }
    },
    [
      filesRef,
      flushPendingSave,
      openFileInWorkspace,
      pendingWriteRef,
      setWorkspaceError,
      syncLocalSnapshot,
    ],
  );

  const handleDownloadActiveFile = React.useCallback(() => {
    if (!displayedEditorFile) return;
    const latestContent =
      pendingWriteRef.current?.path === displayedEditorFile.path
        ? pendingWriteRef.current.content
        : displayedEditorFile.content;
    downloadMarkdownFile({ ...displayedEditorFile, content: latestContent });
  }, [displayedEditorFile, pendingWriteRef]);

  return {
    handleOpenWikiLink,
    handleCreateFileDirect,
    handleOpenOrCreateCanvas,
    handleCreateFolder,
    handleRenameFile,
    handleMoveNoteToFolder,
    executeDeleteNote,
    executeDeleteFolder,
    requestDeleteNote,
    requestDeleteFolder,
    handleImportFiles,
    handleToggleFavorite,
    handleDuplicatePage,
    handleDownloadActiveFile,
  };
}
