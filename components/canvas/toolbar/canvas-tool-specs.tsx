"use client";

import * as React from "react";
import type { ToolType } from "@excalidraw/excalidraw/types";
import { PikaIcon } from "@pikaicons/react";
import { GlobeIcon, PhotoImageIcon } from "@pikaicons/core-free";
import {
  differenceInDays,
  differenceInHours,
  differenceInMinutes,
  differenceInSeconds,
  format,
  isValid,
  parseISO,
} from "date-fns";

import type { CanvasSelectionStyleSnapshot } from "@/components/canvas/canvas-property-bar";
import {
  ArrowToolGlyph,
  DiamondToolGlyph,
  DrawToolGlyph,
  EllipseToolGlyph,
  EraserToolGlyph,
  FrameToolGlyph,
  HandToolGlyph,
  LaserToolGlyph,
  LineToolGlyph,
  RectangleToolGlyph,
  SelectToolGlyph,
  TextToolGlyph,
} from "@/components/canvas/icons/canvas-tool-glyphs";

export type CanvasToolId = Exclude<ToolType, "magicframe">;

export interface CanvasToolSpec {
  id: CanvasToolId;
  label: string;
  shortcut: string;
  shortcutLabel: string;
  ariaKeyShortcuts?: string;
  keys: readonly string[];
  renderIcon: () => React.ReactNode;
}

/* Refined 1.5px-stroke monochrome tool glyphs matching Threadboard's calm editorial aesthetic */

export const TOOL_SPECS: Record<CanvasToolId, CanvasToolSpec> = {
  selection: {
    id: "selection",
    label: "Select",
    shortcut: "V",
    shortcutLabel: "V or 1",
    ariaKeyShortcuts: "V 1",
    keys: ["v", "1"],
    renderIcon: () => <SelectToolGlyph />,
  },
  hand: {
    id: "hand",
    label: "Hand",
    shortcut: "H",
    shortcutLabel: "H",
    ariaKeyShortcuts: "H",
    keys: ["h"],
    renderIcon: () => <HandToolGlyph />,
  },
  rectangle: {
    id: "rectangle",
    label: "Rectangle",
    shortcut: "R",
    shortcutLabel: "R or 2",
    ariaKeyShortcuts: "R 2",
    keys: ["r", "2"],
    renderIcon: () => <RectangleToolGlyph />,
  },
  diamond: {
    id: "diamond",
    label: "Diamond",
    shortcut: "D",
    shortcutLabel: "D or 3",
    ariaKeyShortcuts: "D 3",
    keys: ["d", "3"],
    renderIcon: () => <DiamondToolGlyph />,
  },
  ellipse: {
    id: "ellipse",
    label: "Ellipse",
    shortcut: "O",
    shortcutLabel: "O or 4",
    ariaKeyShortcuts: "O 4",
    keys: ["o", "4"],
    renderIcon: () => <EllipseToolGlyph />,
  },
  arrow: {
    id: "arrow",
    label: "Arrow",
    shortcut: "A",
    shortcutLabel: "A or 5",
    ariaKeyShortcuts: "A 5",
    keys: ["a", "5"],
    renderIcon: () => <ArrowToolGlyph />,
  },
  line: {
    id: "line",
    label: "Line",
    shortcut: "L",
    shortcutLabel: "L or 6",
    ariaKeyShortcuts: "L 6",
    keys: ["l", "6"],
    renderIcon: () => <LineToolGlyph />,
  },
  freedraw: {
    id: "freedraw",
    label: "Draw",
    shortcut: "P",
    shortcutLabel: "P or 7",
    ariaKeyShortcuts: "P 7",
    keys: ["p", "7"],
    renderIcon: () => <DrawToolGlyph />,
  },
  text: {
    id: "text",
    label: "Text",
    shortcut: "T",
    shortcutLabel: "T or 8",
    ariaKeyShortcuts: "T 8",
    keys: ["t", "8"],
    renderIcon: () => <TextToolGlyph />,
  },
  image: {
    id: "image",
    label: "Image",
    shortcut: "9",
    shortcutLabel: "9",
    ariaKeyShortcuts: "9",
    keys: ["9"],
    renderIcon: () => <PikaIcon icon={PhotoImageIcon} className="size-[15px]" aria-hidden="true" />,
  },
  eraser: {
    id: "eraser",
    label: "Eraser",
    shortcut: "E",
    shortcutLabel: "E or 0",
    ariaKeyShortcuts: "E 0",
    keys: ["e", "0"],
    renderIcon: () => <EraserToolGlyph />,
  },
  frame: {
    id: "frame",
    label: "Frame",
    shortcut: "F",
    shortcutLabel: "F",
    ariaKeyShortcuts: "F",
    keys: ["f"],
    renderIcon: () => <FrameToolGlyph />,
  },
  embeddable: {
    id: "embeddable",
    label: "Web embed",
    shortcut: "",
    shortcutLabel: "",
    keys: [],
    renderIcon: () => <PikaIcon icon={GlobeIcon} className="size-4" aria-hidden="true" />,
  },
  laser: {
    id: "laser",
    label: "Laser pointer",
    shortcut: "K",
    shortcutLabel: "K",
    ariaKeyShortcuts: "K",
    keys: ["k"],
    renderIcon: () => <LaserToolGlyph />,
  },
};

