"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { useTheme } from "next-themes";
import type { ExcalidrawImperativeAPI, ToolType } from "@excalidraw/excalidraw/types";
import {
  differenceInDays,
  differenceInHours,
  differenceInMinutes,
  differenceInSeconds,
  format,
  isValid,
  parseISO,
} from "date-fns";
import { PikaIcon } from "@pikaicons/react";
import {
  AlertCircleIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  BookmarkIcon,
  CheckTickCircleIcon,
  ChevronDownIcon,
  ClockIcon,
  CopyIcon,
  DeleteDustbin01Icon,
  DownloadBarDownIcon,
  File02Icon,
  FolderIcon,
  GlobeIcon,
  LayerThreeIcon,
  LinkChainHorizontalIcon,
  LockCloseIcon,
  MapIcon,
  MoonIcon,
  PaintBrushIcon,
  PhotoImageIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  StarIcon,
  SunIcon,
  ThreeDotsMenuHorizontalIcon,
} from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  CanvasPropertyBar,
  type CanvasSelectionStyleSnapshot,
} from "@/components/canvas/canvas-property-bar";
import type { ExcalidrawActiveToolState } from "@/components/canvas/excalidraw-surface";
import { PageIconView } from "@/components/editor/customization/vault-page-glyph";
import { VaultMultiLinkDialog } from "@/components/editor/vault-multi-link-dialog";
import {
  isCanvasFilePath,
  parseCanvasMarkdown,
  serializeCanvasMarkdown,
  type VaultCanvasScene,
} from "@/lib/modus-canvas";
import { getBacklinksForFile, getOutgoingLinksForFile } from "@/lib/modus-graph";
import { getVisiblePageTitle } from "@/lib/modus-routes";
import type { VaultFileRecord } from "@/lib/modus-vault";
import { cn } from "cn";

const ExcalidrawSurface = dynamic(
  () => import("@/components/canvas/excalidraw-surface").then((mod) => mod.ExcalidrawSurface),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full min-h-[28rem] flex-col items-center justify-center gap-3 bg-background p-8 text-center">
        <div className="h-9 w-56 animate-pulse rounded-xl bg-surface" />
        <div className="h-64 w-full max-w-2xl animate-pulse rounded-2xl bg-surface/60" />
      </div>
    ),
  },
);

export interface VaultCanvasEditorProps {
  file: VaultFileRecord;
  allFiles: VaultFileRecord[];
  folders?: string[];
  saveState: "saved" | "saving" | "dirty" | "error";
  onRetrySave?: () => void;
  onChangeMarkdown: (nextMarkdown: string) => void;
  onTogglePin: () => void;
  onOpenWikiLink: (targetName: string) => void;
  onOpenGraphMap: () => void;
  onDownloadMarkdown: () => void;
  onOpenHistory?: () => void;
  onCloseFile?: () => void;
  onTitleChange?: (nextTitle: string, sourcePath?: string) => void;
  onDuplicatePage?: (file: VaultFileRecord) => void;
  onRenameMovePage?: (file: VaultFileRecord) => void;
  onMoveToFolder?: (file: VaultFileRecord, targetFolder: string) => Promise<void> | void;
  onDeletePage?: (file: VaultFileRecord) => void;
  onToggleTheme?: (nextTheme: "light" | "dark") => void;
}

type CanvasToolId = Exclude<ToolType, "magicframe">;

interface CanvasToolSpec {
  id: CanvasToolId;
  label: string;
  shortcut: string;
  shortcutLabel: string;
  ariaKeyShortcuts?: string;
  keys: readonly string[];
  renderIcon: () => React.ReactNode;
}

/* Refined 1.5px-stroke monochrome tool glyphs matching Threadboard's calm editorial aesthetic */
function HandToolGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-[15px]"
      aria-hidden="true"
    >
      <path d="M18 11.5V7a1.5 1.5 0 0 0-3 0v3.5" />
      <path d="M15 10.5V5.5a1.5 1.5 0 0 0-3 0v5" />
      <path d="M12 10.5V6.5a1.5 1.5 0 0 0-3 0v6.5" />
      <path d="M9 12.5 7.4 10.4a1.5 1.5 0 0 0-2.4 1.8l2.8 5A6 6 0 0 0 13 20.2h1a5.5 5.5 0 0 0 5.5-5.5V9.5a1.5 1.5 0 0 0-1.5-1.5" />
    </svg>
  );
}

function SelectToolGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-[15px]"
      aria-hidden="true"
    >
      <path d="M5.5 4.2 18.8 11l-5.9 1.6-2 5.9Z" />
    </svg>
  );
}

function RectangleToolGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-[15px]"
      aria-hidden="true"
    >
      <rect x="4.5" y="5.5" width="15" height="13" rx="2.5" />
    </svg>
  );
}

function DiamondToolGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-[15px]"
      aria-hidden="true"
    >
      <path d="M12 4 20 12l-8 8-8-8Z" />
    </svg>
  );
}

function EllipseToolGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-[15px]"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="7.25" />
    </svg>
  );
}

function ArrowToolGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-[15px]"
      aria-hidden="true"
    >
      <path d="M6 18 18 6" />
      <path d="M10 6h8v8" />
    </svg>
  );
}

function LineToolGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      className="size-[15px]"
      aria-hidden="true"
    >
      <path d="M6 18 18 6" />
    </svg>
  );
}

function DrawToolGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-[15px]"
      aria-hidden="true"
    >
      <path d="M4.5 19.5c2.2-.3 3.7-.9 4.7-1.9l9.1-9.1a2.1 2.1 0 0 0-3-3l-9.1 9.1c-1 1-1.6 2.5-1.7 4.9Z" />
      <path d="m13.5 7.5 3 3" />
    </svg>
  );
}

function TextToolGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-[15px]"
      aria-hidden="true"
    >
      <path d="M6 6.5V5h12v1.5" />
      <path d="M12 5v14" />
      <path d="M9.5 19h5" />
    </svg>
  );
}

function EraserToolGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-[15px]"
      aria-hidden="true"
    >
      <path d="m8.2 19.2-3.4-3.4a2 2 0 0 1 0-2.8l7.9-7.9a2 2 0 0 1 2.8 0l3.7 3.7a2 2 0 0 1 0 2.8l-7.2 7.2a2 2 0 0 1-1.4.6H20" />
      <path d="m8.7 10.6 5.2 5.2" />
    </svg>
  );
}

function InsertToolGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      className="size-[15px]"
      aria-hidden="true"
    >
      <path d="M12 5.5v13M5.5 12h13" />
    </svg>
  );
}

function StyleTuneGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-[15px]"
      aria-hidden="true"
    >
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </svg>
  );
}

function FrameToolGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-[15px]"
      aria-hidden="true"
    >
      <path d="M4.5 8.5h15M4.5 15.5h15M8.5 4.5v15M15.5 4.5v15" />
    </svg>
  );
}

function LaserToolGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-[15px]"
      aria-hidden="true"
    >
      <path d="m4.5 19.5 8-8" />
      <circle cx="15.2" cy="8.8" r="2.1" />
      <path d="M15.2 3.5v1.3M20.5 8.8h-1.3M18.9 5.1l-1 1" />
    </svg>
  );
}

