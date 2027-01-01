"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useTheme } from "next-themes";
import { PikaIcon } from "@pikaicons/react";
import { DatabaseIcon, File02Icon, LayerThreeIcon, StarIcon } from "@pikaicons/core-free";

import { VaultPageGlyph } from "@/components/editor/page-customization";
import { useNodeHistoryState } from "@/components/history/node-history-panel";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { WorkspaceDialogs } from "@/components/workspace/dialogs/workspace-dialogs";
import { useAppUpdater } from "@/components/workspace/hooks/use-app-updater";
import { useCalendarAutoSync } from "@/components/workspace/hooks/use-calendar-auto-sync";
import { useLanSyncBridge } from "@/components/workspace/hooks/use-lan-sync-bridge";
import { useVaultAutosave } from "@/components/workspace/hooks/use-vault-autosave";
import { useWorkspaceFavicon } from "@/components/workspace/hooks/use-workspace-favicon";
import { EmptyCanvasState } from "@/components/workspace/shell/empty-canvas-state";
import { MobileWorkspaceTopbar } from "@/components/workspace/shell/mobile-workspace-topbar";
import {
  DiskSyncBanner,
  WorkspaceErrorBanner,
} from "@/components/workspace/shell/workspace-banners";
import { MobileSidebarAutoClose } from "@/components/workspace/sidebar/mobile-sidebar-auto-close";
import { WorkspaceSidebar } from "@/components/workspace/sidebar/workspace-sidebar";
import { UpdateBanner } from "@/components/workspace/update-banner";
import {
  downloadMarkdownFile,
  readSavedParentFolder,
  writeSavedParentFolder,
} from "@/components/workspace/utils/workspace-utils";
import { VaultOnboarding } from "@/components/workspace/vault-onboarding";
import {
  type SettingsSectionId,
  VaultSettingsView,
} from "@/components/workspace/vault-settings-view";
import { VaultWorkspaceSkeleton } from "@/components/workspace/vault-skeleton";
import { isCanvasFilePath, stripVaultExtension } from "@/lib/modus-canvas";
import { isDatabaseFilePath } from "@/lib/modus-db";
import {
  getBacklinksForFile,
  getOutgoingLinksForFile,
  resolveVaultTarget,
} from "@/lib/modus-graph";
import {
  buildVaultPagePath,
  extractPageIdFromSlug,
  generatePageId,
  getVaultPageId,
} from "@/lib/modus-routes";
import {
  buildVaultTree,
  connectDiskVault,
  createVaultFolder,
  createVaultNote,
  DEFAULT_GLOBAL_CONFIG,
  DEFAULT_VAULT_SETTINGS,
  deleteVaultFolder,
  deleteVaultNote,
  findAvailableNotePath,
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
  recordRecentNoteOpen,
  renameOrMoveVaultNote,
  resolveEffectiveSettings,
  restoreSavedVault,
  type SavedVaultSummary,
  saveVaultFile,
  switchSavedVault,
  togglePinnedNote,
  updateConfigOverrides,
  type VaultConnectionState,
  type VaultFileRecord,
} from "@/lib/modus-vault";
import { isStaticAppTarget } from "@/lib/platform";
import { listenVaultChanged } from "@/lib/vault-fs-native";
import { subscribeLocalVaultSyncEvents, subscribeVaultSyncEvents } from "@/lib/vault-sync-channel";

