"use client";

import * as React from "react";
import { useTheme } from "next-themes";
import { convertToExcalidrawElements, Excalidraw } from "@excalidraw/excalidraw";
import type {
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
  ToolType,
} from "@excalidraw/excalidraw/types";

import "@excalidraw/excalidraw/index.css";

import { makeModusLinkUrl, parseModusLinkTarget, type VaultCanvasScene } from "@/lib/modus-canvas";
import type { CanvasSelectionStyleSnapshot } from "@/components/canvas/canvas-property-bar";
import type { VaultFileRecord } from "@/lib/modus-vault";

export interface ExcalidrawActiveToolState {
  type: ToolType;
  locked: boolean;
}

export interface ExcalidrawSurfaceProps {
  initialScene: VaultCanvasScene;
  onSceneChange: (scene: VaultCanvasScene) => void;
  onOpenLinkedTarget: (target: string) => void;
  insertLinksRef?: React.MutableRefObject<((targets: VaultFileRecord[]) => void) | null>;
  /** Optional ref exposing the Excalidraw imperative API to a host toolbar. */
  apiRef?: React.MutableRefObject<ExcalidrawImperativeAPI | null>;
  /** Called whenever Excalidraw's active tool or tool-lock state changes. */
  onActiveToolChange?: (tool: ExcalidrawActiveToolState) => void;
  /** Called whenever canvas selection transitions between empty and non-empty. */
  onSelectionChange?: (hasSelection: boolean) => void;
  /** Called with the live contextual style snapshot of the selected shape(s) or active drawing tool. */
  onStyleSnapshotChange?: (snapshot: CanvasSelectionStyleSnapshot) => void;
  /** Hides Excalidraw's built-in floating toolbar so tools live cleanly in the host top bar. */
  hideToolbar?: boolean;
  /** Controls visibility of Excalidraw's contextual properties panel (hidden by default so the canvas stays unobstructed). */
  stylePanelOpen?: boolean;
  /** Removes the full-page minimum height when embedded inside a resizable note block. */
  compact?: boolean;
}

function computeSceneFingerprint(
  elements: readonly { version?: number; versionNonce?: number }[],
  files: Record<string, unknown> | null | undefined,
  viewBackgroundColor: unknown,
  gridSize: unknown,
): string {
  let versionSum = 0;
  let nonceXor = 0;
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    versionSum += el.version ?? 0;
    nonceXor ^= el.versionNonce ?? 0;
  }
  const fileCount = files ? Object.keys(files).length : 0;
  const bgColor = typeof viewBackgroundColor === "string" ? viewBackgroundColor : "";
  const grid = typeof gridSize === "number" ? String(gridSize) : "";
  return `${elements.length}:${versionSum}:${nonceXor}:${fileCount}:${bgColor}:${grid}`;
}

/**
 * Client-only Excalidraw infinite canvas surface synchronized with Threadboard light/dark theme tokens
 * and bidirectional vault link interception.
 */
