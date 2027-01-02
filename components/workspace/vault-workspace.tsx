"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useTheme } from "next-themes";
import { PikaIcon } from "@pikaicons/react";
import { DatabaseIcon, File02Icon, LayerThreeIcon, StarIcon } from "@pikaicons/core-free";

import { VaultPageGlyph } from "@/components/editor/customization/vault-page-glyph";
import { useNodeHistoryState } from "@/components/history/node-history-panel";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { WorkspaceDialogs } from "@/components/workspace/dialogs/workspace-dialogs";
import { useAppUpdater } from "@/components/workspace/hooks/use-app-updater";
import { useCalendarAutoSync } from "@/components/workspace/hooks/use-calendar-auto-sync";
import { useVaultExternalSync } from "@/components/workspace/hooks/use-vault-external-sync";
import {
  ExternalConflictBar,
  ExternalSyncNoticeBar,
} from "@/components/workspace/shell/external-conflict-bar";
import { ExternalConflictDiffView } from "@/components/workspace/shell/external-conflict-diff-view";
import { useLanSyncBridge } from "@/components/workspace/hooks/use-lan-sync-bridge";
import { useVaultAutosave } from "@/components/workspace/hooks/use-vault-autosave";
import { useVaultFileOps } from "@/components/workspace/hooks/use-vault-file-ops";
import { useVaultNavigation } from "@/components/workspace/hooks/use-vault-navigation";
import { useWorkspaceFavicon } from "@/components/workspace/hooks/use-workspace-favicon";
import { MobileWorkspaceTopbar } from "@/components/workspace/shell/mobile-workspace-topbar";
import {
  DiskSyncBanner,
  WorkspaceErrorBanner,
} from "@/components/workspace/shell/workspace-banners";
import { WorkspaceContentOutlet } from "@/components/workspace/shell/workspace-content-outlet";
import { MobileSidebarAutoClose } from "@/components/workspace/sidebar/mobile-sidebar-auto-close";
import { WorkspaceSidebar } from "@/components/workspace/sidebar/workspace-sidebar";
import { UpdateBanner } from "@/components/workspace/update-banner";
import { downloadMarkdownFile } from "@/components/workspace/utils/workspace-utils";
import { VaultOnboarding } from "@/components/workspace/vault-onboarding";
import type { SettingsSectionId } from "@/components/workspace/vault-settings-view";
import { VaultWorkspaceSkeleton } from "@/components/workspace/vault-skeleton";
import { isCanvasFilePath } from "@/lib/modus-canvas";
import { isDatabaseFilePath } from "@/lib/modus-db";
import { extractPageIdFromSlug, getVaultPageId } from "@/lib/modus-routes";
import {
  buildVaultTree,
  connectDiskVault,
  DEFAULT_GLOBAL_CONFIG,
  DEFAULT_VAULT_SETTINGS,
  getAbsoluteVaultPath,
  getCachedVaultSnapshot,
  grantSavedVaultPermission,
  isNativeAppVaultSupported,
  listSavedVaults,
  loadVaultSnapshot,
  type ModusGlobalConfig,
  type ModusVaultConfig,
  normalizeVaultPath,
  readGlobalConfig,
  resolveEffectiveSettings,
  restoreSavedVault,
  type SavedVaultSummary,
  switchSavedVault,
  updateConfigOverrides,
  type VaultConnectionState,
  type VaultFileRecord,
} from "@/lib/modus-vault";
import { listenVaultChanged } from "@/lib/vault-fs-native";
import {
  clearExternalSyncState,
  getExternalSyncBaseline,
  isExternalSyncPaused,
  type ExternalConflict,
} from "@/lib/vault-external-sync";
import { subscribeLocalVaultSyncEvents, subscribeVaultSyncEvents } from "@/lib/vault-sync-channel";

const VaultP2PSyncDialog = dynamic(
  () =>
    import("@/components/workspace/vault-p2p-sync-dialog").then((mod) => mod.VaultP2PSyncDialog),
  { ssr: false },
);
const VaultCommandPalette = dynamic(
  () =>
    import("@/components/workspace/vault-command-palette").then((mod) => mod.VaultCommandPalette),
  { ssr: false },
);
const NodeHistorySidebar = dynamic(
  () => import("@/components/history/node-history-panel").then((mod) => mod.NodeHistorySidebar),
  { ssr: false },
);

export interface VaultWorkspaceProps {
  routeMode: "overview" | "recent" | "canvas" | "map";
  routeWorkspaceSlug?: string;
  routePageSlug?: string;
  showMoveTo?: boolean;
  saveParent?: boolean;
}

/**
 * Thin orchestrator for the Vault Workspace across `/home`, `/library`, `/canvas`, and `/map`.
 * Heavy views are dynamically imported and volatile lifecycles live in dedicated hooks.
 */