// Code-split heavy route views so opening /home or a note never downloads Excalidraw, Force Graph, or Calendar.
const BlockEditor = dynamic(
  () => import("@/components/editor/block-editor").then((mod) => mod.BlockEditor),
  { ssr: false, loading: () => <VaultWorkspaceSkeleton mode="home" /> },
);
const VaultCanvasEditor = dynamic(
  () => import("@/components/canvas/vault-canvas-editor").then((mod) => mod.VaultCanvasEditor),
  { ssr: false, loading: () => <VaultWorkspaceSkeleton mode="canvas" /> },
);
const VaultDatabaseView = dynamic(
  () => import("@/components/database/vault-database-view").then((mod) => mod.VaultDatabaseView),
  { ssr: false, loading: () => <VaultWorkspaceSkeleton mode="home" /> },
);
const VaultGraphMap = dynamic(
  () => import("@/components/canvas/vault-graph-map").then((mod) => mod.VaultGraphMap),
  { ssr: false, loading: () => <VaultWorkspaceSkeleton mode="map" /> },
);
const VaultLibraryView = dynamic(
  () => import("@/components/workspace/vault-library-view").then((mod) => mod.VaultLibraryView),
  { ssr: false, loading: () => <VaultWorkspaceSkeleton mode="library" /> },
);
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
const NodeHistoryDiffView = dynamic(
  () => import("@/components/history/node-history-panel").then((mod) => mod.NodeHistoryDiffView),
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
  /** Opens the "Move to folder" picker when the route includes `?showMoveTo=true`. */
  showMoveTo?: boolean;
  /** Remembers the chosen parent folder for future new pages (`?saveParent=true`). */
  saveParent?: boolean;
}