export const ExcalidrawSurface = React.memo(function ExcalidrawSurface({
  initialScene,
  onSceneChange,
  onOpenLinkedTarget,
  insertLinksRef,
  apiRef,
  onActiveToolChange,
  onSelectionChange,
  onStyleSnapshotChange,
  hideToolbar = false,
  stylePanelOpen = false,
  compact = false,
}: ExcalidrawSurfaceProps) {
  const { resolvedTheme } = useTheme();
  const [excalidrawAPI, setExcalidrawAPI] = React.useState<ExcalidrawImperativeAPI | null>(null);
  const sectionRef = React.useRef<HTMLElement | null>(null);
  const lastActiveToolKeyRef = React.useRef<string>("");
  const lastHasSelectionRef = React.useRef<boolean>(false);
  const lastStyleSnapshotKeyRef = React.useRef<string>("");
  const lastFingerprintRef = React.useRef<string>(
    computeSceneFingerprint(
      initialScene.elements as Array<{ version?: number; versionNonce?: number }>,
      initialScene.files,
      initialScene.appState?.viewBackgroundColor,
      initialScene.appState?.gridSize,
    ),
  );
  const onSceneChangeRef = React.useRef(onSceneChange);
  const onOpenLinkedTargetRef = React.useRef(onOpenLinkedTarget);
  const onActiveToolChangeRef = React.useRef(onActiveToolChange);
  const onSelectionChangeRef = React.useRef(onSelectionChange);
  const onStyleSnapshotChangeRef = React.useRef(onStyleSnapshotChange);
  React.useEffect(() => {
    onSceneChangeRef.current = onSceneChange;
    onOpenLinkedTargetRef.current = onOpenLinkedTarget;
    onActiveToolChangeRef.current = onActiveToolChange;
    onSelectionChangeRef.current = onSelectionChange;
    onStyleSnapshotChangeRef.current = onStyleSnapshotChange;
  }, [
    onSceneChange,
    onOpenLinkedTarget,
    onActiveToolChange,
    onSelectionChange,
    onStyleSnapshotChange,
  ]);

  const handleSetExcalidrawAPI = React.useCallback(
    (api: ExcalidrawImperativeAPI) => {
      setExcalidrawAPI(api);
      if (apiRef) {
        apiRef.current = api;
      }
    },
    [apiRef],
  );

  React.useEffect(() => {
    if (!apiRef) return;
    apiRef.current = excalidrawAPI;
    return () => {
      apiRef.current = null;
    };
  }, [apiRef, excalidrawAPI]);

  const emitTimerRef = React.useRef<number | null>(null);
  const pendingSceneRef = React.useRef<VaultCanvasScene | null>(null);

  React.useEffect(() => {
    return () => {
      if (emitTimerRef.current !== null) {
        window.clearTimeout(emitTimerRef.current);
        emitTimerRef.current = null;
      }
      if (pendingSceneRef.current) {
        onSceneChangeRef.current(pendingSceneRef.current);
        pendingSceneRef.current = null;
      }
    };
  }, []);

  const initialData = React.useMemo(
    () => ({
      elements: initialScene.elements as unknown as ExcalidrawInitialDataState["elements"],
      appState: {
        ...initialScene.appState,
        theme: (resolvedTheme === "dark" ? "dark" : "light") as "dark" | "light",
      },
      files: (initialScene.files ?? {}) as unknown as ExcalidrawInitialDataState["files"],
    }),
    // Only capture initialData once per mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Expose helper allowing toolbar multi-link picker to drop interactive linked cards onto the canvas
  React.useEffect(() => {
    if (!insertLinksRef || !excalidrawAPI) return;
    insertLinksRef.current = (targets: VaultFileRecord[]) => {
      if (targets.length === 0) return;
      const appState = excalidrawAPI.getAppState();
      const currentElements = excalidrawAPI.getSceneElements();
      const baseX = -appState.scrollX + 120;
      const baseY = -appState.scrollY + 120;

      const skeletons = targets.map((target, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        return {
          type: "rectangle" as const,
          x: baseX + col * 244,
          y: baseY + row * 96,
          width: 220,
          height: 68,
          strokeColor: "#7c3aed",
          backgroundColor: resolvedTheme === "dark" ? "#2e1065" : "#f3e8ff",
          fillStyle: "solid" as const,
          roundness: { type: 3 as const },
          link: makeModusLinkUrl(target.path),
          label: {
            text: `[[${target.title}]]`,
            fontSize: 16,
          },
        };
      });

      const created = convertToExcalidrawElements(skeletons);
      const nextElements = [...currentElements, ...created];
      excalidrawAPI.updateScene({ elements: nextElements });
      const prefersReducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      excalidrawAPI.scrollToContent(created, {
        fitToContent: false,
        animate: !prefersReducedMotion,
      });
    };
    return () => {
      insertLinksRef.current = null;
    };
  }, [excalidrawAPI, insertLinksRef, resolvedTheme]);

  // Keep Excalidraw's cached bounding offsets accurate after nested container scrolls or resizes
  React.useEffect(() => {
    const el = sectionRef.current;
    if (!el || !excalidrawAPI) return undefined;

    let rafId = 0;
    const scheduleRefresh = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        excalidrawAPI.refresh();
      });
    };

    const resizeObserver = new ResizeObserver(scheduleRefresh);
    resizeObserver.observe(el);

    const scrollParent = el.closest(".overflow-y-auto, [data-scroll-container]");
    if (scrollParent) {
      scrollParent.addEventListener("scroll", scheduleRefresh, { passive: true });
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      if (scrollParent) {
        scrollParent.removeEventListener("scroll", scheduleRefresh);
      }
    };
  }, [excalidrawAPI]);

  return (
    <section
      ref={sectionRef}
      aria-label="Infinite drawing canvas"
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
      className={[
        "modus-excalidraw w-full",
        hideToolbar ? "modus-excalidraw-topbar-tools" : "",
        stylePanelOpen ? "modus-excalidraw-style-open" : "",
        compact ? "h-full min-h-0" : "h-full min-h-[28rem]",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <Excalidraw
        excalidrawAPI={handleSetExcalidrawAPI}
        theme={resolvedTheme === "dark" ? "dark" : "light"}
        initialData={initialData}
        detectScroll
        handleKeyboardGlobally={false}
        autoFocus={false}
        UIOptions={{
          canvasActions: {
            toggleTheme: false,
            saveToActiveFile: false,
          },
        }}
        onChange={(elements, appState, files) => {
          if (onActiveToolChangeRef.current && appState.activeTool) {
            const rawType = appState.activeTool.type;
            const locked = Boolean(appState.activeTool.locked);
            const nextToolKey = `${rawType}:${locked ? 1 : 0}`;
            if (nextToolKey !== lastActiveToolKeyRef.current) {
              lastActiveToolKeyRef.current = nextToolKey;
              onActiveToolChangeRef.current({
                type: rawType === "custom" ? "selection" : rawType,
                locked,
              });
            }
          }

          if (onSelectionChangeRef.current || onStyleSnapshotChangeRef.current) {
            const selectedMap = appState.selectedElementIds as Record<string, boolean> | undefined;
            const selectedIds = selectedMap
              ? Object.keys(selectedMap).filter((id) => selectedMap[id])
              : [];
            const hasSelection = selectedIds.length > 0;
            if (onSelectionChangeRef.current && hasSelection !== lastHasSelectionRef.current) {
              lastHasSelectionRef.current = hasSelection;
              onSelectionChangeRef.current(hasSelection);
            }

            if (onStyleSnapshotChangeRef.current) {
              const selectedSet = new Set(selectedIds);
              const firstSelected = hasSelection
                ? (elements as unknown as Array<Record<string, unknown>>).find(
                    (el) =>
                      typeof el.id === "string" && selectedSet.has(el.id) && el.isDeleted !== true,
                  )
                : undefined;
              const rawSourceType =
                typeof firstSelected?.type === "string"
                  ? firstSelected.type
                  : appState.activeTool.type;
              const kind: CanvasSelectionStyleSnapshot["kind"] =
                rawSourceType === "arrow"
                  ? "arrow"
                  : rawSourceType === "line"
                    ? "line"
                    : rawSourceType === "freedraw"
                      ? "freedraw"
                      : rawSourceType === "text"
                        ? "text"
                        : rawSourceType === "frame"
                          ? "frame"
                          : "shape";

              const snapshot: CanvasSelectionStyleSnapshot = {
                hasSelection,
                kind,
                selectedCount: selectedIds.length,
                strokeColor:
                  typeof firstSelected?.strokeColor === "string"
                    ? firstSelected.strokeColor
                    : String(appState.currentItemStrokeColor ?? "#1e1e1e"),
                backgroundColor:
                  typeof firstSelected?.backgroundColor === "string"
                    ? firstSelected.backgroundColor
                    : String(appState.currentItemBackgroundColor ?? "transparent"),
                fillStyle: (firstSelected?.fillStyle ??
                  appState.currentItemFillStyle ??
                  "hachure") as CanvasSelectionStyleSnapshot["fillStyle"],
                strokeWidth:
                  typeof firstSelected?.strokeWidth === "number"
                    ? firstSelected.strokeWidth
                    : Number(appState.currentItemStrokeWidth ?? 2),
                strokeStyle: (firstSelected?.strokeStyle ??
                  appState.currentItemStrokeStyle ??
                  "solid") as CanvasSelectionStyleSnapshot["strokeStyle"],
                roughness:
                  typeof firstSelected?.roughness === "number"
                    ? firstSelected.roughness
                    : Number(appState.currentItemRoughness ?? 1),
                roundness: firstSelected
                  ? firstSelected.roundness
                    ? "round"
                    : "sharp"
                  : appState.currentItemRoundness === "sharp"
                    ? "sharp"
                    : "round",
                opacity:
                  typeof firstSelected?.opacity === "number"
                    ? firstSelected.opacity
                    : Number(appState.currentItemOpacity ?? 100),
                fontFamily:
                  typeof firstSelected?.fontFamily === "number"
                    ? firstSelected.fontFamily
                    : Number(appState.currentItemFontFamily ?? 1),
                fontSize:
                  typeof firstSelected?.fontSize === "number"
                    ? firstSelected.fontSize
                    : Number(appState.currentItemFontSize ?? 20),
                textAlign: (firstSelected?.textAlign ??
                  appState.currentItemTextAlign ??
                  "left") as CanvasSelectionStyleSnapshot["textAlign"],
                endArrowhead:
                  firstSelected?.type === "arrow"
                    ? ((firstSelected.endArrowhead as string | null) ?? null)
                    : ((appState.currentItemEndArrowhead as string | null) ?? "arrow"),
              };

              const key = JSON.stringify(snapshot);
              if (key !== lastStyleSnapshotKeyRef.current) {
                lastStyleSnapshotKeyRef.current = key;
                onStyleSnapshotChangeRef.current(snapshot);
              }
            }
          }

          const nextFingerprint = computeSceneFingerprint(
            elements,
            files as unknown as Record<string, unknown>,
            appState.viewBackgroundColor,
            appState.gridSize,
          );
          if (nextFingerprint === lastFingerprintRef.current) return;
          lastFingerprintRef.current = nextFingerprint;

          pendingSceneRef.current = {
            elements: elements as unknown as Array<Record<string, unknown>>,
            appState: {
              viewBackgroundColor: appState.viewBackgroundColor,
              gridSize: appState.gridSize,
            },
            files: (files ?? {}) as unknown as Record<string, unknown>,
          };
          if (emitTimerRef.current !== null) {
            window.clearTimeout(emitTimerRef.current);
          }
          emitTimerRef.current = window.setTimeout(() => {
            emitTimerRef.current = null;
            const pending = pendingSceneRef.current;
            if (pending) {
              pendingSceneRef.current = null;
              onSceneChangeRef.current(pending);
            }
          }, 150);
        }}
        onLinkOpen={(element, event) => {
          const rawLink = typeof element.link === "string" ? element.link : "";
          const vaultTarget = parseModusLinkTarget(rawLink);
          if (vaultTarget) {
            event.preventDefault();
            onOpenLinkedTargetRef.current(vaultTarget);
          }
        }}
      />
    </section>
  );
});
