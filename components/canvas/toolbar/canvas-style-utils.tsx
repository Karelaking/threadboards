"use client";

import * as React from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

export const STROKE_SWATCHES = [
  "#1e1e1e",
  "#495057",
  "#e03131",
  "#f08c00",
  "#2f9e44",
  "#1971c2",
  "#6741d9",
  "#c2255c",
] as const;

export const FILL_SWATCHES = [
  "transparent",
  "#f8f9fa",
  "#e9ecef",
  "#ffc9c9",
  "#ffec99",
  "#b2f2bb",
  "#a5d8ff",
  "#d0bfff",
] as const;

export function bumpElementVersion(el: Record<string, unknown>): Record<string, unknown> {
  const prevVersion = typeof el.version === "number" ? el.version : 0;
  return {
    ...el,
    version: prevVersion + 1,
    versionNonce: Math.floor(Math.random() * 2_000_000_000),
    updated: Date.now(),
  };
}

/**
 * Applies a style patch both to Excalidraw's active defaults (for the next drawn item)
 * and to every currently selected element on the canvas.
 */
export function applyCanvasStylePatch(
  api: ExcalidrawImperativeAPI | null,
  appStatePatch: Record<string, unknown>,
  elementPatcher: (el: Record<string, unknown>) => Record<string, unknown> | null,
) {
  if (!api) return;
  const appState = api.getAppState();
  const selectedIds = appState.selectedElementIds as Record<string, boolean> | undefined;
  const hasSelected = selectedIds ? Object.values(selectedIds).some(Boolean) : false;

  if (!hasSelected) {
    api.updateScene({
      appState: appStatePatch as Parameters<ExcalidrawImperativeAPI["updateScene"]>[0]["appState"],
    });
    return;
  }

  const elements = api.getSceneElementsIncludingDeleted() as unknown as Array<
    Record<string, unknown>
  >;
  let changed = false;
  const nextElements = elements.map((el) => {
    const id = typeof el.id === "string" ? el.id : "";
    if (!id || !selectedIds?.[id] || el.isDeleted === true) return el;
    const patched = elementPatcher(el);
    if (!patched) return el;
    changed = true;
    return bumpElementVersion({ ...el, ...patched });
  });

  api.updateScene({
    elements: (changed ? nextElements : undefined) as unknown as Parameters<
      ExcalidrawImperativeAPI["updateScene"]
    >[0]["elements"],
    appState: appStatePatch as Parameters<ExcalidrawImperativeAPI["updateScene"]>[0]["appState"],
  });
}

export function StrokeWidthGlyph({ width }: { width: number }) {
  const strokeW = width >= 4 ? 3.5 : width >= 2 ? 2.25 : 1.25;
  return (
    <svg viewBox="0 0 20 20" fill="none" className="size-4" aria-hidden="true">
      <line
        x1="3"
        y1="10"
        x2="17"
        y2="10"
        stroke="currentColor"
        strokeWidth={strokeW}
        strokeLinecap="round"
      />
    </svg>
  );
}

export function StrokeStyleGlyph({ style }: { style: "solid" | "dashed" | "dotted" }) {
  const dash = style === "dashed" ? "4 3" : style === "dotted" ? "1.2 3.2" : undefined;
  return (
    <svg viewBox="0 0 20 20" fill="none" className="size-4" aria-hidden="true">
      <line
        x1="2.5"
        y1="10"
        x2="17.5"
        y2="10"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeDasharray={dash}
      />
    </svg>
  );
}

export function SlidersMicroGlyph() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      className="size-3.5"
      aria-hidden="true"
    >
      <path d="M3 6h8M15 6h2M3 14h2M9 14h8" />
      <circle cx="13" cy="6" r="1.8" />
      <circle cx="7" cy="14" r="1.8" />
    </svg>
  );
}

export const FONT_OPTIONS = [
  { value: 1, label: "Hand", sample: "Aa", className: "font-serif italic" },
  { value: 2, label: "Sans", sample: "Aa", className: "font-sans" },
  { value: 3, label: "Mono", sample: "Aa", className: "font-mono" },
] as const;

export const FONT_SIZES = [
  { value: 16, label: "S" },
  { value: 20, label: "M" },
  { value: 28, label: "L" },
  { value: 36, label: "XL" },
] as const;

/**
 * Slim floating horizontal property pill (~36px tall, ~85% smaller than Excalidraw's
 * vertical left sidebar) that surfaces the exact controls for the active shape or
 * drawing tool immediately with zero extra clicks.
 */