const TOOL_SPECS: Record<CanvasToolId, CanvasToolSpec> = {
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
const DOCK_GROUPS: ReadonlyArray<{ label: string; tools: readonly CanvasToolId[] }> = [
  { label: "Cursor tools", tools: ["selection", "hand"] },
  { label: "Shapes and connectors", tools: ["rectangle", "diamond", "ellipse", "arrow", "line"] },
  { label: "Sketch and annotate", tools: ["freedraw", "text", "eraser"] },
];

const INSERT_TOOLS: readonly CanvasToolId[] = ["image", "frame", "embeddable", "laser"];

/* Pure sequential roving-tabindex map across all dock controls (no render-time counter mutation) */
const DOCK_TOOL_ORDER: readonly string[] = [
  ...DOCK_GROUPS.flatMap((g) => g.tools),
  "insert",
  "style",
  "lock",
];
const DOCK_STOP_INDEX = new Map<string, number>(DOCK_TOOL_ORDER.map((id, index) => [id, index]));

const emptySubscribe = () => () => {};

const DEFAULT_STYLE_SNAPSHOT: CanvasSelectionStyleSnapshot = {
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

const SHORTCUT_TO_TOOL = new Map<string, CanvasToolSpec>();
for (const spec of Object.values(TOOL_SPECS)) {
  for (const key of spec.keys) {
    SHORTCUT_TO_TOOL.set(key, spec);
  }
}

function formatRelativeEdited(isoString: string): string {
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
function VaultCanvasEditorSession({
  file,
  allFiles,
  folders = [],
  saveState,
  onRetrySave,
  onChangeMarkdown,
  onTogglePin,
  onOpenWikiLink,
  onOpenGraphMap,
  onDownloadMarkdown,
  onOpenHistory,
  onCloseFile,
  onTitleChange,
  onDuplicatePage,
  onRenameMovePage,
  onMoveToFolder,
  onDeletePage,
  onToggleTheme,
}: VaultCanvasEditorProps) {
  const { resolvedTheme, setTheme } = useTheme();
  const [linkDialogOpen, setLinkDialogOpen] = React.useState(false);
  const [linksPopoverOpen, setLinksPopoverOpen] = React.useState(false);
  const [moveMenuOpen, setMoveMenuOpen] = React.useState(false);
  const [movingFolder, setMovingFolder] = React.useState(false);
  const [actionsMenuOpen, setActionsMenuOpen] = React.useState(false);
  const [insertMenuOpen, setInsertMenuOpen] = React.useState(false);
  const [styleSnapshot, setStyleSnapshot] =
    React.useState<CanvasSelectionStyleSnapshot>(DEFAULT_STYLE_SNAPSHOT);
  // Options bar only opens when explicitly toggled via the style button (never automatically on shape selection)
  const [propertyBarOpen, setPropertyBarOpen] = React.useState(false);
  // Controls Excalidraw's full native left sidebar (off by default — the slim horizontal bar covers 95% of needs)
  const [fullInspectorOpen, setFullInspectorOpen] = React.useState(false);
  const [menuSearch, setMenuSearch] = React.useState("");
  const [editingTitle, setEditingTitle] = React.useState(false);
  const [titleDraft, setTitleDraft] = React.useState(file.title);
  const titleInputRef = React.useRef<HTMLInputElement | null>(null);
  const [linkCopyState, setLinkCopyState] = React.useState<"idle" | "copied" | "failed">("idle");
  const [copyStatusText, setCopyStatusText] = React.useState("");
  const [liveAnnouncement, setLiveAnnouncement] = React.useState("");
  const [activeTool, setActiveTool] = React.useState<ExcalidrawActiveToolState>({
    type: "selection",
    locked: false,
  });
  const stylePanelOpen = fullInspectorOpen;
  const [rovingIndex, setRovingIndex] = React.useState(0);
  const isApplePlatform = React.useSyncExternalStore(
    emptySubscribe,
    () =>
      typeof navigator !== "undefined" &&
      /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent),
    () => false,
  );
  const hasNativeFocusgroup = React.useSyncExternalStore(
    emptySubscribe,
    () => typeof HTMLElement !== "undefined" && "focusGroup" in HTMLElement.prototype,
    () => false,
  );

  const canvasRegionId = React.useId();
  const toolbarRef = React.useRef<HTMLDivElement | null>(null);
  const canvasContainerRef = React.useRef<HTMLDivElement | null>(null);
  const excalidrawApiRef = React.useRef<ExcalidrawImperativeAPI | null>(null);
  const activeToolRef = React.useRef<ExcalidrawActiveToolState>({
    type: "selection",
    locked: false,
  });
  const copyTimerRef = React.useRef<number | null>(null);
  const menuAnnounceTimerRef = React.useRef<number | null>(null);
  const lastAnnouncementRef = React.useRef("");
  const insertLinksRef = React.useRef<((targets: VaultFileRecord[]) => void) | null>(null);
  const fileTitleRef = React.useRef(file.title);

  React.useEffect(() => {
    fileTitleRef.current = file.title;
  }, [file.title]);

  React.useEffect(() => {
    if (editingTitle) {
      const input = titleInputRef.current;
      if (input) {
        input.focus();
        input.select();
      }
    }
  }, [editingTitle]);

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (menuAnnounceTimerRef.current !== null) window.clearTimeout(menuAnnounceTimerRef.current);
    };
  }, []);

  const announce = React.useCallback((rawMessage: string, delayMs = 0) => {
    if (menuAnnounceTimerRef.current !== null) {
      window.clearTimeout(menuAnnounceTimerRef.current);
      menuAnnounceTimerRef.current = null;
    }
    const emit = () => {
      let message = rawMessage;
      if (message === lastAnnouncementRef.current) message += "\u00A0";
      lastAnnouncementRef.current = message;
      setLiveAnnouncement("");
      requestAnimationFrame(() => setLiveAnnouncement(message));
    };
    if (delayMs > 0) {
      menuAnnounceTimerRef.current = window.setTimeout(() => {
        menuAnnounceTimerRef.current = null;
        emit();
      }, delayMs);
    } else {
      emit();
    }
  }, []);

  const [initialScene] = React.useState(() => parseCanvasMarkdown(file.content));
  const outgoingLinks = React.useMemo(
    () => getOutgoingLinksForFile(allFiles, file),
    [allFiles, file],
  );
  const backlinks = React.useMemo(
    () => getBacklinksForFile(allFiles, file.path),
    [allFiles, file.path],
  );

  const totalConnections = outgoingLinks.length + backlinks.length;
  const activeTitle = editingTitle ? titleDraft : file.title;
  const visibleTitle = getVisiblePageTitle(activeTitle);
  const isUntitled = !activeTitle.trim();
  const currentFolderLabel = file.folder ? (file.folder.split("/").pop() ?? file.folder) : "Root";
  const editedLabel = React.useMemo(() => formatRelativeEdited(file.updatedAt), [file.updatedAt]);
  const modLabel = isApplePlatform ? "⌘" : "Ctrl+";
  const altLabel = isApplePlatform ? "⌥" : "Alt+";

  const availableFolders = React.useMemo(() => {
    const set = new Set<string>();
    for (const f of folders) {
      const clean = f.trim().replace(/^\/+|\/+$/g, "");
      if (clean) set.add(clean);
    }
    if (file.folder) set.add(file.folder);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [folders, file.folder]);

  const activeInsertTool = React.useMemo(() => {
    return INSERT_TOOLS.includes(activeTool.type as CanvasToolId)
      ? TOOL_SPECS[activeTool.type as CanvasToolId]
      : null;
  }, [activeTool.type]);

  const focusCanvasContainer = React.useCallback(() => {
    const el = canvasContainerRef.current?.querySelector<HTMLElement>(".excalidraw");
    el?.focus({ preventScroll: true });
  }, []);

  const handleActiveToolChange = React.useCallback((next: ExcalidrawActiveToolState) => {
    activeToolRef.current = next;
    setActiveTool(next);
  }, []);

  const handleStyleSnapshotChange = React.useCallback((snapshot: CanvasSelectionStyleSnapshot) => {
    setStyleSnapshot(snapshot);
  }, []);

  const selectCanvasTool = React.useCallback(
    (spec: CanvasToolSpec, options?: { focusCanvas?: boolean; fromMenu?: boolean }) => {
      const api = excalidrawApiRef.current;
      const locked = activeToolRef.current.locked;
      if (api) {
        if (spec.id === "image") {
          api.setActiveTool({ type: "image", insertOnCanvasDirectly: true, locked });
        } else {
          api.setActiveTool({ type: spec.id, locked });
        }
        if (options?.focusCanvas && spec.id !== "image") {
          focusCanvasContainer();
        }
      }
      const nextState: ExcalidrawActiveToolState = { type: spec.id, locked };
      activeToolRef.current = nextState;
      setActiveTool(nextState);
      announce(`${spec.label} tool selected`, options?.fromMenu ? 450 : 0);
    },
    [announce, focusCanvasContainer],
  );

  const toggleToolLock = React.useCallback(
    (options?: { focusCanvas?: boolean; fromMenu?: boolean }) => {
      const api = excalidrawApiRef.current;
      const currentLocked = api
        ? Boolean(api.getAppState().activeTool.locked)
        : activeToolRef.current.locked;
      const nextLocked = !currentLocked;

      if (api) {
        const current = api.getAppState().activeTool;
        if (current.type === "custom") {
          api.setActiveTool({
            type: "custom",
            customType: current.customType,
            locked: nextLocked,
          });
        } else if (current.type === "image") {
          api.setActiveTool({
            type: "image",
            insertOnCanvasDirectly: false,
            locked: nextLocked,
          });
        } else {
          api.setActiveTool({ type: current.type, locked: nextLocked });
        }
        if (options?.focusCanvas) {
          focusCanvasContainer();
        }
      }

      const nextState: ExcalidrawActiveToolState = {
        ...activeToolRef.current,
        locked: nextLocked,
      };
      activeToolRef.current = nextState;
      setActiveTool(nextState);
      announce(
        nextLocked ? "Tool lock enabled" : "Tool lock disabled",
        options?.fromMenu ? 450 : 0,
      );
    },
    [announce, focusCanvasContainer],
  );

  const handleToggleLibrarySidebar = React.useCallback(() => {
    setPropertyBarOpen(false);
    setFullInspectorOpen(false);
    const api = excalidrawApiRef.current;
    if (!api) return;
    api.toggleSidebar({ name: "default", tab: "library" });
    announce("Library sidebar toggled", 450);
  }, [announce]);

  const handleTogglePropertyBar = React.useCallback(() => {
    setPropertyBarOpen((prev) => {
      const next = !prev;
      if (!next) {
        setFullInspectorOpen(false);
      }
      announce(next ? "Style options opened" : "Style options hidden");
      return next;
    });
  }, [announce]);

  const handleToggleFullInspector = React.useCallback(() => {
    setFullInspectorOpen((prev) => {
      const next = !prev;
      if (next) {
        excalidrawApiRef.current?.toggleSidebar({ name: null });
      }
      announce(next ? "Full inspector opened" : "Full inspector hidden");
      return next;
    });
  }, [announce]);

  const handleToggleCanvasTheme = React.useCallback(() => {
    const nextTheme: "light" | "dark" = resolvedTheme === "dark" ? "light" : "dark";
    setTheme(nextTheme);
    onToggleTheme?.(nextTheme);
    announce(`Switched to ${nextTheme} mode`, 450);
  }, [announce, onToggleTheme, resolvedTheme, setTheme]);

  // Roving tabindex fallback (only active when native focusgroup is unsupported)
  const handleToolbarKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (fullInspectorOpen) {
          setFullInspectorOpen(false);
          announce("Full inspector hidden");
        } else if (propertyBarOpen) {
          setPropertyBarOpen(false);
          announce("Style options hidden");
        } else {
          focusCanvasContainer();
        }
        return;
      }
      if (hasNativeFocusgroup) return;

      const toolbar = toolbarRef.current;
      if (!toolbar) return;
      const buttons = Array.from(
        toolbar.querySelectorAll<HTMLButtonElement>("button[data-toolbar-item]"),
      ).filter((btn) => !btn.disabled);
      if (buttons.length === 0) return;

      const currentIdx = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (currentIdx === -1) return;

      const isRtl =
        typeof window !== "undefined" && window.getComputedStyle(toolbar).direction === "rtl";

      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        const forward = event.key === "ArrowRight" ? (isRtl ? -1 : 1) : isRtl ? 1 : -1;
        const nextIdx = (currentIdx + forward + buttons.length) % buttons.length;
        setRovingIndex(nextIdx);
        buttons[nextIdx]?.focus();
      } else if (event.key === "Home") {
        event.preventDefault();
        setRovingIndex(0);
        buttons[0]?.focus();
      } else if (event.key === "End") {
        event.preventDefault();
        const lastIdx = buttons.length - 1;
        setRovingIndex(lastIdx);
        buttons[lastIdx]?.focus();
      }
    },
    [announce, focusCanvasContainer, fullInspectorOpen, hasNativeFocusgroup, propertyBarOpen],
  );

  const handleToolbarFocusCapture = React.useCallback(
    (event: React.FocusEvent<HTMLDivElement>) => {
      if (hasNativeFocusgroup) return;
      const toolbar = toolbarRef.current;
      if (!toolbar || !(event.target instanceof HTMLButtonElement)) return;
      if (!event.target.hasAttribute("data-toolbar-item")) return;
      const buttons = Array.from(
        toolbar.querySelectorAll<HTMLButtonElement>("button[data-toolbar-item]"),
      ).filter((btn) => !btn.disabled);
      const idx = buttons.indexOf(event.target);
      if (idx >= 0) setRovingIndex(idx);
    },
    [hasNativeFocusgroup],
  );

  const normalizedMenuSearch = menuSearch.trim().toLowerCase();
  const matchesMenuSearch = React.useCallback(
    (...keywords: string[]) =>
      !normalizedMenuSearch || keywords.some((kw) => kw.includes(normalizedMenuSearch)),
    [normalizedMenuSearch],
  );

  const handleCopyPageLink = React.useCallback(async () => {
    if (typeof window === "undefined") return;
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    let ok = false;
    try {
      await navigator.clipboard.writeText(window.location.href);
      ok = true;
    } catch {
      ok = false;
    }
    setLinkCopyState(ok ? "copied" : "failed");
    const msg = ok ? "Copied" : "Copy failed";
    setCopyStatusText("");
    requestAnimationFrame(() => setCopyStatusText(msg));
    copyTimerRef.current = window.setTimeout(() => {
      setLinkCopyState("idle");
      setCopyStatusText("");
      copyTimerRef.current = null;
    }, 2000);
  }, []);

  const handleSelectTargetFolder = React.useCallback(
    async (targetFolder: string) => {
      setMoveMenuOpen(false);
      if (!onMoveToFolder || targetFolder === file.folder) return;
      setMovingFolder(true);
      try {
        await onMoveToFolder(file, targetFolder);
      } finally {
        setMovingFolder(false);
      }
    },
    [file, onMoveToFolder],
  );

  // Unified cross-platform Canvas & page shortcuts (web + Tauri desktop)
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented) return;
      const targetEl = e.target instanceof HTMLElement ? e.target : null;
      const isFormControl = Boolean(
        targetEl?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]'),
      );
      const isInOverlay = Boolean(
        targetEl?.closest('[role="dialog"], [role="menu"], [role="listbox"]'),
      );
      const isInsideExcalidraw = Boolean(targetEl?.closest(".excalidraw"));

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod) {
        if (e.altKey && (key === "l" || e.code === "KeyL")) {
          e.preventDefault();
          void handleCopyPageLink();
          return;
        }
        if (e.shiftKey && !e.altKey && (key === "p" || e.code === "KeyP") && onRenameMovePage) {
          e.preventDefault();
          onRenameMovePage(file);
          return;
        }
        if (
          !e.shiftKey &&
          !e.altKey &&
          (key === "d" || e.code === "KeyD") &&
          !isFormControl &&
          !isInsideExcalidraw &&
          !isInOverlay &&
          onDuplicatePage
        ) {
          e.preventDefault();
          onDuplicatePage(file);
        }
        return;
      }

      if (e.altKey || isFormControl || isInOverlay) return;

      if (key === "escape" && (fullInspectorOpen || propertyBarOpen)) {
        e.preventDefault();
        if (fullInspectorOpen) {
          setFullInspectorOpen(false);
          announce("Full inspector hidden");
        } else {
          setPropertyBarOpen(false);
          announce("Style options hidden");
        }
        return;
      }

      if (isInsideExcalidraw) return;

      if (key === "q") {
        e.preventDefault();
        toggleToolLock({ focusCanvas: false });
        return;
      }

      const matchedTool = SHORTCUT_TO_TOOL.get(key);
      if (matchedTool) {
        e.preventDefault();
        selectCanvasTool(matchedTool, { focusCanvas: false });
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    announce,
    file,
    fullInspectorOpen,
    handleCopyPageLink,
    onDuplicatePage,
    onRenameMovePage,
    propertyBarOpen,
    selectCanvasTool,
    toggleToolLock,
  ]);

  const handleSceneChange = React.useCallback(
    (scene: VaultCanvasScene) => {
      const nextMd = serializeCanvasMarkdown(fileTitleRef.current, scene);
      onChangeMarkdown(nextMd);
    },
    [onChangeMarkdown],
  );

  const commitTitleRename = React.useCallback(() => {
    const cleaned = titleDraft.replace(/[\r\n[\]]+/g, " ").trim();
    setEditingTitle(false);
    if (!cleaned || cleaned === file.title.trim()) {
      setTitleDraft(file.title);
      return;
    }
    fileTitleRef.current = cleaned;
    setTitleDraft(cleaned);
    onTitleChange?.(cleaned, file.path);

    const api = excalidrawApiRef.current;
    const currentScene: VaultCanvasScene = api
      ? {
          elements: api.getSceneElements() as unknown as Array<Record<string, unknown>>,
          appState: {
            viewBackgroundColor: api.getAppState().viewBackgroundColor,
            gridSize: api.getAppState().gridSize,
          },
          files: (api.getFiles() ?? {}) as unknown as Record<string, unknown>,
        }
      : parseCanvasMarkdown(file.content);
    onChangeMarkdown(serializeCanvasMarkdown(cleaned, currentScene));
    announce(`Renamed canvas to ${cleaned}`);
  }, [announce, file.content, file.path, file.title, onChangeMarkdown, onTitleChange, titleDraft]);

  const cancelTitleRename = React.useCallback(() => {
    setTitleDraft(file.title);
    setEditingTitle(false);
  }, [file.title]);

  const handleConfirmMultiLinks = React.useCallback((selectedFiles: VaultFileRecord[]) => {
    insertLinksRef.current?.(selectedFiles);
  }, []);

  return (
    <div
      data-canvas-workspace="true"
      className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background"
    >
      {/* Pure Minimal 44px Top Bar — container-aware breadcrumb, inline rename, calm balanced actions */}
      <header
        aria-label="Canvas navigation"
        className="@container/canvas-bar sticky top-0 z-30 shrink-0 border-b border-border/60 bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur supports-backdrop-filter:bg-background/85"
      >
        <div className="flex h-11 items-center justify-between gap-2 px-2 sm:px-3">
          {/* Left: back button, parent-first folder breadcrumb, quiet glyph, inline-editable title */}
          <div className="flex min-w-0 items-center gap-0.5 text-[13px] @xl/canvas-bar:gap-1">
            {onCloseFile && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Back to Home"
                title="Close canvas (Back to Home)"
                onClick={onCloseFile}
                className="min-h-9 min-w-9 shrink-0 rounded-md text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-purple motion-safe:transition-colors [@media(hover:hover)]:hover:bg-accent [@media(hover:hover)]:hover:text-foreground md:min-h-7 md:min-w-7"
              >
                <PikaIcon icon={ArrowLeftIcon} className="size-4" aria-hidden="true" />
              </Button>
            )}

            {onMoveToFolder && (
              <>
                <DropdownMenu open={moveMenuOpen} onOpenChange={setMoveMenuOpen}>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={movingFolder}
                        aria-label={`${currentFolderLabel} — Move to folder`}
                        title={
                          file.folder
                            ? `Folder: ${file.folder} (click to move)`
                            : "Move to folder (currently in Vault root)"
                        }
                        className="hidden h-7 max-w-40 shrink-0 gap-1 rounded-md px-1.5 text-[12px] font-medium whitespace-nowrap text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-purple motion-safe:transition-colors [@media(hover:hover)]:hover:bg-accent [@media(hover:hover)]:hover:text-foreground @xl/canvas-bar:inline-flex pointer-coarse:min-h-9"
                      />
                    }
                  >
                    <PikaIcon icon={FolderIcon} className="size-3.5 shrink-0" aria-hidden="true" />
                    {file.folder && <span className="truncate">{currentFolderLabel}</span>}
                    <PikaIcon
                      icon={ChevronDownIcon}
                      className="size-3 shrink-0 opacity-65"
                      aria-hidden="true"
                    />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="start"
                    sideOffset={6}
                    className="max-h-72 w-60 overflow-y-auto rounded-xl border border-border bg-popover p-1.5 shadow-lg"
                  >
                    <DropdownMenuGroup>
                      <DropdownMenuLabel className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
                        Move to folder
                      </DropdownMenuLabel>
                      <DropdownMenuItem
                        className="h-8 justify-between rounded-md px-2 text-[13px]"
                        onClick={() => void handleSelectTargetFolder("")}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <PikaIcon
                            icon={FolderIcon}
                            className="size-3.5 shrink-0 text-muted-foreground"
                            aria-hidden="true"
                          />
                          <span className="truncate">Vault root</span>
                        </span>
                        {file.folder === "" && (
                          <PikaIcon
                            icon={CheckTickCircleIcon}
                            className="size-3.5 shrink-0 text-brand-purple"
                            aria-hidden="true"
                          />
                        )}
                      </DropdownMenuItem>
                      {availableFolders.length > 0 && (
                        <>
                          <DropdownMenuSeparator className="my-1" />
                          {availableFolders.map((folderPath) => {
                            const segments = folderPath.split("/");
                            const depth = Math.max(0, segments.length - 1);
                            const isCurrent = file.folder === folderPath;
                            return (
                              <DropdownMenuItem
                                key={folderPath}
                                className="h-8 justify-between rounded-md px-2 text-[13px]"
                                title={folderPath}
                                onClick={() => void handleSelectTargetFolder(folderPath)}
                              >
                                <span
                                  className="flex min-w-0 items-center gap-2"
                                  style={{ paddingLeft: `${Math.min(depth, 4) * 10}px` }}
                                >
                                  <PikaIcon
                                    icon={FolderIcon}
                                    className="size-3.5 shrink-0 text-muted-foreground"
                                    aria-hidden="true"
                                  />
                                  <span className="truncate">{segments[segments.length - 1]}</span>
                                </span>
                                {isCurrent && (
                                  <PikaIcon
                                    icon={CheckTickCircleIcon}
                                    className="size-3.5 shrink-0 text-brand-purple"
                                    aria-hidden="true"
                                  />
                                )}
                              </DropdownMenuItem>
                            );
                          })}
                        </>
                      )}
                    </DropdownMenuGroup>
                    {onRenameMovePage && (
                      <>
                        <DropdownMenuSeparator className="my-1" />
                        <DropdownMenuItem
                          className="h-8 gap-2 rounded-md px-2 text-[13px]"
                          onClick={() => onRenameMovePage(file)}
                        >
                          <PikaIcon
                            icon={PlusIcon}
                            className="size-3.5 shrink-0 text-muted-foreground"
                            aria-hidden="true"
                          />
                          <span>New folder / rename…</span>
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
                {file.folder && (
                  <span
                    aria-hidden="true"
                    className="hidden select-none text-[12px] text-muted-foreground/45 @xl/canvas-bar:inline"
                  >
                    /
                  </span>
                )}
              </>
            )}

            <div className="flex min-w-0 items-center gap-1.5 pl-0.5">
              <span className="inline-flex size-5 shrink-0 items-center justify-center text-foreground/80">
                {file.icon ? (
                  <PageIconView
                    icon={file.icon}
                    className="text-[15px]"
                    imageClassName="size-4 rounded object-contain"
                  />
                ) : (
                  <PikaIcon
                    icon={LayerThreeIcon}
                    className="size-3.5 text-muted-foreground"
                    aria-hidden="true"
                  />
                )}
              </span>

              {editingTitle ? (
                <input
                  ref={titleInputRef}
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={commitTitleRename}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitTitleRename();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      cancelTitleRename();
                    }
                  }}
                  aria-label="Canvas title"
                  className="h-7 w-44 min-w-24 rounded-md border border-ring/60 bg-surface/60 px-1.5 text-[13px] font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/30 sm:w-56"
                />
              ) : (
                <h1 id="workspace-content" tabIndex={-1} className="min-w-0 outline-none">
                  <button
                    type="button"
                    onClick={() => {
                      setTitleDraft(file.title);
                      setEditingTitle(true);
                    }}
                    title="Click to rename canvas"
                    className={cn(
                      "block max-w-44 cursor-text truncate rounded-md px-1 py-0.5 text-left text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-purple motion-safe:transition-colors [@media(hover:hover)]:hover:bg-accent/70 sm:max-w-64",
                      isUntitled ? "text-muted-foreground" : "text-foreground",
                    )}
                  >
                    {visibleTitle}
                  </button>
                </h1>
              )}
            </div>
          </div>

          {/* Right: quiet status, subtle divider, Links popover, Copy link, Favorite star, and grouped ··· menu */}
          <div
            role="group"
            aria-label="Canvas actions"
            className="flex shrink-0 items-center justify-end gap-0.5"
          >
            {saveState === "error" ? (
              <span
                role="alert"
                className="mr-1 inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 text-[12px] whitespace-nowrap text-destructive"
              >
                <PikaIcon icon={AlertCircleIcon} className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden @xl/canvas-bar:inline">Save failed</span>
                {onRetrySave && (
                  <button
                    type="button"
                    onClick={onRetrySave}
                    className="cursor-pointer rounded px-1 font-medium underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-purple [@media(hover:hover)]:hover:text-foreground"
                  >
                    Retry
                  </button>
                )}
              </span>
            ) : (
              <>
                <span
                  className="hidden shrink-0 items-center gap-1.5 px-1.5 text-[12px] whitespace-nowrap text-muted-foreground @3xl/canvas-bar:inline-flex"
                  aria-live="polite"
                >
                  {saveState === "saved" && <span>{editedLabel}</span>}
                  {saveState === "saving" && (
                    <>
                      <PikaIcon
                        icon={RefreshIcon}
                        className="size-3 animate-spin text-muted-foreground motion-reduce:animate-none"
                        aria-hidden="true"
                      />
                      <span>Saving…</span>
                    </>
                  )}
                  {saveState === "dirty" && <span>Unsaved</span>}
                </span>
                <span
                  aria-hidden="true"
                  className="mx-1 hidden h-3.5 shrink-0 border-l border-border/50 @3xl/canvas-bar:inline-block"
                />
              </>
            )}

            <div className="flex items-center gap-0.5">
              {onOpenHistory && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Version history"
                  title="Version history"
                  onClick={onOpenHistory}
                  className="min-h-9 min-w-9 shrink-0 rounded-md text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-purple motion-safe:transition-colors [@media(hover:hover)]:hover:bg-accent [@media(hover:hover)]:hover:text-foreground pointer-coarse:min-h-10 pointer-coarse:min-w-10 md:min-h-7 md:min-w-7"
                >
                  <PikaIcon icon={ClockIcon} className="size-4" aria-hidden="true" />
                </Button>
              )}

              {/* Linked Files & Backlinks Popover */}
              <Popover open={linksPopoverOpen} onOpenChange={setLinksPopoverOpen}>
                <PopoverTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={
                        totalConnections > 0 ? `Linked files (${totalConnections})` : "Linked files"
                      }
                      title="Linked files and backlinks"
                      className={cn(
                        "min-h-7 min-w-7 gap-1 rounded-md px-1.5 text-[12px] font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-purple motion-safe:transition-colors pointer-coarse:min-h-10 pointer-coarse:min-w-10",
                        linksPopoverOpen
                          ? "bg-accent text-foreground"
                          : "text-muted-foreground [@media(hover:hover)]:hover:bg-accent [@media(hover:hover)]:hover:text-foreground",
                      )}
                    />
                  }
                >
                  <PikaIcon
                    icon={LinkChainHorizontalIcon}
                    className="size-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  {totalConnections > 0 && (
                    <span className="rounded-full bg-surface px-1.5 py-0 font-mono text-[10px] leading-4 font-medium text-foreground tabular-nums">
                      {totalConnections}
                    </span>
                  )}
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  sideOffset={6}
                  className="w-72 gap-0 rounded-xl border border-border bg-popover p-1.5 shadow-lg"
                >
                  <div className="flex items-center justify-between px-2 py-1.5">
                    <span className="text-[12px] font-medium text-foreground">Linked files</span>
                    {totalConnections > 0 && (
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {totalConnections}
                      </span>
                    )}
                  </div>

                  {totalConnections === 0 ? (
                    <p className="px-2 pt-1 pb-2.5 text-[12px] leading-relaxed text-muted-foreground">
                      Place interactive cards for notes or other canvases to connect this board to
                      your vault.
                    </p>
                  ) : (
                    <div className="max-h-60 overflow-y-auto px-0.5 pb-1">
                      {outgoingLinks.length > 0 && (
                        <div className="mb-1.5">
                          <div className="px-1.5 py-1 text-[11px] font-medium text-muted-foreground">
                            On canvas
                          </div>
                          <div className="flex flex-col gap-0.5">
                            {outgoingLinks.map((target) => {
                              const canvas = isCanvasFilePath(target.path);
                              return (
                                <button
                                  key={target.path}
                                  type="button"
                                  onClick={() => {
                                    setLinksPopoverOpen(false);
                                    onOpenWikiLink(target.path);
                                  }}
                                  className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left text-[13px] text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple motion-safe:transition-colors [@media(hover:hover)]:hover:bg-accent"
                                >
                                  <PikaIcon
                                    icon={canvas ? LayerThreeIcon : File02Icon}
                                    className="size-3.5 shrink-0 text-muted-foreground"
                                    aria-hidden="true"
                                  />
                                  <span className="min-w-0 truncate">{target.title}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {backlinks.length > 0 && (
                        <div>
                          <div className="px-1.5 py-1 text-[11px] font-medium text-muted-foreground">
                            Referenced by
                          </div>
                          <div className="flex flex-col gap-0.5">
                            {backlinks.map((source) => {
                              const canvas = isCanvasFilePath(source.path);
                              return (
                                <button
                                  key={source.path}
                                  type="button"
                                  onClick={() => {
                                    setLinksPopoverOpen(false);
                                    onOpenWikiLink(source.path);
                                  }}
                                  className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left text-[13px] text-muted-foreground focus-visible:outline-2 focus-visible:outline-brand-purple motion-safe:transition-colors [@media(hover:hover)]:hover:bg-accent [@media(hover:hover)]:hover:text-foreground"
                                >
                                  <PikaIcon
                                    icon={canvas ? LayerThreeIcon : File02Icon}
                                    className="size-3.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span className="min-w-0 truncate">{source.title}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="mt-1 border-t border-border/70 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setLinksPopoverOpen(false);
                        setLinkDialogOpen(true);
                      }}
                      className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left text-[13px] font-medium text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple motion-safe:transition-colors [@media(hover:hover)]:hover:bg-accent"
                    >
                      <PikaIcon
                        icon={PlusIcon}
                        className="size-3.5 shrink-0 text-brand-purple"
                        aria-hidden="true"
                      />
                      <span>Place linked cards…</span>
                    </button>
                  </div>
                </PopoverContent>
              </Popover>

              {/* Copy link with external role="status" bubble */}
              <span className="relative inline-flex shrink-0 items-center">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  data-copied={linkCopyState === "copied" ? "" : undefined}
                  data-failed={linkCopyState === "failed" ? "" : undefined}
                  onClick={() => void handleCopyPageLink()}
                  title={`Copy canvas link (${modLabel}${altLabel}L)`}
                  aria-keyshortcuts={isApplePlatform ? "Meta+Alt+L" : "Control+Alt+L"}
                  className="min-h-7 min-w-7 gap-1.5 rounded-md px-2 text-[12px] font-medium whitespace-nowrap text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-purple motion-safe:transition-colors [@media(hover:hover)]:hover:bg-accent [@media(hover:hover)]:hover:text-foreground pointer-coarse:min-h-10 pointer-coarse:min-w-10"
                >
                  <PikaIcon
                    icon={
                      linkCopyState === "copied"
                        ? CheckTickCircleIcon
                        : linkCopyState === "failed"
                          ? AlertCircleIcon
                          : CopyIcon
                    }
                    className={cn(
                      "size-3.5 shrink-0",
                      linkCopyState === "copied" && "text-success",
                      linkCopyState === "failed" && "text-destructive",
                    )}
                    aria-hidden="true"
                  />
                  <span className="hidden @2xl/canvas-bar:inline">Copy link</span>
                  <span className="sr-only @2xl/canvas-bar:hidden">Copy link</span>
                </Button>
                <span
                  role="status"
                  className={cn(
                    "pointer-events-none absolute top-full left-1/2 z-40 mt-1.5 -translate-x-1/2 rounded-md border border-border bg-popover px-2 py-0.5 text-[11px] font-medium whitespace-nowrap shadow-md motion-safe:transition-opacity",
                    linkCopyState === "copied" && "text-success opacity-100",
                    linkCopyState === "failed" && "text-destructive opacity-100",
                    linkCopyState === "idle" && "opacity-0",
                  )}
                >
                  {copyStatusText}
                </span>
              </span>

              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-pressed={file.pinned}
                aria-label="Favorite"
                title="Favorite"
                onClick={onTogglePin}
                className="min-h-7 min-w-7 rounded-md text-muted-foreground aria-pressed:text-amber-500 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-purple motion-safe:transition-colors [@media(hover:hover)]:hover:bg-accent [@media(hover:hover)]:hover:text-foreground [@media(hover:hover)]:aria-pressed:bg-amber-500/10 [@media(hover:hover)]:aria-pressed:text-amber-500 pointer-coarse:min-h-10 pointer-coarse:min-w-10"
              >
                <PikaIcon icon={StarIcon} className="size-4" aria-hidden="true" />
              </Button>

              <DropdownMenu
                open={actionsMenuOpen}
                onOpenChange={(next) => {
                  setActionsMenuOpen(next);
                  if (!next) setMenuSearch("");
                }}
              >
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      title="Canvas actions"
                      aria-label="Canvas actions"
                      className="min-h-7 min-w-7 rounded-md text-muted-foreground aria-expanded:bg-accent aria-expanded:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-purple motion-safe:transition-colors [@media(hover:hover)]:hover:bg-accent [@media(hover:hover)]:hover:text-foreground pointer-coarse:min-h-10 pointer-coarse:min-w-10"
                    />
                  }
                >
                  <PikaIcon
                    icon={ThreeDotsMenuHorizontalIcon}
                    className="size-4"
                    aria-hidden="true"
                  />
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  sideOffset={6}
                  className="w-64 gap-0 rounded-xl border border-border bg-popover p-1.5 shadow-lg"
                >
                  <div
                    className="relative mb-1.5 px-0.5"
                    onKeyDown={(e) => {
                      if (e.key !== "Escape") e.stopPropagation();
                    }}
                  >
                    <PikaIcon
                      icon={SearchIcon}
                      className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={menuSearch}
                      onChange={(e) => setMenuSearch(e.target.value)}
                      placeholder="Search actions..."
                      aria-label="Search canvas actions"
                      className="h-8 w-full rounded-lg border border-border bg-background/60 pr-2.5 pl-8 text-[13px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
                    />
                  </div>

                  {matchesMenuSearch(
                    "link",
                    "card",
                    "connect",
                    "file",
                    "copy",
                    "duplicate",
                    "move",
                    "rename",
                  ) && (
                    <DropdownMenuGroup>
                      <DropdownMenuLabel className="px-2 pt-1 pb-0.5 text-[10px] font-medium tracking-wider text-muted-foreground/80 uppercase">
                        Canvas
                      </DropdownMenuLabel>

                      {matchesMenuSearch("link", "card", "connect", "file") && (
                        <DropdownMenuItem
                          className="h-8 rounded-md px-2 text-[13px]"
                          onClick={() => {
                            setActionsMenuOpen(false);
                            setLinkDialogOpen(true);
                          }}
                        >
                          <span className="flex items-center gap-2.5">
                            <PikaIcon
                              icon={LinkChainHorizontalIcon}
                              className="size-4 text-muted-foreground"
                              aria-hidden="true"
                            />
                            <span>Place linked cards…</span>
                          </span>
                        </DropdownMenuItem>
                      )}

                      {matchesMenuSearch("copy link", "url", "share") && (
                        <DropdownMenuItem
                          className="h-8 justify-between rounded-md px-2 text-[13px]"
                          onClick={() => {
                            setActionsMenuOpen(false);
                            void handleCopyPageLink();
                          }}
                        >
                          <span className="flex items-center gap-2.5">
                            <PikaIcon
                              icon={
                                linkCopyState === "copied"
                                  ? CheckTickCircleIcon
                                  : linkCopyState === "failed"
                                    ? AlertCircleIcon
                                    : CopyIcon
                              }
                              className={cn(
                                "size-4 text-muted-foreground",
                                linkCopyState === "copied" && "text-success",
                                linkCopyState === "failed" && "text-destructive",
                              )}
                              aria-hidden="true"
                            />
                            <span>
                              {linkCopyState === "copied"
                                ? "Link copied"
                                : linkCopyState === "failed"
                                  ? "Copy failed"
                                  : "Copy link"}
                            </span>
                          </span>
                          <span className="text-[11px] text-muted-foreground/80">
                            {modLabel}
                            {altLabel}L
                          </span>
                        </DropdownMenuItem>
                      )}

                      {onDuplicatePage &&
                        matchesMenuSearch("duplicate", "clone", "copy canvas") && (
                          <DropdownMenuItem
                            className="h-8 justify-between rounded-md px-2 text-[13px]"
                            onClick={() => {
                              setActionsMenuOpen(false);
                              onDuplicatePage(file);
                            }}
                          >
                            <span className="flex items-center gap-2.5">
                              <PikaIcon
                                icon={CopyIcon}
                                className="size-4 text-muted-foreground"
                                aria-hidden="true"
                              />
                              <span>Duplicate canvas</span>
                            </span>
                            <span className="text-[11px] text-muted-foreground/80">
                              {modLabel}D
                            </span>
                          </DropdownMenuItem>
                        )}

                      {onRenameMovePage && matchesMenuSearch("move to", "rename", "folder") && (
                        <DropdownMenuItem
                          className="h-8 justify-between rounded-md px-2 text-[13px]"
                          onClick={() => {
                            setActionsMenuOpen(false);
                            onRenameMovePage(file);
                          }}
                        >
                          <span className="flex items-center gap-2.5">
                            <PikaIcon
                              icon={ArrowRightIcon}
                              className="size-4 text-muted-foreground"
                              aria-hidden="true"
                            />
                            <span>Move to / Rename</span>
                          </span>
                          <span className="text-[11px] text-muted-foreground/80">
                            {isApplePlatform ? "⌘⇧P" : "Ctrl+⇧+P"}
                          </span>
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuGroup>
                  )}

                  {matchesMenuSearch(
                    "map",
                    "graph",
                    "vault",
                    "library",
                    "shapes",
                    "style",
                    "theme",
                    "dark",
                    "light",
                    "color",
                    "stroke",
                    "fill",
                    "font",
                    "opacity",
                    "layers",
                    "properties",
                    "options",
                  ) && (
                    <>
                      <DropdownMenuSeparator className="my-1.5" />
                      <DropdownMenuGroup>
                        <DropdownMenuLabel className="px-2 pt-0.5 pb-0.5 text-[10px] font-medium tracking-wider text-muted-foreground/80 uppercase">
                          View
                        </DropdownMenuLabel>

                        {matchesMenuSearch("map", "graph", "vault") && (
                          <DropdownMenuItem
                            className="h-8 rounded-md px-2 text-[13px]"
                            onClick={() => {
                              setActionsMenuOpen(false);
                              onOpenGraphMap();
                            }}
                          >
                            <span className="flex items-center gap-2.5">
                              <PikaIcon
                                icon={MapIcon}
                                className="size-4 text-muted-foreground"
                                aria-hidden="true"
                              />
                              <span>Open Vault Map</span>
                            </span>
                          </DropdownMenuItem>
                        )}

                        {matchesMenuSearch(
                          "library",
                          "shapes",
                          "stencils",
                          "components",
                          "assets",
                        ) && (
                          <DropdownMenuItem
                            className="h-8 rounded-md px-2 text-[13px]"
                            onClick={() => {
                              setActionsMenuOpen(false);
                              handleToggleLibrarySidebar();
                            }}
                          >
                            <span className="flex items-center gap-2.5">
                              <PikaIcon
                                icon={BookmarkIcon}
                                className="size-4 text-muted-foreground"
                                aria-hidden="true"
                              />
                              <span>Library</span>
                            </span>
                          </DropdownMenuItem>
                        )}

                        {matchesMenuSearch(
                          "style",
                          "color",
                          "stroke",
                          "fill",
                          "font",
                          "opacity",
                          "layers",
                          "properties",
                          "options",
                        ) && (
                          <DropdownMenuItem
                            className="h-8 justify-between rounded-md px-2 text-[13px]"
                            onClick={() => {
                              setActionsMenuOpen(false);
                              handleTogglePropertyBar();
                            }}
                          >
                            <span className="flex items-center gap-2.5">
                              <PikaIcon
                                icon={PaintBrushIcon}
                                className="size-4 text-muted-foreground"
                                aria-hidden="true"
                              />
                              <span>
                                {propertyBarOpen ? "Hide style options" : "Style options"}
                              </span>
                            </span>
                          </DropdownMenuItem>
                        )}

                        {matchesMenuSearch("theme", "dark", "light", "mode", "appearance") && (
                          <DropdownMenuItem
                            className="h-8 rounded-md px-2 text-[13px]"
                            onClick={() => {
                              setActionsMenuOpen(false);
                              handleToggleCanvasTheme();
                            }}
                          >
                            <span className="flex items-center gap-2.5">
                              <PikaIcon
                                icon={resolvedTheme === "dark" ? SunIcon : MoonIcon}
                                className="size-4 text-muted-foreground"
                                aria-hidden="true"
                              />
                              <span>
                                {resolvedTheme === "dark"
                                  ? "Switch to light mode"
                                  : "Switch to dark mode"}
                              </span>
                            </span>
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuGroup>
                    </>
                  )}

                  {onOpenHistory &&
                    matchesMenuSearch("history", "version", "snapshot", "restore") && (
                      <DropdownMenuItem
                        className="h-8 rounded-md px-2 text-[13px]"
                        onClick={() => {
                          setActionsMenuOpen(false);
                          onOpenHistory();
                        }}
                      >
                        <span className="flex items-center gap-2.5">
                          <PikaIcon
                            icon={ClockIcon}
                            className="size-4 text-muted-foreground"
                            aria-hidden="true"
                          />
                          <span>Version history</span>
                        </span>
                      </DropdownMenuItem>
                    )}

                  {matchesMenuSearch("export", "download", "markdown") && (
                    <>
                      <DropdownMenuSeparator className="my-1.5" />
                      <DropdownMenuItem
                        className="h-8 rounded-md px-2 text-[13px]"
                        onClick={() => {
                          setActionsMenuOpen(false);
                          onDownloadMarkdown();
                        }}
                      >
                        <span className="flex items-center gap-2.5">
                          <PikaIcon
                            icon={DownloadBarDownIcon}
                            className="size-4 text-muted-foreground"
                            aria-hidden="true"
                          />
                          <span>Export Markdown</span>
                        </span>
                      </DropdownMenuItem>
                    </>
                  )}

                  {onDeletePage && matchesMenuSearch("delete", "trash", "remove") && (
                    <>
                      <DropdownMenuSeparator className="my-1.5" />
                      <DropdownMenuItem
                        variant="destructive"
                        className="h-8 rounded-md px-2 text-[13px]"
                        onClick={() => {
                          setActionsMenuOpen(false);
                          onDeletePage(file);
                        }}
                      >
                        <PikaIcon
                          icon={DeleteDustbin01Icon}
                          className="size-4"
                          aria-hidden="true"
                        />
                        <span>Move to Trash</span>
                      </DropdownMenuItem>
                    </>
                  )}

                  <DropdownMenuSeparator className="my-1.5" />
                  <div className="flex items-center justify-between px-2 py-1 text-[11px] text-muted-foreground">
                    <span>{file.folder || "Vault root"}</span>
                    <span>{saveState === "error" ? "Save error" : editedLabel}</span>
                  </div>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>

        {/* Single polite live region for tool selection, lock, and theme announcements */}
        <output aria-live="polite" className="sr-only">
          {liveAnnouncement}
        </output>
      </header>

      {/* Unobstructed Full-Height Excalidraw Infinite Canvas Surface + Slim Bottom-Center Dock */}
      <div
        id={canvasRegionId}
        ref={canvasContainerRef}
        className="relative min-h-0 flex-1 overflow-hidden"
      >
        <ExcalidrawSurface
          key={file.path}
          initialScene={initialScene}
          onSceneChange={handleSceneChange}
          onOpenLinkedTarget={onOpenWikiLink}
          insertLinksRef={insertLinksRef}
          apiRef={excalidrawApiRef}
          onActiveToolChange={handleActiveToolChange}
          onStyleSnapshotChange={handleStyleSnapshotChange}
          hideToolbar
          stylePanelOpen={stylePanelOpen}
        />

        {/* Slim Contextual Horizontal Property Pill: opens ONLY when user clicks the Style button */}
        {propertyBarOpen && (
          <CanvasPropertyBar
            apiRef={excalidrawApiRef}
            styleState={styleSnapshot}
            fullInspectorOpen={fullInspectorOpen}
            onToggleFullInspector={handleToggleFullInspector}
            onAnnounce={announce}
          />
        )}

        {/* Whisper-thin Minimal Floating Pill Dock: calm monochrome chrome with 1 crisp active pill */}
        <div className="modus-canvas-dock-wrap pointer-events-none fixed bottom-3 left-1/2 z-20 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 justify-center pb-[env(safe-area-inset-bottom)] md:absolute md:bottom-4 md:max-w-[calc(100%-1.5rem)] md:pb-0">
          <div
            ref={toolbarRef}
            role="toolbar"
            aria-label="Drawing tools"
            aria-orientation="horizontal"
            aria-controls={canvasRegionId}
            {...({ focusgroup: "toolbar wrap" } as Record<string, string>)}
            onKeyDown={handleToolbarKeyDown}
            onFocusCapture={handleToolbarFocusCapture}
            className="modus-canvas-tool-strip pointer-events-auto inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-border/60 bg-background/88 px-1.5 py-1 shadow-xs backdrop-blur-md"
          >
            {DOCK_GROUPS.map((group, groupIdx) => (
              <React.Fragment key={group.label}>
                {groupIdx > 0 && (
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    className="mx-1 h-3 shrink-0 border-l border-border/50"
                  />
                )}
                <div
                  role="group"
                  aria-label={group.label}
                  className="inline-flex shrink-0 items-center gap-0.5"
                >
                  {group.tools.map((toolId) => {
                    const spec = TOOL_SPECS[toolId];
                    const isActive = activeTool.type === spec.id;
                    const stopIdx = DOCK_STOP_INDEX.get(spec.id) ?? 0;
                    return (
                      <button
                        key={spec.id}
                        type="button"
                        data-toolbar-item={spec.id}
                        tabIndex={
                          hasNativeFocusgroup ? undefined : rovingIndex === stopIdx ? 0 : -1
                        }
                        aria-pressed={isActive}
                        aria-keyshortcuts={spec.ariaKeyShortcuts}
                        aria-label={`${spec.label} (${spec.shortcutLabel})`}
                        title={`${spec.label} (${spec.shortcutLabel})`}
                        onClick={(event) => {
                          selectCanvasTool(spec, { focusCanvas: event.detail > 0 });
                        }}
                        className="relative inline-flex min-h-8 min-w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-purple motion-safe:transition-colors [@media(hover:hover)]:hover:bg-accent/70 [@media(hover:hover)]:hover:text-foreground [@media(hover:hover)]:aria-pressed:bg-primary [@media(hover:hover)]:aria-pressed:text-primary-foreground pointer-coarse:min-h-9 pointer-coarse:min-w-9 md:min-h-7 md:min-w-7"
                      >
                        {spec.renderIcon()}
                      </button>
                    );
                  })}
                </div>
              </React.Fragment>
            ))}

            <span
              role="separator"
              aria-orientation="vertical"
              className="mx-1 h-3 shrink-0 border-l border-border/50"
            />

            <div
              role="group"
              aria-label="Insert and style"
              className="inline-flex shrink-0 items-center gap-0.5"
            >
              {/* Insert / extra tools (+) menu: Image, Frame, Web embed, Laser, Tool lock */}
              <DropdownMenu open={insertMenuOpen} onOpenChange={setInsertMenuOpen}>
                <DropdownMenuTrigger
                  render={
                    <button
                      type="button"
                      data-toolbar-item="insert"
                      tabIndex={
                        hasNativeFocusgroup
                          ? undefined
                          : rovingIndex === (DOCK_STOP_INDEX.get("insert") ?? 0)
                            ? 0
                            : -1
                      }
                      aria-haspopup="menu"
                      aria-expanded={insertMenuOpen}
                      aria-pressed={Boolean(activeInsertTool)}
                      aria-label={
                        activeInsertTool
                          ? `Insert and more tools (${activeInsertTool.label} active)`
                          : "Insert and more tools"
                      }
                      title={
                        activeInsertTool
                          ? `${activeInsertTool.label} · Insert & more tools`
                          : "Insert image, frame, embed, laser, or lock tool"
                      }
                      className="relative inline-flex min-h-8 min-w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground aria-expanded:bg-accent/80 aria-expanded:text-foreground aria-pressed:bg-primary aria-pressed:text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-purple motion-safe:transition-colors [@media(hover:hover)]:hover:bg-accent/70 [@media(hover:hover)]:hover:text-foreground [@media(hover:hover)]:aria-pressed:bg-primary [@media(hover:hover)]:aria-pressed:text-primary-foreground pointer-coarse:min-h-9 pointer-coarse:min-w-9 md:min-h-7 md:min-w-7"
                    />
                  }
                >
                  {activeInsertTool ? activeInsertTool.renderIcon() : <InsertToolGlyph />}
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  side="top"
                  align="center"
                  sideOffset={10}
                  className="w-56 gap-0 rounded-xl border border-border bg-popover p-1.5 shadow-lg"
                >
                  <DropdownMenuGroup>
                    <DropdownMenuLabel className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
                      Insert &amp; tools
                    </DropdownMenuLabel>
                    {INSERT_TOOLS.map((toolId) => {
                      const spec = TOOL_SPECS[toolId];
                      const selected = activeTool.type === spec.id;
                      return (
                        <DropdownMenuItem
                          key={spec.id}
                          className={cn(
                            "h-8 justify-between rounded-md px-2 text-[13px]",
                            selected && "bg-accent font-medium text-foreground",
                          )}
                          onClick={() => {
                            setInsertMenuOpen(false);
                            selectCanvasTool(spec, { focusCanvas: true, fromMenu: true });
                          }}
                        >
                          <span className="flex items-center gap-2.5">
                            <span
                              className={selected ? "text-brand-purple" : "text-muted-foreground"}
                            >
                              {spec.renderIcon()}
                            </span>
                            <span>{spec.label}</span>
                          </span>
                          {spec.shortcut && (
                            <kbd className="rounded border border-border/80 bg-surface px-1.5 py-0.5 font-mono text-[10px] leading-none text-muted-foreground">
                              {spec.shortcut}
                            </kbd>
                          )}
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuGroup>

                  <DropdownMenuSeparator className="my-1.5" />

                  <DropdownMenuCheckboxItem
                    closeOnClick={false}
                    checked={activeTool.locked}
                    onCheckedChange={() => toggleToolLock({ focusCanvas: false, fromMenu: true })}
                    className="h-8 justify-between rounded-md px-2 pr-7 text-[13px]"
                  >
                    <span>Keep tool active</span>
                    <kbd className="rounded border border-border/80 bg-surface px-1.5 py-0.5 font-mono text-[10px] leading-none text-muted-foreground">
                      Q
                    </kbd>
                  </DropdownMenuCheckboxItem>

                  <DropdownMenuItem
                    className="h-8 rounded-md px-2 text-[13px]"
                    onClick={() => {
                      setInsertMenuOpen(false);
                      setLinkDialogOpen(true);
                    }}
                  >
                    <span className="flex items-center gap-2.5">
                      <PikaIcon
                        icon={LinkChainHorizontalIcon}
                        className="size-4 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span>Link note or canvas…</span>
                    </span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              {/* On-demand Style / Properties panel toggle */}
              <button
                type="button"
                data-toolbar-item="style"
                tabIndex={
                  hasNativeFocusgroup
                    ? undefined
                    : rovingIndex === (DOCK_STOP_INDEX.get("style") ?? 0)
                      ? 0
                      : -1
                }
                aria-pressed={propertyBarOpen}
                aria-label="Style and object options"
                title="Style & object options (stroke, fill, font, layers)"
                onClick={handleTogglePropertyBar}
                className="relative inline-flex min-h-8 min-w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-purple motion-safe:transition-colors [@media(hover:hover)]:hover:bg-accent/70 [@media(hover:hover)]:hover:text-foreground [@media(hover:hover)]:aria-pressed:bg-primary [@media(hover:hover)]:aria-pressed:text-primary-foreground pointer-coarse:min-h-9 pointer-coarse:min-w-9 md:min-h-7 md:min-w-7"
              >
                <StyleTuneGlyph />
              </button>
            </div>

            {/* Contextual lock indicator: only appears when Tool Lock (Q) is enabled */}
            {activeTool.locked && (
              <button
                type="button"
                data-toolbar-item="lock"
                tabIndex={
                  hasNativeFocusgroup
                    ? undefined
                    : rovingIndex === (DOCK_STOP_INDEX.get("lock") ?? 0)
                      ? 0
                      : -1
                }
                aria-pressed="true"
                aria-label="Keep selected tool active after drawing (Q)"
                aria-keyshortcuts="Q"
                title="Tool locked — click or press Q to unlock"
                onClick={(event) => toggleToolLock({ focusCanvas: event.detail > 0 })}
                className="ml-0.5 inline-flex min-h-7 shrink-0 items-center gap-1 rounded-full bg-brand-purple-soft px-2 text-[11px] font-medium text-brand-purple focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-purple motion-safe:transition-colors [@media(hover:hover)]:hover:bg-brand-purple/20 pointer-coarse:min-h-8"
              >
                <PikaIcon icon={LockCloseIcon} className="size-3" aria-hidden="true" />
                <span className="hidden sm:inline">Locked</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <VaultMultiLinkDialog
        open={linkDialogOpen}
        onOpenChange={setLinkDialogOpen}
        files={allFiles}
        currentFilePath={file.path}
        alreadyLinkedPaths={outgoingLinks.map((f) => f.path)}
        actionLabel="Place Linked Cards"
        onConfirmLinks={handleConfirmMultiLinks}
      />
    </div>
  );
}

export const VaultCanvasEditor = React.memo(function VaultCanvasEditor(
  props: VaultCanvasEditorProps,
) {
  return <VaultCanvasEditorSession key={props.file.path} {...props} />;
});
