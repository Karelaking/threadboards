"use client";

import * as React from "react";

import {
  buildEmojiFaviconDataUrl,
  SECTION_FAVICON_DATA_URLS,
} from "@/components/workspace/utils/workspace-utils";
import { isCanvasFilePath } from "@/lib/modus-canvas";
import { isDatabaseFilePath } from "@/lib/modus-db";
import { isModusAssetUrl } from "@/lib/modus-media";
import { getPageIconDisplay } from "@/lib/modus-page-style";
import { getVisiblePageTitle } from "@/lib/modus-routes";
import { resolveVaultAssetUrl, type VaultFileRecord } from "@/lib/modus-vault";

interface UseWorkspaceFaviconOptions {
  displayedEditorFile: VaultFileRecord | null;
  displayedEditorPathRef: React.MutableRefObject<string | null>;
  routeMode: "overview" | "recent" | "canvas" | "map";
  hasActiveRouteNote: boolean;
}

interface OriginalFaviconEntry {
  el: HTMLLinkElement;
  href: string;
  type: string | null;
  sizes: string | null;
}

/**
 * Synchronizes the browser/WebView document title and favicon:
 * custom page emoji/image -> section icon -> default Threadboard logo.
 */
export function useWorkspaceFavicon({
  displayedEditorFile,
  displayedEditorPathRef,
  routeMode,
  hasActiveRouteNote,
}: UseWorkspaceFaviconOptions): {
  setLiveTitleOverride: React.Dispatch<
    React.SetStateAction<{ path: string; title: string } | null>
  >;
  handleActiveIconChange: (nextIcon: string | null, sourcePath?: string) => void;
} {
  const [liveIconOverride, setLiveIconOverride] = React.useState<{
    path: string;
    icon: string | null;
  } | null>(null);
  const [liveTitleOverride, setLiveTitleOverride] = React.useState<{
    path: string;
    title: string;
  } | null>(null);
  const originalFaviconsRef = React.useRef<OriginalFaviconEntry[] | null>(null);

  const activePageFaviconIcon = React.useMemo(() => {
    if (!displayedEditorFile) return null;
    if (liveIconOverride && liveIconOverride.path === displayedEditorFile.path) {
      return liveIconOverride.icon;
    }
    return displayedEditorFile.icon ?? null;
  }, [displayedEditorFile, liveIconOverride]);

  const activeDocumentTitle = React.useMemo(() => {
    if (displayedEditorFile) {
      const rawTitle =
        liveTitleOverride && liveTitleOverride.path === displayedEditorFile.path
          ? liveTitleOverride.title
          : displayedEditorFile.title;
      return `${getVisiblePageTitle(rawTitle)} | Threadboard`;
    }
    if (routeMode === "recent") {
      return "Library — Recent & Favorite Markdown Pages | Threadboard";
    }
    if (routeMode === "canvas") {
      return "Canvas — Infinite Excalidraw Workspace | Threadboard";
    }
    if (routeMode === "map") {
      return "Map — Interactive Vault Knowledge Graph | Threadboard";
    }
    if (hasActiveRouteNote) return null;
    return "Home — Local Markdown Vault & Block Workspace | Threadboard";
  }, [displayedEditorFile, hasActiveRouteNote, liveTitleOverride, routeMode]);

  React.useEffect(() => {
    if (typeof document === "undefined" || !activeDocumentTitle) return;
    if (document.title !== activeDocumentTitle) {
      document.title = activeDocumentTitle;
    }
  }, [activeDocumentTitle]);

  const handleActiveIconChange = React.useCallback(
    (nextIcon: string | null, sourcePath?: string) => {
      const targetPath = sourcePath ?? displayedEditorPathRef.current;
      if (!targetPath) return;
      setLiveIconOverride({ path: targetPath, icon: nextIcon });
    },
    [displayedEditorPathRef],
  );

  const activeSectionFavicon = React.useMemo<string>(() => {
    if (displayedEditorFile) {
      if (isCanvasFilePath(displayedEditorFile.path)) return SECTION_FAVICON_DATA_URLS.canvas;
      if (isDatabaseFilePath(displayedEditorFile.path)) return SECTION_FAVICON_DATA_URLS.database;
      return SECTION_FAVICON_DATA_URLS.file;
    }
    if (routeMode === "recent") return SECTION_FAVICON_DATA_URLS.library;
    if (routeMode === "canvas") return SECTION_FAVICON_DATA_URLS.canvas;
    if (routeMode === "map") return SECTION_FAVICON_DATA_URLS.map;
    if (hasActiveRouteNote) return SECTION_FAVICON_DATA_URLS.file;
    return SECTION_FAVICON_DATA_URLS.home;
  }, [displayedEditorFile, hasActiveRouteNote, routeMode]);

  React.useEffect(() => {
    if (typeof document === "undefined") return;

    const getIconLinks = (): HTMLLinkElement[] => {
      const existing = Array.from(
        document.head.querySelectorAll<HTMLLinkElement>(
          'link[rel="icon"], link[rel="shortcut icon"]',
        ),
      );
      if (existing.length > 0) return existing;
      const created = document.createElement("link");
      created.rel = "icon";
      created.href = "/logo-128.webp";
      document.head.appendChild(created);
      return [created];
    };

    if (!originalFaviconsRef.current) {
      originalFaviconsRef.current = getIconLinks().map((el) => ({
        el,
        href: el.getAttribute("href") ?? "/logo-128.webp",
        type: el.getAttribute("type"),
        sizes: el.getAttribute("sizes"),
      }));
    }

    const restoreDefaultLogo = () => {
      const originals = originalFaviconsRef.current ?? [];
      for (const entry of originals) {
        entry.el.setAttribute("href", entry.href);
        if (entry.type !== null) entry.el.setAttribute("type", entry.type);
        else entry.el.removeAttribute("type");
        if (entry.sizes !== null) entry.el.setAttribute("sizes", entry.sizes);
        else entry.el.removeAttribute("sizes");
      }
    };

    const setCustomFavicon = (href: string, type?: string) => {
      const links = originalFaviconsRef.current?.map((entry) => entry.el) ?? getIconLinks();
      for (const link of links) {
        link.setAttribute("href", href);
        if (type) link.setAttribute("type", type);
        else link.removeAttribute("type");
        link.removeAttribute("sizes");
      }
    };

    const display = getPageIconDisplay(activePageFaviconIcon);
    if (!display) {
      if (activeSectionFavicon) {
        setCustomFavicon(activeSectionFavicon, "image/svg+xml");
      } else {
        restoreDefaultLogo();
      }
      return;
    }

    if (display.kind === "glyph") {
      setCustomFavicon(buildEmojiFaviconDataUrl(display.value), "image/svg+xml");
      return;
    }

    let cancelled = false;
    void Promise.resolve(
      isModusAssetUrl(display.source) ? resolveVaultAssetUrl(display.source) : display.source,
    ).then((url) => {
      if (!cancelled) {
        setCustomFavicon(url);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activePageFaviconIcon, activeSectionFavicon]);

  React.useEffect(() => {
    return () => {
      const originals = originalFaviconsRef.current;
      if (!originals) return;
      for (const entry of originals) {
        entry.el.setAttribute("href", entry.href);
        if (entry.type !== null) entry.el.setAttribute("type", entry.type);
        else entry.el.removeAttribute("type");
        if (entry.sizes !== null) entry.el.setAttribute("sizes", entry.sizes);
        else entry.el.removeAttribute("sizes");
      }
    };
  }, []);

  return { setLiveTitleOverride, handleActiveIconChange };
}