/* Rhythmic visual groups inside the slim bottom-center dock — every shape & diagram tool is 1-click ready */
export const DOCK_GROUPS: ReadonlyArray<{ label: string; tools: readonly CanvasToolId[] }> = [
  { label: "Cursor tools", tools: ["selection", "hand"] },
  { label: "Shapes and connectors", tools: ["rectangle", "diamond", "ellipse", "arrow", "line"] },
  { label: "Sketch and annotate", tools: ["freedraw", "text", "eraser"] },
];

export const INSERT_TOOLS: readonly CanvasToolId[] = ["image", "frame", "embeddable", "laser"];

/* Pure sequential roving-tabindex map across all dock controls (no render-time counter mutation) */
export const DOCK_TOOL_ORDER: readonly string[] = [
  ...DOCK_GROUPS.flatMap((g) => g.tools),
  "insert",
  "style",
  "lock",
];
export const DOCK_STOP_INDEX = new Map<string, number>(
  DOCK_TOOL_ORDER.map((id, index) => [id, index]),
);

export const emptySubscribe = () => () => {};

export const DEFAULT_STYLE_SNAPSHOT: CanvasSelectionStyleSnapshot = {
  hasSelection: false,
  kind: "shape",
  selectedCount: 0,
  strokeColor: "#1e1e1e",
  backgroundColor: "transparent",
  fillStyle: "hachure",
  strokeWidth: 2,
  strokeStyle: "solid",
  roughness: 1,
  roundness: "round",
  opacity: 100,
  fontFamily: 1,
  fontSize: 20,
  textAlign: "left",
  endArrowhead: "arrow",
};

export const SHORTCUT_TO_TOOL = new Map<string, CanvasToolSpec>();
for (const spec of Object.values(TOOL_SPECS)) {
  for (const key of spec.keys) {
    SHORTCUT_TO_TOOL.set(key, spec);
  }
}

export function formatRelativeEdited(isoString: string): string {
  const date = parseISO(isoString);
  if (!isValid(date)) return "Saved";
  const now = new Date();
  const diffSec = Math.max(0, differenceInSeconds(now, date));
  if (diffSec < 60) return "Edited just now";
  const diffMin = differenceInMinutes(now, date);
  if (diffMin < 60) return `Edited ${diffMin}m ago`;
  const diffHr = differenceInHours(now, date);
  if (diffHr < 24) return `Edited ${diffHr}h ago`;
  const diffDays = differenceInDays(now, date);
  if (diffDays < 30) return `Edited ${diffDays}d ago`;
  return `Edited ${format(date, "MMM d, yyyy")}`;
}

/**
 * Excalidraw Infinite Canvas workspace backed by portable `.excalidraw.md` vault files.
 * - Top bar is purely minimal and matches the Notes editor (`BlockEditor`) 1:1.
 * - A feather-light bottom-center micro-dock (~1% of viewport area) keeps every core
 *   shape, diagram, draw, text, and eraser tool 1-click accessible with zero sidebars
 *   covering the canvas; Library & theme live cleanly inside the three-dot menu.
 */