/**
 * Orchestrates the Vault Workspace shell across `/home`, `/library`, `/canvas`, and `/map`.
 * Volatile save, sync, updater, calendar, and favicon lifecycles live in isolated hooks so
 * typing and background ticks never re-render the sidebar or modals unnecessarily.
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

  const closeMobileSidebar = React.useCallback(() => {
    closeMobileSidebarRef.current();
  }, []);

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

  const {
    saveState,
    setSaveState,
    saveStateRef,
    pendingWriteRef,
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
  });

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

  // Restore saved vault handle / browser cache on mount & load global preferences.
  React.useEffect(() => {
    let cancelled = false;
    void restoreSavedVault().then(async (next) => {
      if (cancelled) return;
      setGlobalConfig(readGlobalConfig());
      setVaultState(next);
      setHydrating(false);
      if (next.config) {
        setTheme(resolveEffectiveSettings(next.config).theme);
      }
      if (next.status === "ready") {
        const list = await listSavedVaults();
        if (!cancelled) setSavedVaults(list);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [setTheme]);

  const refreshVault = React.useCallback(async () => {
    try {
      const next = await loadVaultSnapshot();
      const pending = pendingWriteRef.current;
      if (pending && next.status === "ready") {
        setVaultState({
          ...next,
          files: next.files.map((f) =>
            f.path === pending.path ? { ...f, content: pending.content } : f,
          ),
        });
      } else {
        setVaultState(next);
      }
      setWorkspaceError(null);
      return next;
    } catch (err) {
      setWorkspaceError(
        err instanceof Error ? err.message : "Could not read files from local vault.",
      );
      return null;
    }
  }, [pendingWriteRef]);

  const syncLocalSnapshot = React.useCallback(async () => {
    const cached = getCachedVaultSnapshot();
    if (cached) {
      setVaultState(cached);
      return cached;
    }
    return refreshVault();
  }, [refreshVault]);

  // Ctrl+K / Cmd+K Quick Search Palette and Ctrl+S / Cmd+S explicit save + version snapshot.
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "k" || e.code === "KeyK")) {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "s" || e.code === "KeyS")) {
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

  React.useEffect(() => {
    activeVaultIdRef.current = vaultState.config?.vaultId ?? null;
  }, [vaultState.config?.vaultId]);

  // Multi-tab & native filesystem sync: refresh silently when another tab or peer writes.
  React.useEffect(() => {
    let syncTimer: number | null = null;
    const scheduleRefresh = () => {
      if (pendingWriteRef.current !== null) return;
      if (syncTimer !== null) window.clearTimeout(syncTimer);
      syncTimer = window.setTimeout(() => {
        syncTimer = null;
        if (pendingWriteRef.current === null) void refreshVault();
      }, 180);
    };
    const unsubscribe = subscribeVaultSyncEvents((event) => {
      const currentVaultId = activeVaultIdRef.current;
      if (!currentVaultId || event.vaultId !== currentVaultId) return;
      scheduleRefresh();
    });
    const unsubscribeLocal = subscribeLocalVaultSyncEvents((event) => {
      if (event.source !== "p2p") return;
      const currentVaultId = activeVaultIdRef.current;
      if (!currentVaultId || event.vaultId !== currentVaultId) return;
      scheduleRefresh();
    });
    let unlistenNativeChanged: (() => void) | null = null;
    void listenVaultChanged(() => scheduleRefresh()).then((fn) => {
      unlistenNativeChanged = fn;
    });
    return () => {
      unsubscribe();
      unsubscribeLocal();
      unlistenNativeChanged?.();
      if (syncTimer !== null) window.clearTimeout(syncTimer);
    };
  }, [pendingWriteRef, refreshVault]);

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

  const { setLiveTitleOverride, handleActiveIconChange } = useWorkspaceFavicon({
    displayedEditorFile,
    displayedEditorPathRef,
    routeMode,
    hasActiveRouteNote,
  });

  React.useEffect(() => {
    vaultStatusRef.current = vaultState.status;
    filesRef.current = vaultState.files;
    autoSaveMsRef.current = effectiveSettings.autoSaveMs;
    displayedEditorPathRef.current = displayedEditorFile?.path ?? null;
    confirmBeforeDeleteRef.current = globalConfig.confirmBeforeDelete;
  }, [
    vaultState.status,
    vaultState.files,
    effectiveSettings.autoSaveMs,
    displayedEditorFile,
    globalConfig.confirmBeforeDelete,
  ]);

  const vaultTree = React.useMemo(
    () => buildVaultTree(vaultState.files, vaultState.folders),
    [vaultState.files, vaultState.folders],
  );

  React.useEffect(() => {
    if (vaultState.status !== "ready" || !activeFile || typeof window === "undefined") return;
    if (routeMode === "overview" && noteQuery && !routePageSlug && !isStaticAppTarget()) {
      router.replace(
        buildVaultPagePath({
          vaultName: vaultState.vaultName || "workspace",
          title: activeFile.title,
          pageId: getVaultPageId(activeFile, vaultState.config?.vaultId),
        }),
      );
    }
  }, [
    activeFile,
    noteQuery,
    routeMode,
    routePageSlug,
    router,
    vaultState.config?.vaultId,
    vaultState.status,
    vaultState.vaultName,
  ]);

  React.useEffect(() => {
    if (routeMode === "overview" && !hasActiveRouteNote && typeof window !== "undefined") {
      window.sessionStorage.setItem("modus:home-history", "1");
    }
  }, [hasActiveRouteNote, routeMode]);

  const resolvePageUrl = React.useCallback(
    (notePath: string, titleOverride?: string) => {
      if (isStaticAppTarget()) return `/home/?note=${encodeURIComponent(notePath)}`;
      const file =
        filesRef.current.find((f) => f.path === notePath) ??
        getCachedVaultSnapshot()?.files.find((f) => f.path === notePath);
      const vaultName = vaultState.vaultName || routeWorkspaceSlug || "workspace";
      const pageId = getVaultPageId(file ?? { path: notePath }, vaultState.config?.vaultId);
      return buildVaultPagePath({
        vaultName,
        title: titleOverride !== undefined ? titleOverride : (file?.title ?? ""),
        pageId,
      });
    },
    [routeWorkspaceSlug, vaultState.config?.vaultId, vaultState.vaultName],
  );

  const openFileInWorkspace = React.useCallback(
    (
      notePath: string,
      titleOverride?: string,
      query?: { showMoveTo?: boolean; saveParent?: boolean },
    ) => {
      let url = resolvePageUrl(notePath, titleOverride);
      if (query?.showMoveTo || query?.saveParent) {
        if (isStaticAppTarget()) {
          const params = new URLSearchParams({ note: notePath });
          if (query.showMoveTo) params.set("showMoveTo", "true");
          if (query.saveParent) params.set("saveParent", "true");
          url = `/home/?${params.toString()}`;
        } else {
          const vaultName = vaultState.vaultName || routeWorkspaceSlug || "workspace";
          const file =
            filesRef.current.find((f) => f.path === notePath) ??
            getCachedVaultSnapshot()?.files.find((f) => f.path === notePath);
          const pageId = getVaultPageId(file ?? { path: notePath }, vaultState.config?.vaultId);
          url = buildVaultPagePath({
            vaultName,
            title: titleOverride !== undefined ? titleOverride : (file?.title ?? ""),
            pageId,
            query: {
              showMoveTo: query.showMoveTo ? "true" : undefined,
              saveParent: query.saveParent ? "true" : undefined,
            },
          });
        }
      }
      const hasHomeBase =
        typeof window !== "undefined" &&
        window.sessionStorage.getItem("modus:home-history") === "1";
      if (hasActiveRouteNote || (routeMode !== "overview" && hasHomeBase)) {
        router.replace(url);
      } else {
        router.push(url);
      }
    },
    [
      hasActiveRouteNote,
      resolvePageUrl,
      routeMode,
      routeWorkspaceSlug,
      router,
      vaultState.config?.vaultId,
      vaultState.vaultName,
    ],
  );

  const handleActiveTitleChange = React.useCallback(
    (nextTitle: string, sourcePath?: string) => {
      const targetPath = sourcePath ?? displayedEditorPathRef.current;
      if (!targetPath || typeof window === "undefined") return;
      setLiveTitleOverride({ path: targetPath, title: nextTitle });
      let nextUrl = resolvePageUrl(targetPath, nextTitle);
      const existingParams = new URLSearchParams(window.location.search);
      const preserved = new URLSearchParams();
      if (existingParams.get("showMoveTo") === "true") preserved.set("showMoveTo", "true");
      if (existingParams.get("saveParent") === "true") preserved.set("saveParent", "true");
      const suffix = preserved.toString();
      if (suffix) nextUrl = `${nextUrl}?${suffix}`;
      const currentUrl = `${window.location.pathname}${window.location.search}`;
      if (currentUrl !== nextUrl && window.location.pathname.startsWith("/p/")) {
        window.history.replaceState(window.history.state, "", nextUrl);
      }
    },
    [resolvePageUrl, setLiveTitleOverride],
  );

  const handleCloseActiveFile = React.useCallback(async () => {
    const outgoingPath = displayedEditorPathRef.current;
    const outgoingContent =
      outgoingPath && pendingWriteRef.current?.path === outgoingPath
        ? pendingWriteRef.current.content
        : outgoingPath
          ? filesRef.current.find((f) => f.path === outgoingPath)?.content
          : undefined;
    await flushPendingSave();
    await commitVersionSnapshot(outgoingPath, outgoingContent);
    const hasHomeBase =
      typeof window !== "undefined" && window.sessionStorage.getItem("modus:home-history") === "1";
    if (hasActiveRouteNote && hasHomeBase && routeMode === "overview") {
      router.back();
      return;
    }
    router.replace("/home");
  }, [
    commitVersionSnapshot,
    flushPendingSave,
    hasActiveRouteNote,
    pendingWriteRef,
    routeMode,
    router,
  ]);

  const navigateToNote = React.useCallback(
    async (notePath: string) => {
      closeMobileSidebar();
      setSettingsOpen(false);
      const outgoingPath = displayedEditorPathRef.current;
      const isSwitchingFile = Boolean(outgoingPath && outgoingPath !== notePath);
      const outgoingContent =
        isSwitchingFile && outgoingPath
          ? pendingWriteRef.current?.path === outgoingPath
            ? pendingWriteRef.current.content
            : filesRef.current.find((f) => f.path === outgoingPath)?.content
          : undefined;
      await flushPendingSave();
      if (isSwitchingFile) {
        await commitVersionSnapshot(outgoingPath, outgoingContent);
      }
      const target = filesRef.current.find((f) => f.path === notePath);
      if (target) {
        try {
          const nextCfg = await recordRecentNoteOpen(target);
          if (nextCfg) setVaultState((prev) => ({ ...prev, config: nextCfg }));
        } catch {
          // Non-blocking recent tracking
        }
      }
      openFileInWorkspace(notePath);
    },
    [
      closeMobileSidebar,
      commitVersionSnapshot,
      flushPendingSave,
      openFileInWorkspace,
      pendingWriteRef,
    ],
  );

  React.useEffect(() => {
    const nextPath = displayedEditorFile?.path ?? null;
    const prevPath = previousEditorPathRef.current;
    previousEditorPathRef.current = nextPath;
    if (prevPath && prevPath !== nextPath) void commitVersionSnapshot(prevPath);
  }, [commitVersionSnapshot, displayedEditorFile?.path]);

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
            if (next.status === "ready" && !pendingWriteRef.current) setVaultState(next);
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
  }, [commitVersionSnapshot, flushPendingSave, pendingWriteRef, saveStateRef]);

  const handleOpenWikiLink = async (rawTarget: string) => {
    try {
      const found = resolveVaultTarget(vaultState.files, rawTarget);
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
  };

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
    [flushPendingSave, openFileInWorkspace, saveParent, syncLocalSnapshot],
  );

  const handleOpenOrCreateCanvas = async (sourceFile: VaultFileRecord) => {
    try {
      await flushPendingSave();
      const linkedOutgoing = getOutgoingLinksForFile(vaultState.files, sourceFile).find((f) =>
        isCanvasFilePath(f.path),
      );
      if (linkedOutgoing) {
        await navigateToNote(linkedOutgoing.path);
        return;
      }
      const linkedIncoming = getBacklinksForFile(vaultState.files, sourceFile.path).find((f) =>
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
  };

  const handleCreateFolderSubmit = React.useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!newFolderModal.name.trim()) return;
      try {
        await createVaultFolder(newFolderModal.name);
        setNewFolderModal({ open: false, name: "" });
        await syncLocalSnapshot();
        setWorkspaceError(null);
      } catch (err) {
        setWorkspaceError(err instanceof Error ? err.message : "Could not create folder on disk.");
      }
    },
    [newFolderModal.name, syncLocalSnapshot],
  );

  const handleRenameSubmit = React.useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!renameModal.file || !renameModal.targetPath.trim()) return;
      try {
        await flushPendingSave();
        const oldPath = renameModal.file.path;
        const nextPath = await renameOrMoveVaultNote(oldPath, renameModal.targetPath);
        setRenameModal({ file: null, targetPath: "" });
        await syncLocalSnapshot();
        setWorkspaceError(null);
        if (activeNotePath === oldPath) openFileInWorkspace(nextPath);
      } catch (err) {
        setWorkspaceError(err instanceof Error ? err.message : "Could not rename or move page.");
      }
    },
    [activeNotePath, flushPendingSave, openFileInWorkspace, renameModal, syncLocalSnapshot],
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
    [activeNotePath, flushPendingSave, openFileInWorkspace, saveParent, syncLocalSnapshot],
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
      setSaveState,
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
    [activeNotePath, handleCloseActiveFile, pendingWriteRef, setSaveState, syncLocalSnapshot],
  );

  const requestDeleteNote = React.useCallback(
    (target: VaultFileRecord) => {
      if (!confirmBeforeDeleteRef.current) {
        void executeDeleteNote(target);
        return;
      }
      setDeleteTarget(target);
    },
    [executeDeleteNote],
  );

  const requestDeleteFolder = React.useCallback(
    (folderPath: string) => {
      if (!confirmBeforeDeleteRef.current) {
        void executeDeleteFolder(folderPath);
        return;
      }
      setDeleteFolderTarget(folderPath);
    },
    [executeDeleteFolder],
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
    [openFileInWorkspace, syncLocalSnapshot],
  );

  const handleConfigUpdated = React.useCallback((nextCfg: ModusVaultConfig) => {
    setVaultState((prev) => ({
      ...prev,
      vaultPath: nextCfg.vaultPath,
      vaultName: nextCfg.vaultName,
      config: nextCfg,
    }));
  }, []);

  const applyConnectedVaultState = React.useCallback(
    async (next: VaultConnectionState, resetActiveNote = false) => {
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
    [hasActiveRouteNote, routeMode, router, setSaveState, setTheme],
  );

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
    [applyConnectedVaultState, flushPendingSave],
  );

  const handleCreateOrOpenVaultInWorkspace = React.useCallback(async () => {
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

  const handleToggleFavorite = React.useCallback(async (target: VaultFileRecord) => {
    try {
      const updated = await togglePinnedNote(target.path);
      const next = getCachedVaultSnapshot() ?? (await loadVaultSnapshot());
      setVaultState({ ...next, config: updated ?? next.config });
      setWorkspaceError(null);
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : "Could not update Favorites.");
    }
  }, []);

  const handleToggleFolder = React.useCallback((fp: string) => {
    setExpandedFolders((prev) => ({ ...prev, [fp]: !(prev[fp] ?? true) }));
  }, []);
  const handleSelectNote = React.useCallback(
    (np: string) => void navigateToNote(np),
    [navigateToNote],
  );
  const handleNewNoteInFolder = React.useCallback(
    (fp: string) => void handleCreateFileDirect("note", fp),
    [handleCreateFileDirect],
  );
  const handleOpenRenameModal = React.useCallback((target: VaultFileRecord) => {
    setRenameModal({ file: target, targetPath: target.path });
  }, []);
  const handleThemeChange = React.useCallback((nextTheme: "light" | "dark" | "system") => {
    void updateConfigOverrides({ theme: nextTheme })
      .then((cfg) => setVaultState((prev) => ({ ...prev, config: cfg })))
      .catch(() => {});
  }, []);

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
    [flushPendingSave, openFileInWorkspace, pendingWriteRef, syncLocalSnapshot],
  );

  const handleOpenGraphMap = React.useCallback(() => {
    if (hasActiveRouteNote || routeMode !== "overview") router.replace("/map");
    else router.push("/map");
  }, [hasActiveRouteNote, routeMode, router]);

  const handleDownloadActiveFile = React.useCallback(() => {
    if (!displayedEditorFile) return;
    const latestContent =
      pendingWriteRef.current?.path === displayedEditorFile.path
        ? pendingWriteRef.current.content
        : displayedEditorFile.content;
    downloadMarkdownFile({ ...displayedEditorFile, content: latestContent });
  }, [displayedEditorFile, pendingWriteRef]);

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

  const handleCreateFileCb = React.useCallback(
    (kind: "note" | "canvas" | "database", folder?: string) =>
      void handleCreateFileDirect(kind, folder),
    [handleCreateFileDirect],
  );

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
  const handleImportFilesCb = React.useCallback(
    (files: FileList | null) => void handleImportFiles(files),
    [handleImportFiles],
  );
  const handleSyncDiskCb = React.useCallback(
    () => void handleSyncDiskPermission(),
    [handleSyncDiskPermission],
  );
  const handleSwitchVaultCb = React.useCallback(
    (id: string) => {
      closeMobileSidebar();
      void handleSwitchSavedVault(id);
    },
    [closeMobileSidebar, handleSwitchSavedVault],
  );
  const handleAddNewVaultCb = React.useCallback(
    () => void handleCreateOrOpenVaultInWorkspace(),
    [handleCreateOrOpenVaultInWorkspace],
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
        onImportFiles={handleImportFilesCb}
        onCloseSettings={handleCloseSettings}
        onCloseMobileSidebar={closeMobileSidebar}
        onToggleSettings={handleToggleSettings}
        onOpenNewFolder={handleOpenNewFolder}
        onToggleFolder={handleToggleFolder}
        onSelectNote={handleSelectNote}
        onNewNoteInFolder={handleNewNoteInFolder}
        onDeleteFolder={requestDeleteFolder}
        onTogglePin={(file) => void handleToggleFavorite(file)}
        onRenameMove={handleOpenRenameModal}
        onExportFile={downloadMarkdownFile}
        onDeleteNote={requestDeleteNote}
        onSyncDiskPermission={handleSyncDiskCb}
        onVaultSwitcherOpenChange={handleVaultSwitcherOpenChange}
        onSwitchVault={handleSwitchVaultCb}
        onAddNewVault={handleAddNewVaultCb}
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

        {settingsOpen ? (
          <VaultSettingsView
            key={settingsInitialSection}
            initialSection={settingsInitialSection}
            config={vaultState.config}
            globalConfig={globalConfig}
            vaultState={vaultState}
            onBack={handleCloseSettings}
            onConfigUpdated={handleConfigUpdated}
            onGlobalConfigUpdated={setGlobalConfig}
            onSyncDisk={handleSyncDiskCb}
            onOpenOnboarding={() => {
              setSettingsOpen(false);
              setRevisitOnboarding(true);
            }}
            p2pConnectedCount={p2pConnectedCount}
            lanSyncRoot={activeVaultRootForP2p}
            onOpenDeviceSync={handleOpenDeviceSyncSettings}
            updateStatus={updateStatus}
            onCheckForUpdates={() => void checkForUpdates()}
            onRestartAndUpdate={() => void restartAndUpdate()}
          />
        ) : historyOpen && displayedEditorFile ? (
          <NodeHistoryDiffView
            state={nodeHistoryState}
            filePath={displayedEditorFile.path}
            fileTitle={displayedEditorFile.title}
            onClose={handleHistoryClose}
          />
        ) : displayedEditorFile ? (
          isCanvasActive ? (
            <VaultCanvasEditor
              key={`canvas:${displayedEditorFile.path}:${historyRestoreNonce}`}
              file={displayedEditorFile}
              allFiles={vaultState.files}
              folders={vaultState.folders}
              saveState={saveState}
              onRetrySave={handleRetrySave}
              onChangeMarkdown={handleMarkdownChange}
              onTogglePin={() => void handleToggleFavorite(displayedEditorFile)}
              onOpenWikiLink={(target) => void handleOpenWikiLink(target)}
              onOpenGraphMap={handleOpenGraphMap}
              onDownloadMarkdown={handleDownloadActiveFile}
              onOpenHistory={() => void handleOpenHistory()}
              onCloseFile={() => void handleCloseActiveFile()}
              onTitleChange={handleActiveTitleChange}
              onDuplicatePage={(target) => void handleDuplicatePage(target)}
              onRenameMovePage={handleOpenRenameModal}
              onMoveToFolder={handleMoveNoteToFolder}
              onDeletePage={requestDeleteNote}
              onToggleTheme={handleThemeChange}
            />
          ) : isDatabaseActive ? (
            <VaultDatabaseView
              key={`db:${displayedEditorFile.path}:${historyRestoreNonce}`}
              file={displayedEditorFile}
              allFiles={vaultState.files}
              settings={effectiveSettings}
              saveState={saveState}
              onRetrySave={handleRetrySave}
              onChangeMarkdown={handleMarkdownChange}
              onTogglePin={() => void handleToggleFavorite(displayedEditorFile)}
              onOpenWikiLink={(target) => void handleOpenWikiLink(target)}
              onDownloadMarkdown={handleDownloadActiveFile}
              onOpenHistory={() => void handleOpenHistory()}
              onCloseFile={() => void handleCloseActiveFile()}
              onCreateStandaloneNote={async (title, body, folder) => {
                try {
                  const created = await createVaultNote(folder, title, body, { kind: "note" });
                  await syncLocalSnapshot();
                  return created;
                } catch {
                  return null;
                }
              }}
              onUpdateExternalFile={async (relPath, nextMarkdown) => {
                await saveVaultFile(relPath, nextMarkdown, { requestPermission: true });
                await syncLocalSnapshot();
              }}
            />
          ) : (
            <BlockEditor
              key={`note:${displayedEditorFile.path}:${historyRestoreNonce}`}
              file={displayedEditorFile}
              allFiles={vaultState.files}
              folders={vaultState.folders}
              settings={effectiveSettings}
              saveState={saveState}
              onRetrySave={handleRetrySave}
              onChangeMarkdown={handleMarkdownChange}
              onTitleChange={handleActiveTitleChange}
              onIconChange={handleActiveIconChange}
              onTogglePin={() => void handleToggleFavorite(displayedEditorFile)}
              onOpenWikiLink={(target) => void handleOpenWikiLink(target)}
              onOpenOrCreateCanvas={(src) => void handleOpenOrCreateCanvas(src)}
              vaultName={vaultState.vaultName}
              onDownloadMarkdown={handleDownloadActiveFile}
              onOpenHistory={() => void handleOpenHistory()}
              onCloseFile={() => void handleCloseActiveFile()}
              onImportMarkdown={() => importInputRef.current?.click()}
              onDuplicatePage={(target) => void handleDuplicatePage(target)}
              onRenameMovePage={handleOpenRenameModal}
              onMoveToFolder={handleMoveNoteToFolder}
              autoOpenMoveTo={showMoveTo}
              onDeletePage={requestDeleteNote}
              onCreateStandaloneNote={async (title, body, folder) => {
                try {
                  const created = await createVaultNote(folder, title, body, { kind: "note" });
                  await syncLocalSnapshot();
                  return created;
                } catch {
                  return null;
                }
              }}
              onUpdateExternalFile={async (relPath, nextMarkdown) => {
                await saveVaultFile(relPath, nextMarkdown, { requestPermission: true });
                await syncLocalSnapshot();
              }}
            />
          )
        ) : routeMode === "map" ? (
          <VaultGraphMap
            vaultName={vaultState.vaultName}
            files={vaultState.files}
            activeNotePath={activeNotePath}
            onOpenFile={(path) => void navigateToNote(path)}
            onNewPage={() => void handleCreateFileDirect("note")}
            onNewCanvas={() => void handleCreateFileDirect("canvas")}
          />
        ) : routeMode === "canvas" ? (
          <EmptyCanvasState
            vaultName={vaultState.vaultName}
            onCreateCanvas={() => void handleCreateFileDirect("canvas")}
            onOpenGraphMap={handleOpenGraphMap}
          />
        ) : (
          <VaultLibraryView
            mode={routeMode === "overview" ? "home" : "library"}
            files={vaultState.files}
            folders={vaultState.folders}
            recentEntries={vaultState.config.recentFiles}
            onOpenNote={(path) => void navigateToNote(path)}
            onNewPage={(folder = "") => void handleCreateFileDirect("note", folder)}
            onToggleFavorite={(target) => void handleToggleFavorite(target)}
            onRenameMove={(target) => setRenameModal({ file: target, targetPath: target.path })}
            onExportFile={downloadMarkdownFile}
            onDeleteNote={(target) => setDeleteTarget(target)}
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
          onOpenNote={(path) => void navigateToNote(path)}
          onNavigateRoute={(href) => router.push(href)}
          onCreateFile={(kind) => void handleCreateFileDirect(kind)}
          onNewFolder={handleOpenNewFolder}
          onOpenSync={() => setP2pDialogOpen(true)}
          onOpenSettings={() => {
            setSettingsInitialSection("vault");
            setSettingsOpen(true);
          }}
          onRefreshVault={handleRefreshVaultCb}
          onToggleTheme={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
          onToggleFavorite={(target) => void handleToggleFavorite(target)}
          onDuplicatePage={(target) => void handleDuplicatePage(target)}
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
        onNewFolderSubmit={(e) => void handleCreateFolderSubmit(e)}
        onRenameChange={setRenameModal}
        onRenameSubmit={(e) => void handleRenameSubmit(e)}
        onCancelDeleteNote={() => setDeleteTarget(null)}
        onConfirmDeleteNote={() => {
          if (deleteTarget) void executeDeleteNote(deleteTarget);
        }}
        onCancelDeleteFolder={() => setDeleteFolderTarget(null)}
        onConfirmDeleteFolder={() => {
          if (deleteFolderTarget) void executeDeleteFolder(deleteFolderTarget);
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