export function VaultWorkspace({
  routeMode,
  routeWorkspaceSlug,
  routePageSlug,
  showMoveTo = false,
  saveParent = false,
}: VaultWorkspaceProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { resolvedTheme, setTheme } = useTheme();
  const noteQuery = searchParams.get("note");

  const [hydrating, setHydrating] = React.useState(true);
  const [vaultState, setVaultState] = React.useState<VaultConnectionState>({
    status: "uninitialized",
    storageMode: null,
    vaultName: "",
    vaultPath: "",
    config: null,
    files: [],
    folders: [],
  });
  const [workspaceError, setWorkspaceError] = React.useState<string | null>(null);
  const [expandedFolders, setExpandedFolders] = React.useState<Record<string, boolean>>({});
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [settingsInitialSection, setSettingsInitialSection] =
    React.useState<SettingsSectionId>("vault");
  const [p2pDialogOpen, setP2pDialogOpen] = React.useState(false);
  const [historyOpen, setHistoryOpen] = React.useState(false);
  const [historyRestoreNonce, setHistoryRestoreNonce] = React.useState(0);
  const [revisitOnboarding, setRevisitOnboarding] = React.useState(false);
  const [globalConfig, setGlobalConfig] = React.useState<ModusGlobalConfig>(
    () => DEFAULT_GLOBAL_CONFIG,
  );
  const [vaultSwitcherOpen, setVaultSwitcherOpen] = React.useState(false);
  const [savedVaults, setSavedVaults] = React.useState<SavedVaultSummary[]>([]);
  const [vaultSwitcherBusyId, setVaultSwitcherBusyId] = React.useState<string | null>(null);
  const [newFolderModal, setNewFolderModal] = React.useState<{ open: boolean; name: string }>({
    open: false,
    name: "",
  });
  const [renameModal, setRenameModal] = React.useState<{
    file: VaultFileRecord | null;
    targetPath: string;
  }>({ file: null, targetPath: "" });
  const [deleteTarget, setDeleteTarget] = React.useState<VaultFileRecord | null>(null);
  const [deleteFolderTarget, setDeleteFolderTarget] = React.useState<string | null>(null);

  const importInputRef = React.useRef<HTMLInputElement | null>(null);
  const closeMobileSidebarRef = React.useRef<() => void>(() => {});
  const previousEditorPathRef = React.useRef<string | null>(null);
  const vaultStatusRef = React.useRef(vaultState.status);
  const filesRef = React.useRef(vaultState.files);
  const displayedEditorPathRef = React.useRef<string | null>(null);
  const lastFocusSyncRef = React.useRef(0);
  const activeVaultIdRef = React.useRef<string | null>(null);
  const confirmBeforeDeleteRef = React.useRef(globalConfig.confirmBeforeDelete);

  const closeMobileSidebar = React.useCallback(() => closeMobileSidebarRef.current(), []);
  const effectiveSettings = React.useMemo(
    () =>
      vaultState.config ? resolveEffectiveSettings(vaultState.config) : DEFAULT_VAULT_SETTINGS,
    [vaultState.config],
  );
  const autoSaveMsRef = React.useRef(effectiveSettings.autoSaveMs);

  const activeVaultIdForP2p =
    vaultState.status === "ready" ? (vaultState.config?.vaultId ?? null) : null;
  const directVaultRootForP2p = vaultState.status === "ready" ? getAbsoluteVaultPath() : null;

  const {
    p2pConnectedCount,
    activeVaultRootForP2p,
    reportDraftPending,
    notifyFileSaved,
    notifyFileDeleted,
  } = useLanSyncBridge({
    vaultId: activeVaultIdForP2p,
    directVaultRoot: directVaultRootForP2p,
    isReady: vaultState.status === "ready",
    files: vaultState.files,
  });

  const getExpectedDiskState = React.useCallback((relPath: string) => {
    const vaultId = activeVaultIdRef.current;
    return vaultId ? getExternalSyncBaseline(vaultId, relPath) : null;
  }, []);
  const isSavePaused = React.useCallback(
    (relPath: string) =>
      activeVaultIdRef.current ? isExternalSyncPaused(activeVaultIdRef.current, relPath) : false,
    [],
  );
  const conflictHandlerRef = React.useRef<(conflict: ExternalConflict) => void>(() => {});
  const onExternalConflict = React.useCallback((conflict: ExternalConflict) => {
    conflictHandlerRef.current(conflict);
  }, []);

  const {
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
  } = useVaultAutosave({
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
  });

  const externalSync = useVaultExternalSync({
    vaultIdRef: activeVaultIdRef,
    displayedEditorPathRef,
    pendingWriteRef,
    saveTimerRef,
    dirtyHistoryPathsRef,
    saveStateRef,
    setSaveState,
    setVaultState,
    reportDraftPending,
  });
  React.useEffect(() => {
    conflictHandlerRef.current = externalSync.handleExternalConflict;
  }, [externalSync.handleExternalConflict]);

  const {
    updateStatus,
    updateBannerDismissed,
    updateInstalling,
    dismissBanner,
    checkForUpdates,
    restartAndUpdate,
  } = useAppUpdater({
    autoCheckUpdates: globalConfig.autoCheckUpdates,
    flushPendingSave,
  });

  useCalendarAutoSync();

  const routePageId = React.useMemo(
    () => (routePageSlug ? extractPageIdFromSlug(routePageSlug) : null),
    [routePageSlug],
  );
  const activeNotePath = React.useMemo(() => {
    if (routePageId) {
      const vaultId = vaultState.config?.vaultId;
      const byId = vaultState.files.find((f) => getVaultPageId(f, vaultId) === routePageId);
      if (byId) return byId.path;
    }
    if (!noteQuery) return null;
    const clean = normalizeVaultPath(noteQuery);
    return vaultState.files.some((f) => f.path === clean) ? clean : null;
  }, [noteQuery, routePageId, vaultState.config?.vaultId, vaultState.files]);

  const hasActiveRouteNote = Boolean(noteQuery || routePageSlug);
  const activeFile = React.useMemo(
    () =>
      activeNotePath ? (vaultState.files.find((f) => f.path === activeNotePath) ?? null) : null,
    [activeNotePath, vaultState.files],
  );
  const favoriteFiles = React.useMemo(
    () => vaultState.files.filter((f) => f.pinned),
    [vaultState.files],
  );
  const canvasFiles = React.useMemo(
    () => vaultState.files.filter((f) => isCanvasFilePath(f.path)),
    [vaultState.files],
  );
  const displayedEditorFile = React.useMemo(
    () => activeFile ?? (routeMode === "canvas" ? (canvasFiles[0] ?? null) : null),
    [activeFile, routeMode, canvasFiles],
  );
  const vaultTree = React.useMemo(
    () => buildVaultTree(vaultState.files, vaultState.folders),
    [vaultState.files, vaultState.folders],
  );

  const { setLiveTitleOverride, handleActiveIconChange } = useWorkspaceFavicon({
    displayedEditorFile,
    displayedEditorPathRef,
    routeMode,
    hasActiveRouteNote,
  });

  const {
    openFileInWorkspace,
    handleActiveTitleChange,
    handleCloseActiveFile,
    navigateToNote,
    handleOpenGraphMap,
  } = useVaultNavigation({
    router,
    routeMode,
    routeWorkspaceSlug,
    routePageSlug,
    noteQuery,
    hasActiveRouteNote,
    activeFile,
    vaultState,
    filesRef,
    displayedEditorPathRef,
    pendingWriteRef,
    setVaultState,
    setSettingsOpen,
    setLiveTitleOverride,
    closeMobileSidebar,
    flushPendingSave,
    commitVersionSnapshot,
  });

  const { conflict, syncBaselinesFromSnapshot, reconcileActivePath } = externalSync;

  const refreshVault = React.useCallback(async () => {
    try {
      const next = await loadVaultSnapshot();
      const pending = pendingWriteRef.current;
      syncBaselinesFromSnapshot(next);
      if (next.status === "ready" && (pending || conflict)) {
        const overlayPath = pending?.path ?? conflict?.path;
        const overlayContent = pending?.content ?? conflict?.localContent;
        setVaultState({
          ...next,
          files: next.files.map((f) =>
            f.path === overlayPath && overlayContent !== undefined
              ? { ...f, content: overlayContent }
              : f,
          ),
        });
      } else {
        setVaultState(next);
      }
      if (next.status === "ready" && !pending && !conflict) {
        void reconcileActivePath();
      }
      setWorkspaceError(null);
      return next;
    } catch (err) {
      setWorkspaceError(
        err instanceof Error ? err.message : "Could not read files from local vault.",
      );
      return null;
    }
  }, [conflict, pendingWriteRef, reconcileActivePath, syncBaselinesFromSnapshot]);

  const syncLocalSnapshot = React.useCallback(async () => {
    const cached = getCachedVaultSnapshot();
    if (cached) {
      setVaultState(cached);
      return cached;
    }
    return refreshVault();
  }, [refreshVault]);

  const fileOps = useVaultFileOps({
    vaultFiles: vaultState.files,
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
  });

  // Restore saved vault handle / browser cache on mount & load global preferences.
  React.useEffect(() => {
    let cancelled = false;
    void restoreSavedVault().then(async (next) => {
      if (cancelled) return;
      setGlobalConfig(readGlobalConfig());
      setVaultState(next);
      setHydrating(false);
      if (next.config) setTheme(resolveEffectiveSettings(next.config).theme);
      if (next.status === "ready") {
        syncBaselinesFromSnapshot(next);
        const list = await listSavedVaults();
        if (!cancelled) setSavedVaults(list);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [setTheme, syncBaselinesFromSnapshot]);

  // Keep refs fresh for event listeners and async callbacks.
  React.useEffect(() => {
    vaultStatusRef.current = vaultState.status;
    filesRef.current = vaultState.files;
    autoSaveMsRef.current = effectiveSettings.autoSaveMs;
    displayedEditorPathRef.current = displayedEditorFile?.path ?? null;
    confirmBeforeDeleteRef.current = globalConfig.confirmBeforeDelete;
    activeVaultIdRef.current = vaultState.config?.vaultId ?? null;
  }, [
    vaultState.status,
    vaultState.files,
    vaultState.config?.vaultId,
    effectiveSettings.autoSaveMs,
    displayedEditorFile,
    globalConfig.confirmBeforeDelete,
  ]);

  // Keyboard shortcuts: Ctrl/Cmd+K (search) and Ctrl/Cmd+S (explicit save + version snapshot).
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "k" || e.code === "KeyK")) {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "s" || e.code === "KeyS")) {
        const activePath = displayedEditorPathRef.current;
        if (!activePath) return;
        e.preventDefault();
        const liveContent =
          pendingWriteRef.current?.path === activePath
            ? pendingWriteRef.current.content
            : filesRef.current.find((f) => f.path === activePath)?.content;
        void flushPendingSave().then((ok) => {
          if (ok) void commitVersionSnapshot(activePath, liveContent);
        });
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [commitVersionSnapshot, flushPendingSave, pendingWriteRef]);

  // Multi-tab & native filesystem sync.
  React.useEffect(() => {
    let syncTimer: number | null = null;
    const scheduleRefresh = () => {
      // If the user has an unsaved draft, don't reload the whole snapshot over it.
      // Still reconcile the active file so an external edit surfaces as a conflict
      // immediately instead of waiting for the next autosave attempt.
      if (pendingWriteRef.current !== null) {
        void reconcileActivePath();
        return;
      }
      if (syncTimer !== null) window.clearTimeout(syncTimer);
      syncTimer = window.setTimeout(() => {
        syncTimer = null;
        if (pendingWriteRef.current === null) void refreshVault();
      }, 180);
    };
    const unsubscribe = subscribeVaultSyncEvents((event) => {
      if (activeVaultIdRef.current && event.vaultId === activeVaultIdRef.current) scheduleRefresh();
    });
    const unsubscribeLocal = subscribeLocalVaultSyncEvents((event) => {
      if (
        event.source === "p2p" &&
        activeVaultIdRef.current &&
        event.vaultId === activeVaultIdRef.current
      ) {
        scheduleRefresh();
      }
    });
    let unlistenNative: (() => void) | null = null;
    void listenVaultChanged(() => scheduleRefresh()).then((fn) => {
      unlistenNative = fn;
    });
    return () => {
      unsubscribe();
      unsubscribeLocal();
      unlistenNative?.();
      if (syncTimer !== null) window.clearTimeout(syncTimer);
    };
  }, [pendingWriteRef, reconcileActivePath, refreshVault]);

  // Snapshot outgoing file when switching via URL/back/forward, and check the
  // newly opened file for external edits that landed while it was in background.
  React.useEffect(() => {
    const nextPath = displayedEditorFile?.path ?? null;
    const prevPath = previousEditorPathRef.current;
    previousEditorPathRef.current = nextPath;
    if (prevPath && prevPath !== nextPath) {
      void commitVersionSnapshot(prevPath);
      void reconcileActivePath();
    }
  }, [commitVersionSnapshot, displayedEditorFile?.path, reconcileActivePath]);

  // Flush unsaved edits on tab close, history pop, visibility hide, and unmount.
  React.useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (
        pendingWriteRef.current ||
        saveStateRef.current === "dirty" ||
        saveStateRef.current === "saving"
      ) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    const onFocusSync = () => {
      const now = Date.now();
      if (now - lastFocusSyncRef.current < 5000) return;
      if (
        vaultStatusRef.current === "ready" &&
        !pendingWriteRef.current &&
        saveStateRef.current === "saved"
      ) {
        lastFocusSyncRef.current = now;
        void loadVaultSnapshot()
          .then((next) => {
            if (next.status === "ready" && !pendingWriteRef.current) {
              syncBaselinesFromSnapshot(next);
              if (!externalSync.conflict) {
                setVaultState(next);
                void reconcileActivePath();
              }
            }
          })
          .catch(() => {});
      }
    };
    const onExitFlush = () => {
      const outgoingPath = displayedEditorPathRef.current;
      void flushPendingSave().then(() => void commitVersionSnapshot(outgoingPath));
    };
    const onVisibilityChange = () => {
      if (document.hidden) onExitFlush();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("focus", onFocusSync);
    window.addEventListener("popstate", onExitFlush);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("focus", onFocusSync);
      window.removeEventListener("popstate", onExitFlush);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      onExitFlush();
    };
  }, [
    commitVersionSnapshot,
    externalSync.conflict,
    flushPendingSave,
    pendingWriteRef,
    reconcileActivePath,
    saveStateRef,
    syncBaselinesFromSnapshot,
  ]);

  const getHistoryCurrentContent = React.useCallback(() => {
    const path = displayedEditorFile?.path;
    return path && pendingWriteRef.current?.path === path
      ? pendingWriteRef.current.content
      : (displayedEditorFile?.content ?? "");
  }, [displayedEditorFile, pendingWriteRef]);

  const handleHistoryRestore = React.useCallback(
    (restored: string) => {
      const targetPath = displayedEditorFile?.path;
      if (!targetPath) return;
      setVaultState((prev) => ({
        ...prev,
        files: prev.files.map((f) => (f.path === targetPath ? { ...f, content: restored } : f)),
      }));
      handleMarkdownChange(restored, targetPath);
      setHistoryRestoreNonce((n) => n + 1);
      void flushPendingSave();
    },
    [displayedEditorFile?.path, flushPendingSave, handleMarkdownChange],
  );

  const handleHistoryClose = React.useCallback(() => setHistoryOpen(false), []);
  const handleOpenHistory = React.useCallback(async () => {
    const activePath = displayedEditorPathRef.current;
    const liveContent =
      activePath && pendingWriteRef.current?.path === activePath
        ? pendingWriteRef.current.content
        : filesRef.current.find((f) => f.path === activePath)?.content;
    await flushPendingSave();
    await commitVersionSnapshot(activePath, liveContent);
    setHistoryOpen(true);
  }, [commitVersionSnapshot, flushPendingSave, pendingWriteRef]);

  const nodeHistoryState = useNodeHistoryState({
    active: historyOpen && Boolean(displayedEditorFile),
    filePath: displayedEditorFile?.path ?? "",
    fileTitle: displayedEditorFile?.title ?? "",
    currentContent: displayedEditorFile?.content ?? "",
    getCurrentContent: getHistoryCurrentContent,
    onClose: handleHistoryClose,
    onRestoreContent: handleHistoryRestore,
  });

  const applyConnectedVaultState = React.useCallback(
    async (next: VaultConnectionState, resetActiveNote = false) => {
      clearExternalSyncState();
      syncBaselinesFromSnapshot(next);
      setVaultState(next);
      setSaveState("saved");
      setWorkspaceError(null);
      setGlobalConfig(readGlobalConfig());
      if (next.config) setTheme(resolveEffectiveSettings(next.config).theme);
      setSavedVaults(await listSavedVaults());
      setVaultSwitcherOpen(false);
      setRevisitOnboarding(false);
      if (resetActiveNote && hasActiveRouteNote) {
        router.replace(routeMode === "overview" ? "/home" : "/library");
      }
    },
    [hasActiveRouteNote, routeMode, router, setSaveState, setTheme, syncBaselinesFromSnapshot],
  );

  const handleConfigUpdated = React.useCallback((nextCfg: ModusVaultConfig) => {
    setVaultState((prev) => ({
      ...prev,
      vaultPath: nextCfg.vaultPath,
      vaultName: nextCfg.vaultName,
      config: nextCfg,
    }));
  }, []);

  const handleSyncDiskPermission = React.useCallback(async () => {
    try {
      await applyConnectedVaultState(await grantSavedVaultPermission(), false);
    } catch (err) {
      setWorkspaceError(
        err instanceof Error ? err.message : "Could not grant disk access permission.",
      );
    }
  }, [applyConnectedVaultState]);

  const handleSwitchSavedVault = React.useCallback(
    async (vaultId: string) => {
      closeMobileSidebar();
      setVaultSwitcherBusyId(vaultId);
      try {
        await flushPendingSave();
        await applyConnectedVaultState(await switchSavedVault(vaultId), true);
      } catch (err) {
        setWorkspaceError(
          err instanceof Error ? err.message : "Could not switch to the selected vault.",
        );
      } finally {
        setVaultSwitcherBusyId(null);
      }
    },
    [applyConnectedVaultState, closeMobileSidebar, flushPendingSave],
  );

  const handleAddNewVault = React.useCallback(async () => {
    closeMobileSidebar();
    if (isNativeAppVaultSupported()) {
      await flushPendingSave();
      setSettingsOpen(false);
      setHistoryOpen(false);
      setRevisitOnboarding(true);
      return;
    }
    setVaultSwitcherBusyId("__NEW__");
    try {
      await flushPendingSave();
      await applyConnectedVaultState(await connectDiskVault(), true);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setWorkspaceError(
          err instanceof Error ? err.message : "Could not connect or create vault folder.",
        );
      }
    } finally {
      setVaultSwitcherBusyId(null);
    }
  }, [applyConnectedVaultState, closeMobileSidebar, flushPendingSave]);

  const handleToggleFolder = React.useCallback(
    (fp: string) => setExpandedFolders((prev) => ({ ...prev, [fp]: !(prev[fp] ?? true) })),
    [],
  );
  const handleSelectNote = React.useCallback(
    (np: string) => void navigateToNote(np),
    [navigateToNote],
  );
  const handleNewNoteInFolder = React.useCallback(
    (fp: string) => void fileOps.handleCreateFileDirect("note", fp),
    [fileOps],
  );
  const handleCreateFileCb = React.useCallback(
    (kind: "note" | "canvas" | "database", folder?: string) =>
      void fileOps.handleCreateFileDirect(kind, folder),
    [fileOps],
  );
  const handleOpenRenameModal = React.useCallback(
    (target: VaultFileRecord) => setRenameModal({ file: target, targetPath: target.path }),
    [],
  );
  const handleThemeChange = React.useCallback((nextTheme: "light" | "dark" | "system") => {
    void updateConfigOverrides({ theme: nextTheme })
      .then((cfg) => setVaultState((prev) => ({ ...prev, config: cfg })))
      .catch(() => {});
  }, []);
  const handleOpenDeviceSyncSettings = React.useCallback(() => {
    setHistoryOpen(false);
    setSettingsInitialSection("sync");
    setSettingsOpen(true);
  }, []);
  const handleToggleSettings = React.useCallback(() => {
    setHistoryOpen(false);
    setSettingsInitialSection("vault");
    setSettingsOpen((prev) => !prev);
  }, []);
  const handleVaultSwitcherOpenChange = React.useCallback((open: boolean) => {
    setVaultSwitcherOpen(open);
    if (open) void listSavedVaults().then(setSavedVaults);
  }, []);
  const handleOpenSearch = React.useCallback(() => setSearchOpen(true), []);
  const handleCloseSettings = React.useCallback(() => setSettingsOpen(false), []);
  const handleOpenNewFolder = React.useCallback(
    () => setNewFolderModal({ open: true, name: "" }),
    [],
  );
  const handleRefreshVaultCb = React.useCallback(() => void refreshVault(), [refreshVault]);
  const handleSyncDiskCb = React.useCallback(
    () => void handleSyncDiskPermission(),
    [handleSyncDiskPermission],
  );

  const deleteFolderStats = React.useMemo(
    () =>
      deleteFolderTarget
        ? {
            notes: vaultState.files.filter(
              (f) =>
                f.folder === deleteFolderTarget || f.folder.startsWith(`${deleteFolderTarget}/`),
            ).length,
            subfolders: vaultState.folders.filter(
              (dir) => dir !== deleteFolderTarget && dir.startsWith(`${deleteFolderTarget}/`),
            ).length,
          }
        : null,
    [deleteFolderTarget, vaultState.files, vaultState.folders],
  );

  if (hydrating) {
    return (
      <VaultWorkspaceSkeleton
        mode={routeMode === "overview" ? "home" : routeMode === "recent" ? "library" : routeMode}
      />
    );
  }

  if (vaultState.status !== "ready" || !vaultState.config || revisitOnboarding) {
    return (
      <div className="min-h-dvh overflow-x-clip bg-background text-foreground">
        <VaultOnboarding
          state={revisitOnboarding ? { ...vaultState, status: "uninitialized" } : vaultState}
          onCancel={revisitOnboarding ? () => setRevisitOnboarding(false) : undefined}
          onConnected={(next) => {
            setRevisitOnboarding(false);
            void applyConnectedVaultState(next, false);
          }}
        />
      </div>
    );
  }

  const isCanvasActive = displayedEditorFile ? isCanvasFilePath(displayedEditorFile.path) : false;
  const isDatabaseActive = displayedEditorFile
    ? isDatabaseFilePath(displayedEditorFile.path)
    : false;
  const usesViewportCanvasShell = Boolean(
    !settingsOpen && (displayedEditorFile || routeMode === "map" || routeMode === "canvas"),
  );
  const showDiskSyncBanner =
    vaultState.syncSource === "browser-cache" || Boolean(vaultState.pendingDiskSync);

  return (
    <SidebarProvider data-vault-workspace="true">
      <MobileSidebarAutoClose
        closeRef={closeMobileSidebarRef}
        routeKey={`${routeMode}:${activeNotePath ?? ""}:${settingsOpen ? "1" : "0"}`}
      />
      <a
        href="#workspace-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-xs focus:font-medium focus:text-foreground focus:outline-2 focus:outline-brand-purple"
      >
        Skip to main content
      </a>

      <WorkspaceSidebar
        routeMode={routeMode}
        hasActiveRouteNote={hasActiveRouteNote}
        hasActiveFile={Boolean(activeFile)}
        isCanvasActive={isCanvasActive}
        activeNotePath={activeNotePath}
        vaultId={vaultState.config.vaultId}
        vaultName={vaultState.vaultName}
        vaultPath={vaultState.vaultPath}
        syncSource={vaultState.syncSource === "browser-cache" ? "browser-cache" : "disk"}
        pendingDiskSync={vaultState.pendingDiskSync}
        settingsOpen={settingsOpen}
        updateStatus={updateStatus}
        favoriteFiles={favoriteFiles}
        vaultTree={vaultTree}
        expandedFolders={expandedFolders}
        vaultSwitcherOpen={vaultSwitcherOpen}
        savedVaults={savedVaults}
        vaultSwitcherBusyId={vaultSwitcherBusyId}
        importInputRef={importInputRef}
        onRefreshVault={handleRefreshVaultCb}
        onCreateFile={handleCreateFileCb}
        onOpenSearch={handleOpenSearch}
        onImportFiles={(files) => void fileOps.handleImportFiles(files)}
        onCloseSettings={handleCloseSettings}
        onCloseMobileSidebar={closeMobileSidebar}
        onToggleSettings={handleToggleSettings}
        onOpenNewFolder={handleOpenNewFolder}
        onToggleFolder={handleToggleFolder}
        onSelectNote={handleSelectNote}
        onNewNoteInFolder={handleNewNoteInFolder}
        onDeleteFolder={fileOps.requestDeleteFolder}
        onTogglePin={(file) => void fileOps.handleToggleFavorite(file)}
        onRenameMove={handleOpenRenameModal}
        onExportFile={downloadMarkdownFile}
        onDeleteNote={fileOps.requestDeleteNote}
        onSyncDiskPermission={handleSyncDiskCb}
        onVaultSwitcherOpenChange={handleVaultSwitcherOpenChange}
        onSwitchVault={(id) => void handleSwitchSavedVault(id)}
        onAddNewVault={() => void handleAddNewVault()}
        onThemeChange={handleThemeChange}
      />

      <SidebarInset
        className={`relative flex flex-col bg-background ${
          effectiveSettings.fontStyle === "mono"
            ? "font-mono"
            : effectiveSettings.fontStyle === "serif"
              ? "font-serif"
              : "font-sans"
        } ${usesViewportCanvasShell ? "h-dvh overflow-hidden" : "min-h-dvh overflow-x-clip"}`}
      >
        {showDiskSyncBanner && (
          <DiskSyncBanner
            vaultName={vaultState.vaultName}
            pendingDiskSync={Boolean(vaultState.pendingDiskSync)}
            onResumeSync={handleSyncDiskCb}
          />
        )}

        {!displayedEditorFile && (
          <MobileWorkspaceTopbar
            routeMode={routeMode}
            vaultName={vaultState.vaultName}
            p2pConnectedCount={p2pConnectedCount}
            onOpenDeviceSync={handleOpenDeviceSyncSettings}
            onOpenSearch={handleOpenSearch}
            onCreateNew={() => handleCreateFileCb(routeMode === "canvas" ? "canvas" : "note")}
          />
        )}

        {workspaceError && (
          <WorkspaceErrorBanner
            error={workspaceError}
            needsPermissionRecovery={showDiskSyncBanner}
            onReconnectDisk={handleSyncDiskCb}
            onRefreshVault={handleRefreshVaultCb}
            onDismiss={() => setWorkspaceError(null)}
          />
        )}

        {conflict && (
          <ExternalConflictBar
            conflict={conflict}
            open={externalSync.conflictBarOpen}
            onExpand={() => externalSync.setConflictBarOpen((prev) => !prev)}
            onKeepExternal={() => void externalSync.resolveKeepExternal()}
            onKeepLocal={() => void externalSync.resolveKeepLocal()}
            onCompareMerge={() => externalSync.setConflictViewOpen(true)}
          />
        )}

        {!conflict && externalSync.notice && (
          <ExternalSyncNoticeBar message={externalSync.notice.message} />
        )}

        {conflict && externalSync.conflictViewOpen ? (
          <ExternalConflictDiffView
            key={`${conflict.path}:${conflict.external.lastModified}:${conflict.localContent.length}`}
            conflict={conflict}
            onClose={() => externalSync.setConflictViewOpen(false)}
            onSaveMerged={(content) => {
              void externalSync.resolveMerged(content).then(() => {
                externalSync.setConflictViewOpen(false);
              });
            }}
          />
        ) : (
          <WorkspaceContentOutlet
            routeMode={routeMode}
            settingsOpen={settingsOpen}
            settingsInitialSection={settingsInitialSection}
            historyOpen={historyOpen}
            historyRestoreNonce={historyRestoreNonce + externalSync.externalRevisionNonce}
            nodeHistoryState={nodeHistoryState}
            displayedEditorFile={displayedEditorFile}
            activeNotePath={activeNotePath}
            isCanvasActive={isCanvasActive}
            isDatabaseActive={isDatabaseActive}
            showMoveTo={showMoveTo}
            vaultState={vaultState}
            vaultConfig={vaultState.config}
            globalConfig={globalConfig}
            effectiveSettings={effectiveSettings}
            saveState={saveState}
            p2pConnectedCount={p2pConnectedCount}
            lanSyncRoot={activeVaultRootForP2p}
            updateStatus={updateStatus}
            importInputRef={importInputRef}
            onCloseSettings={handleCloseSettings}
            onConfigUpdated={handleConfigUpdated}
            onGlobalConfigUpdated={setGlobalConfig}
            onSyncDisk={handleSyncDiskCb}
            onOpenOnboarding={() => {
              setSettingsOpen(false);
              setRevisitOnboarding(true);
            }}
            onOpenDeviceSync={handleOpenDeviceSyncSettings}
            onCheckForUpdates={() => void checkForUpdates()}
            onRestartAndUpdate={() => void restartAndUpdate()}
            onHistoryClose={handleHistoryClose}
            onOpenHistory={() => void handleOpenHistory()}
            onRetrySave={handleRetrySave}
            onChangeMarkdown={handleMarkdownChange}
            onTitleChange={handleActiveTitleChange}
            onIconChange={handleActiveIconChange}
            onTogglePin={(file) => void fileOps.handleToggleFavorite(file)}
            onOpenWikiLink={(target) => void fileOps.handleOpenWikiLink(target)}
            onOpenGraphMap={handleOpenGraphMap}
            onOpenOrCreateCanvas={(src) => void fileOps.handleOpenOrCreateCanvas(src)}
            onDownloadActiveFile={fileOps.handleDownloadActiveFile}
            onCloseActiveFile={() => void handleCloseActiveFile()}
            onDuplicatePage={(target) => void fileOps.handleDuplicatePage(target)}
            onRenameMovePage={handleOpenRenameModal}
            onMoveToFolder={fileOps.handleMoveNoteToFolder}
            onDeletePage={fileOps.requestDeleteNote}
            onThemeChange={handleThemeChange}
            onOpenNote={handleSelectNote}
            onCreateFile={handleCreateFileCb}
            syncLocalSnapshot={syncLocalSnapshot}
          />
        )}
      </SidebarInset>

      {searchOpen && (
        <VaultCommandPalette
          open={searchOpen}
          onOpenChange={setSearchOpen}
          files={vaultState.files}
          recentEntries={vaultState.config.recentFiles}
          activeFile={displayedEditorFile}
          resolvedTheme={resolvedTheme}
          renderFileGlyph={(file) => {
            const canvas = isCanvasFilePath(file.path);
            const database = isDatabaseFilePath(file.path);
            return (
              <VaultPageGlyph
                icon={file.icon}
                className="size-4 text-sm"
                fallback={
                  <PikaIcon
                    icon={
                      canvas
                        ? LayerThreeIcon
                        : database
                          ? DatabaseIcon
                          : file.pinned
                            ? StarIcon
                            : File02Icon
                    }
                    className={`size-4 ${
                      canvas || database || file.pinned
                        ? "text-brand-purple"
                        : "text-muted-foreground"
                    }`}
                    aria-hidden="true"
                  />
                }
              />
            );
          }}
          onOpenNote={handleSelectNote}
          onNavigateRoute={(href) => router.push(href)}
          onCreateFile={handleCreateFileCb}
          onNewFolder={handleOpenNewFolder}
          onOpenSync={() => setP2pDialogOpen(true)}
          onOpenSettings={() => {
            setSettingsInitialSection("vault");
            setSettingsOpen(true);
          }}
          onRefreshVault={handleRefreshVaultCb}
          onToggleTheme={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
          onToggleFavorite={(target) => void fileOps.handleToggleFavorite(target)}
          onDuplicatePage={(target) => void fileOps.handleDuplicatePage(target)}
          onRenameMovePage={handleOpenRenameModal}
          onExportPage={downloadMarkdownFile}
        />
      )}

      <WorkspaceDialogs
        newFolderModal={newFolderModal}
        renameModal={renameModal}
        deleteTarget={deleteTarget}
        deleteFolderTarget={deleteFolderTarget}
        deleteFolderStats={deleteFolderStats}
        onNewFolderChange={setNewFolderModal}
        onNewFolderSubmit={(e) => {
          e.preventDefault();
          void fileOps.handleCreateFolder(newFolderModal.name);
        }}
        onRenameChange={setRenameModal}
        onRenameSubmit={(e) => {
          e.preventDefault();
          void fileOps.handleRenameFile(renameModal.file, renameModal.targetPath);
        }}
        onCancelDeleteNote={() => setDeleteTarget(null)}
        onConfirmDeleteNote={() => {
          if (deleteTarget) void fileOps.executeDeleteNote(deleteTarget);
        }}
        onCancelDeleteFolder={() => setDeleteFolderTarget(null)}
        onConfirmDeleteFolder={() => {
          if (deleteFolderTarget) void fileOps.executeDeleteFolder(deleteFolderTarget);
        }}
      />

      {!updateBannerDismissed && (
        <UpdateBanner
          status={updateStatus}
          installing={updateInstalling}
          onRestartAndUpdate={() => void restartAndUpdate()}
          onDismiss={dismissBanner}
          onOpenReleaseNotes={() => {
            setHistoryOpen(false);
            setSettingsInitialSection("updates");
            setSettingsOpen(true);
          }}
        />
      )}

      {p2pDialogOpen && (
        <VaultP2PSyncDialog
          open={p2pDialogOpen}
          onOpenChange={setP2pDialogOpen}
          vaultId={activeVaultIdForP2p}
          vaultRoot={activeVaultRootForP2p}
        />
      )}

      {historyOpen && displayedEditorFile && (
        <NodeHistorySidebar
          state={nodeHistoryState}
          filePath={displayedEditorFile.path}
          onClose={handleHistoryClose}
        />
      )}
    </SidebarProvider>
  );
}
