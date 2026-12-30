"use client";

import * as React from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { PikaIcon } from "@pikaicons/react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  DeleteDustbin01Icon,
  PaintBrushIcon,
} from "@pikaicons/core-free";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "cn";

export interface CanvasSelectionStyleSnapshot {
  hasSelection: boolean;
  /** Primary context inferred from the selected element(s) or active drawing tool. */
  kind: "shape" | "arrow" | "line" | "freedraw" | "text" | "frame";
  selectedCount: number;
  strokeColor: string;
  backgroundColor: string;
  fillStyle: "hachure" | "cross-hatch" | "solid";
  strokeWidth: number;
  strokeStyle: "solid" | "dashed" | "dotted";
  roughness: number;
  roundness: "sharp" | "round";
  opacity: number;
  fontFamily: number;
  fontSize: number;
  textAlign: "left" | "center" | "right";
  endArrowhead: string | null;
}

export interface CanvasPropertyBarProps {
  apiRef: React.MutableRefObject<ExcalidrawImperativeAPI | null>;
  styleState: CanvasSelectionStyleSnapshot;
  fullInspectorOpen: boolean;
  onToggleFullInspector: () => void;
  onAnnounce: (message: string) => void;
}

const STROKE_SWATCHES = [
  "#1e1e1e",
  "#495057",
  "#e03131",
  "#f08c00",
  "#2f9e44",
  "#1971c2",
  "#6741d9",
  "#c2255c",
] as const;

const FILL_SWATCHES = [
  "transparent",
  "#f8f9fa",
  "#e9ecef",
  "#ffc9c9",
  "#ffec99",
  "#b2f2bb",
  "#a5d8ff",
  "#d0bfff",
] as const;

