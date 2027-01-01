"use client";

import * as React from "react";
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";

import { buildVaultPagePath, getVaultPageId } from "@/lib/modus-routes";
import {
  getCachedVaultSnapshot,
  recordRecentNoteOpen,
  type VaultConnectionState,
  type VaultFileRecord,
} from "@/lib/modus-vault";
import { isStaticAppTarget } from "@/lib/platform";

interface UseVaultNavigationOptions {
  router: AppRouterInstance;
  routeMode: "overview" | "recent" | "canvas" | "map";
  routeWorkspaceSlug?: string;
  routePageSlug?: string;
  noteQuery: string | null;
  hasActiveRouteNote: boolean;
  activeFile: VaultFileRecord | null;
  vaultState: VaultConnectionState;
  filesRef: React.MutableRefObject<VaultFileRecord[]>;
  displayedEditorPathRef: React.MutableRefObject<string | null>;
  pendingWriteRef: React.MutableRefObject<{ path: string; content: string } | null>;
  setVaultState: React.Dispatch<React.SetStateAction<VaultConnectionState>>;
  setSettingsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setLiveTitleOverride: React.Dispatch<
    React.SetStateAction<{ path: string; title: string } | null>
  >;
  closeMobileSidebar: () => void;
  flushPendingSave: () => Promise<boolean>;
  commitVersionSnapshot: (
    targetPath: string | null | undefined,
    contentOverride?: string,
  ) => Promise<void>;
}

/** Handles canonical URL generation, file navigation, back/close flushing, and live title slugs. */
export function useVaultNavigation({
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
}: UseVaultNavigationOptions) {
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
    [filesRef, routeWorkspaceSlug, vaultState.config?.vaultId, vaultState.vaultName],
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
      filesRef,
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
    [displayedEditorPathRef, resolvePageUrl, setLiveTitleOverride],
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
    displayedEditorPathRef,
    filesRef,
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
      displayedEditorPathRef,
      filesRef,
      flushPendingSave,
      openFileInWorkspace,
      pendingWriteRef,
      setSettingsOpen,
      setVaultState,
    ],
  );

  const handleOpenGraphMap = React.useCallback(() => {
    if (hasActiveRouteNote || routeMode !== "overview") router.replace("/map");
    else router.push("/map");
  }, [hasActiveRouteNote, routeMode, router]);

  return {
    openFileInWorkspace,
    handleActiveTitleChange,
    handleCloseActiveFile,
    navigateToNote,
    handleOpenGraphMap,
  };
}
