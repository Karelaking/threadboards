import { File02Icon } from "@pikaicons/core-free";

import { sanitizeVaultUrl } from "@/lib/utils";

export const STORAGE_KEY = "threadboard:command-palette-prefs:v1";

export type PaletteSectionId =
  | "pinned"
  | "recent"
  | "favorites"
  | "actions"
  | "navigation"
  | "custom"
  | "files";

export type PaletteFilter = "all" | "files" | "databases" | "canvas" | "actions";

export interface CustomCommandLink {
  id: string;
  label: string;
  url: string;
}

export interface CommandPalettePrefs {
  sectionOrder: PaletteSectionId[];
  hiddenSections: PaletteSectionId[];
  pinnedActionIds: string[];
  showShortcuts: boolean;
  customLinks: CustomCommandLink[];
}

export const DEFAULT_SECTION_ORDER: PaletteSectionId[] = [
  "pinned",
  "actions",
  "recent",
  "favorites",
  "navigation",
  "custom",
  "files",
];

export const SECTION_LABELS: Record<PaletteSectionId, string> = {
  pinned: "Pinned commands",
  actions: "Quick actions",
  recent: "Recent pages",
  favorites: "Favorites",
  navigation: "Navigation",
  custom: "Custom shortcuts",
  files: "Vault files",
};

export const DEFAULT_PREFS: CommandPalettePrefs = {
  sectionOrder: DEFAULT_SECTION_ORDER,
  hiddenSections: [],
  pinnedActionIds: [],
  showShortcuts: true,
  customLinks: [],
};

export const FILTER_OPTIONS: { id: PaletteFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "files", label: "Pages" },
  { id: "databases", label: "Databases" },
  { id: "canvas", label: "Canvas" },
  { id: "actions", label: "Actions" },
];

export function loadPrefs(): CommandPalettePrefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<CommandPalettePrefs>;
    const validIds = new Set<PaletteSectionId>(DEFAULT_SECTION_ORDER);
    const savedOrder = Array.isArray(parsed.sectionOrder)
      ? parsed.sectionOrder.filter((id): id is PaletteSectionId => validIds.has(id))
      : [];
    const sectionOrder = [
      ...savedOrder,
      ...DEFAULT_SECTION_ORDER.filter((id) => !savedOrder.includes(id)),
    ];
    const hiddenSections = Array.isArray(parsed.hiddenSections)
      ? parsed.hiddenSections.filter((id): id is PaletteSectionId => validIds.has(id))
      : [];
    const pinnedActionIds = Array.isArray(parsed.pinnedActionIds)
      ? parsed.pinnedActionIds.filter((id): id is string => typeof id === "string")
      : [];
    const customLinks = Array.isArray(parsed.customLinks)
      ? parsed.customLinks.filter(
          (item): item is CustomCommandLink =>
            Boolean(item) &&
            typeof item.id === "string" &&
            typeof item.label === "string" &&
            typeof item.url === "string" &&
            Boolean(sanitizeVaultUrl(item.url)),
        )
      : [];
    return {
      sectionOrder,
      hiddenSections,
      pinnedActionIds,
      showShortcuts: parsed.showShortcuts !== false,
      customLinks,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(prefs: CommandPalettePrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Non-fatal if storage quota is full or blocked
  }
}

export function getDisplayTitle(title: string): string {
  return title.trim() || "Untitled";
}

export interface BuiltinCommand {
  id: string;
  label: string;
  keywords: string;
  group: "actions" | "navigation";
  shortcut?: string;
  icon: typeof File02Icon;
  run: () => void;
}