function bumpElementVersion(el: Record<string, unknown>): Record<string, unknown> {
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
function applyCanvasStylePatch(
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

function StrokeWidthGlyph({ width }: { width: number }) {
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

function StrokeStyleGlyph({ style }: { style: "solid" | "dashed" | "dotted" }) {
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

function SlidersMicroGlyph() {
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

const FONT_OPTIONS = [
  { value: 1, label: "Hand", sample: "Aa", className: "font-serif italic" },
  { value: 2, label: "Sans", sample: "Aa", className: "font-sans" },
  { value: 3, label: "Mono", sample: "Aa", className: "font-mono" },
] as const;

const FONT_SIZES = [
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
export function CanvasPropertyBar({
  apiRef,
  styleState,
  fullInspectorOpen,
  onToggleFullInspector,
  onAnnounce,
}: CanvasPropertyBarProps) {
  const { kind, hasSelection } = styleState;
  const showFill = kind === "shape";
  const showStrokeWidth = kind !== "text" && kind !== "frame";
  const showStrokeStyle = kind === "shape" || kind === "arrow" || kind === "line";
  const showTextControls = kind === "text";
  const showArrowheads = kind === "arrow";

  const handleStrokeColor = (color: string) => {
    applyCanvasStylePatch(
      apiRef.current,
      { currentItemStrokeColor: color },
      () => ({ strokeColor: color }),
    );
    onAnnounce(`Stroke color updated`);
  };

  const handleFillColor = (color: string) => {
    applyCanvasStylePatch(
      apiRef.current,
      { currentItemBackgroundColor: color },
      () => ({ backgroundColor: color }),
    );
    onAnnounce(color === "transparent" ? "Fill cleared" : "Fill color updated");
  };

  const handleCycleStrokeWidth = () => {
    const next = styleState.strokeWidth >= 4 ? 1 : styleState.strokeWidth >= 2 ? 4 : 2;
    applyCanvasStylePatch(
      apiRef.current,
      { currentItemStrokeWidth: next },
      () => ({ strokeWidth: next }),
    );
    onAnnounce(`Stroke width ${next === 1 ? "thin" : next === 2 ? "bold" : "extra bold"}`);
  };

  const handleCycleStrokeStyle = () => {
    const next: "solid" | "dashed" | "dotted" =
      styleState.strokeStyle === "solid"
        ? "dashed"
        : styleState.strokeStyle === "dashed"
          ? "dotted"
          : "solid";
    applyCanvasStylePatch(
      apiRef.current,
      { currentItemStrokeStyle: next },
      () => ({ strokeStyle: next }),
    );
    onAnnounce(`Stroke style ${next}`);
  };

  const handleFillStyle = (fillStyle: "hachure" | "cross-hatch" | "solid") => {
    applyCanvasStylePatch(
      apiRef.current,
      { currentItemFillStyle: fillStyle },
      () => ({ fillStyle }),
    );
  };

  const handleRoughness = (roughness: 0 | 1 | 2) => {
    applyCanvasStylePatch(
      apiRef.current,
      { currentItemRoughness: roughness },
      () => ({ roughness }),
    );
  };

  const handleRoundness = (mode: "sharp" | "round") => {
    const nextRoundness = mode === "sharp" ? null : { type: kind === "shape" ? 3 : 2 };
    applyCanvasStylePatch(
      apiRef.current,
      { currentItemRoundness: mode },
      () => ({ roundness: nextRoundness }),
    );
  };

  const handleOpacity = (opacity: number) => {
    applyCanvasStylePatch(
      apiRef.current,
      { currentItemOpacity: opacity },
      () => ({ opacity }),
    );
  };

  const handleFontFamily = (fontFamily: number) => {
    applyCanvasStylePatch(
      apiRef.current,
      { currentItemFontFamily: fontFamily },
      (el) => (el.type === "text" ? { fontFamily } : null),
    );
  };

  const handleFontSize = (fontSize: number) => {
    applyCanvasStylePatch(
      apiRef.current,
      { currentItemFontSize: fontSize },
      (el) => (el.type === "text" ? { fontSize } : null),
    );
  };

  const handleTextAlign = (textAlign: "left" | "center" | "right") => {
    applyCanvasStylePatch(
      apiRef.current,
      { currentItemTextAlign: textAlign },
      (el) => (el.type === "text" ? { textAlign } : null),
    );
  };

  const handleEndArrowhead = (endArrowhead: string | null) => {
    applyCanvasStylePatch(
      apiRef.current,
      { currentItemEndArrowhead: endArrowhead },
      (el) => (el.type === "arrow" ? { endArrowhead } : null),
    );
  };

  const handleLayerMove = (direction: "forward" | "backward") => {
    const api = apiRef.current;
    if (!api) return;
    const selectedIds = api.getAppState().selectedElementIds as Record<string, boolean> | undefined;
    if (!selectedIds) return;
    const elements = [...(api.getSceneElementsIncludingDeleted() as unknown as Array<Record<string, unknown>>)];
    const selected: Array<Record<string, unknown>> = [];
    const rest: Array<Record<string, unknown>> = [];
    for (const el of elements) {
      const id = typeof el.id === "string" ? el.id : "";
      if (id && selectedIds[id] && el.isDeleted !== true) {
        selected.push(bumpElementVersion(el));
      } else {
        rest.push(el);
      }
    }
    if (selected.length === 0) return;
    const next = direction === "forward" ? [...rest, ...selected] : [...selected, ...rest];
    api.updateScene({
      elements: next as unknown as Parameters<
        ExcalidrawImperativeAPI["updateScene"]
      >[0]["elements"],
    });
    onAnnounce(direction === "forward" ? "Brought to front" : "Sent to back");
  };

  const handleDeleteSelected = () => {
    const api = apiRef.current;
    if (!api) return;
    const selectedIds = api.getAppState().selectedElementIds as Record<string, boolean> | undefined;
    if (!selectedIds) return;
    const elements = api.getSceneElementsIncludingDeleted() as unknown as Array<Record<string, unknown>>;
    const next = elements.map((el) => {
      const id = typeof el.id === "string" ? el.id : "";
      if (id && selectedIds[id] && el.isDeleted !== true) {
        return bumpElementVersion({ ...el, isDeleted: true });
      }
      return el;
    });
    api.updateScene({
      elements: next as unknown as Parameters<
        ExcalidrawImperativeAPI["updateScene"]
      >[0]["elements"],
      appState: { selectedElementIds: {} },
    });
    onAnnounce("Selected shapes deleted");
  };

  const btnBase =
    "relative inline-flex min-h-7 min-w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground aria-pressed:bg-primary aria-pressed:text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-purple motion-safe:transition-colors [@media(hover:hover)]:hover:bg-accent/70 [@media(hover:hover)]:hover:text-foreground [@media(hover:hover)]:aria-pressed:bg-primary [@media(hover:hover)]:aria-pressed:text-primary-foreground pointer-coarse:min-h-8 pointer-coarse:min-w-8";

  return (
    <div className="pointer-events-none absolute top-2.5 left-1/2 z-20 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 justify-center">
      <div
        role="toolbar"
        aria-label="Shape properties"
        aria-orientation="horizontal"
        className="modus-canvas-tool-strip pointer-events-auto inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-border/60 bg-background/88 px-2 py-1 shadow-xs backdrop-blur-md"
      >
        {/* Stroke / Text color swatch */}
        <Popover>
          <PopoverTrigger
            render={
              <button
                type="button"
                aria-label={showTextControls ? "Text color" : "Stroke color"}
                title={showTextControls ? "Text color" : "Stroke color"}
                className={btnBase}
              />
            }
          >
            <span
              aria-hidden="true"
              className="size-4 rounded-full border border-border/90 shadow-xs"
              style={{
                backgroundColor:
                  styleState.strokeColor === "transparent" ? "transparent" : styleState.strokeColor,
              }}
            />
          </PopoverTrigger>
          <PopoverContent
            side="bottom"
            align="center"
            sideOffset={8}
            className="w-auto gap-2 rounded-xl border border-border bg-popover p-2.5 shadow-lg"
          >
            <div className="flex items-center gap-1.5">
              {STROKE_SWATCHES.map((color) => {
                const active = styleState.strokeColor.toLowerCase() === color.toLowerCase();
                return (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Stroke ${color}`}
                    aria-pressed={active}
                    onClick={() => handleStrokeColor(color)}
                    className={cn(
                      "size-6 cursor-pointer rounded-full border border-border/80 transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-purple [@media(hover:hover)]:hover:scale-110",
                      active && "ring-2 ring-brand-purple ring-offset-2 ring-offset-popover",
                    )}
                    style={{ backgroundColor: color }}
                  />
                );
              })}
            </div>
            <label className="flex items-center justify-between gap-2 border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
              <span>Custom</span>
              <input
                type="color"
                value={
                  /^#[0-9a-f]{6}$/i.test(styleState.strokeColor)
                    ? styleState.strokeColor
                    : "#1e1e1e"
                }
                onChange={(e) => handleStrokeColor(e.target.value)}
                aria-label="Custom stroke color"
                className="h-6 w-10 cursor-pointer rounded border border-border bg-transparent p-0"
              />
            </label>
          </PopoverContent>
        </Popover>

        {/* Fill / Background swatch (shapes) */}
        {showFill && (
          <Popover>
            <PopoverTrigger
              render={
                <button
                  type="button"
                  aria-label="Background fill"
                  title="Background fill"
                  className={btnBase}
                />
              }
            >
              <span
                aria-hidden="true"
                className="relative size-4 overflow-hidden rounded-full border border-border/90"
                style={{
                  backgroundColor:
                    styleState.backgroundColor === "transparent"
                      ? "var(--background)"
                      : styleState.backgroundColor,
                }}
              >
                {styleState.backgroundColor === "transparent" && (
                  <span className="absolute top-1/2 left-1/2 h-[1.5px] w-5 -translate-x-1/2 -translate-y-1/2 -rotate-45 bg-destructive/75" />
                )}
              </span>
            </PopoverTrigger>
            <PopoverContent
              side="bottom"
              align="center"
              sideOffset={8}
              className="w-auto gap-2 rounded-xl border border-border bg-popover p-2.5 shadow-lg"
            >
              <div className="flex items-center gap-1.5">
                {FILL_SWATCHES.map((color) => {
                  const active = styleState.backgroundColor.toLowerCase() === color.toLowerCase();
                  return (
                    <button
                      key={color}
                      type="button"
                      aria-label={color === "transparent" ? "No fill" : `Fill ${color}`}
                      aria-pressed={active}
                      onClick={() => handleFillColor(color)}
                      className={cn(
                        "relative size-6 cursor-pointer overflow-hidden rounded-full border border-border/80 transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-purple [@media(hover:hover)]:hover:scale-110",
                        active && "ring-2 ring-brand-purple ring-offset-2 ring-offset-popover",
                      )}
                      style={{
                        backgroundColor: color === "transparent" ? "var(--background)" : color,
                      }}
                    >
                      {color === "transparent" && (
                        <span
                          aria-hidden="true"
                          className="absolute top-1/2 left-1/2 h-[1.5px] w-7 -translate-x-1/2 -translate-y-1/2 -rotate-45 bg-destructive/75"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-1 border-t border-border/60 pt-2">
                {(["hachure", "cross-hatch", "solid"] as const).map((pattern) => (
                  <button
                    key={pattern}
                    type="button"
                    aria-pressed={styleState.fillStyle === pattern}
                    onClick={() => handleFillStyle(pattern)}
                    className="h-6 flex-1 cursor-pointer rounded-md px-2 text-[11px] font-medium capitalize text-muted-foreground aria-pressed:bg-accent aria-pressed:text-foreground [@media(hover:hover)]:hover:bg-accent/70"
                  >
                    {pattern === "cross-hatch" ? "Cross" : pattern}
                  </button>
                ))}
              </div>
            </PopoverContent>
          </Popover>
        )}

        {/* Stroke width cycle (1-click) */}
        {showStrokeWidth && (
          <button
            type="button"
            onClick={handleCycleStrokeWidth}
            aria-label={`Stroke width (${styleState.strokeWidth === 1 ? "thin" : styleState.strokeWidth === 2 ? "bold" : "extra bold"})`}
            title="Cycle stroke width"
            className={btnBase}
          >
            <StrokeWidthGlyph width={styleState.strokeWidth} />
          </button>
        )}

        {/* Stroke style cycle (solid / dashed / dotted) */}
        {showStrokeStyle && (
          <button
            type="button"
            onClick={handleCycleStrokeStyle}
            aria-label={`Stroke style (${styleState.strokeStyle})`}
            title="Cycle stroke style (solid / dashed / dotted)"
            className={btnBase}
          >
            <StrokeStyleGlyph style={styleState.strokeStyle} />
          </button>
        )}

        {/* Text font / size / align controls */}
        {showTextControls && (
          <>
            <span
              role="separator"
              aria-orientation="vertical"
              className="mx-1 h-3 shrink-0 border-l border-border/50"
            />
            {FONT_OPTIONS.map((font) => (
              <button
                key={font.value}
                type="button"
                aria-pressed={styleState.fontFamily === font.value}
                aria-label={`${font.label} font`}
                title={`${font.label} font`}
                onClick={() => handleFontFamily(font.value)}
                className={cn(
                  btnBase,
                  "px-1.5 text-[12px] aria-pressed:bg-accent aria-pressed:text-foreground",
                  font.className,
                )}
              >
                {font.sample}
              </button>
            ))}
            <span
              role="separator"
              aria-orientation="vertical"
              className="mx-1 h-3 shrink-0 border-l border-border/50"
            />
            {FONT_SIZES.map((sz) => (
              <button
                key={sz.value}
                type="button"
                aria-pressed={Math.round(styleState.fontSize) === sz.value}
                aria-label={`Font size ${sz.label}`}
                title={`Size ${sz.label}`}
                onClick={() => handleFontSize(sz.value)}
                className={cn(
                  btnBase,
                  "px-1.5 text-[11px] font-medium aria-pressed:bg-accent aria-pressed:text-foreground",
                )}
              >
                {sz.label}
              </button>
            ))}
            <Popover>
              <PopoverTrigger
                render={
                  <button
                    type="button"
                    aria-label={`Text align (${styleState.textAlign})`}
                    title="Text alignment"
                    className={cn(btnBase, "px-1.5 text-[11px] font-medium capitalize")}
                  />
                }
              >
                {styleState.textAlign[0].toUpperCase()}
              </PopoverTrigger>
              <PopoverContent
                side="bottom"
                align="center"
                sideOffset={8}
                className="flex w-auto flex-row gap-1 rounded-xl border border-border bg-popover p-1 shadow-lg"
              >
                {(["left", "center", "right"] as const).map((align) => (
                  <button
                    key={align}
                    type="button"
                    aria-pressed={styleState.textAlign === align}
                    onClick={() => handleTextAlign(align)}
                    className="h-7 cursor-pointer rounded-md px-2.5 text-[12px] capitalize text-muted-foreground aria-pressed:bg-accent aria-pressed:text-foreground [@media(hover:hover)]:hover:bg-accent/70"
                  >
                    {align}
                  </button>
                ))}
              </PopoverContent>
            </Popover>
          </>
        )}

        {/* Fine-tune popover: sloppiness, edges, arrowhead, opacity */}
        <Popover>
          <PopoverTrigger
            render={
              <button
                type="button"
                aria-label="More style options"
                title="Sloppiness, edges, arrowheads, opacity"
                className={btnBase}
              />
            }
          >
            <SlidersMicroGlyph />
          </PopoverTrigger>
          <PopoverContent
            side="bottom"
            align="center"
            sideOffset={8}
            className="w-56 gap-2.5 rounded-xl border border-border bg-popover p-3 shadow-lg"
          >
            {kind !== "text" && kind !== "frame" && (
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-muted-foreground">Sloppiness</div>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      { value: 0, label: "Clean" },
                      { value: 1, label: "Artist" },
                      { value: 2, label: "Sketch" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={styleState.roughness === opt.value}
                      onClick={() => handleRoughness(opt.value)}
                      className="h-7 cursor-pointer rounded-md text-[11px] font-medium text-muted-foreground aria-pressed:bg-accent aria-pressed:text-foreground [@media(hover:hover)]:hover:bg-accent/70"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {(kind === "shape" || kind === "arrow" || kind === "line") && (
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-muted-foreground">Edges</div>
                <div className="grid grid-cols-2 gap-1">
                  {(["sharp", "round"] as const).map((edge) => (
                    <button
                      key={edge}
                      type="button"
                      aria-pressed={styleState.roundness === edge}
                      onClick={() => handleRoundness(edge)}
                      className="h-7 cursor-pointer rounded-md text-[11px] font-medium capitalize text-muted-foreground aria-pressed:bg-accent aria-pressed:text-foreground [@media(hover:hover)]:hover:bg-accent/70"
                    >
                      {edge}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {showArrowheads && (
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-muted-foreground">Arrowhead</div>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      { value: null, label: "None" },
                      { value: "arrow", label: "→" },
                      { value: "triangle", label: "▶" },
                      { value: "dot", label: "●" },
                    ] as const
                  ).map((head) => (
                    <button
                      key={String(head.value)}
                      type="button"
                      aria-pressed={styleState.endArrowhead === head.value}
                      onClick={() => handleEndArrowhead(head.value)}
                      className="h-7 cursor-pointer rounded-md text-[11px] font-medium text-muted-foreground aria-pressed:bg-accent aria-pressed:text-foreground [@media(hover:hover)]:hover:bg-accent/70"
                    >
                      {head.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span className="font-medium">Opacity</span>
                <span className="font-mono tabular-nums">{styleState.opacity}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={styleState.opacity}
                onChange={(e) => handleOpacity(Number(e.target.value))}
                aria-label="Opacity"
                className="w-full accent-brand-purple"
              />
            </div>
          </PopoverContent>
        </Popover>

        {/* Quick selection actions (layers + delete) */}
        {hasSelection && (
          <>
            <span
              role="separator"
              aria-orientation="vertical"
              className="mx-1 h-3 shrink-0 border-l border-border/50"
            />
            <button
              type="button"
              onClick={() => handleLayerMove("backward")}
              aria-label="Send to back"
              title="Send to back"
              className={btnBase}
            >
              <PikaIcon icon={ArrowDownIcon} className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => handleLayerMove("forward")}
              aria-label="Bring to front"
              title="Bring to front"
              className={btnBase}
            >
              <PikaIcon icon={ArrowUpIcon} className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleDeleteSelected}
              aria-label="Delete selected"
              title="Delete selected (Delete)"
              className={cn(btnBase, "[@media(hover:hover)]:hover:text-destructive")}
            >
              <PikaIcon icon={DeleteDustbin01Icon} className="size-3.5" aria-hidden="true" />
            </button>
          </>
        )}

        {/* Quiet toggle for Excalidraw's full native inspector if rare options are needed */}
        <span
          role="separator"
          aria-orientation="vertical"
          className="mx-1 h-3 shrink-0 border-l border-border/50"
        />
        <button
          type="button"
          aria-pressed={fullInspectorOpen}
          aria-label="Full inspector panel"
          title={fullInspectorOpen ? "Hide full inspector panel" : "Open full inspector panel"}
          onClick={onToggleFullInspector}
          className={btnBase}
        >
          <PikaIcon icon={PaintBrushIcon} className="size-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
