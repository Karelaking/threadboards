import {
  DatabaseIcon,
  File02Icon,
  HomeSimpleIcon,
  LayerThreeIcon,
  LayoutGridStackLeftIcon,
  MapIcon,
} from "@pikaicons/core-free";

import { slugifyRouteSegment } from "@/lib/modus-routes";
import { normalizeVaultPath, type VaultFileRecord } from "@/lib/modus-vault";

const SAVED_PARENT_FOLDER_KEY = "modus:save-parent-folder";

export function readSavedParentFolder(): string {
  if (typeof window === "undefined") return "";
  try {
    const stored = window.sessionStorage.getItem(SAVED_PARENT_FOLDER_KEY);
    return stored ? normalizeVaultPath(stored) : "";
  } catch {
    return "";
  }
}

export function writeSavedParentFolder(folder: string): void {
  if (typeof window === "undefined") return;
  try {
    if (folder) {
      window.sessionStorage.setItem(SAVED_PARENT_FOLDER_KEY, normalizeVaultPath(folder));
    } else {
      window.sessionStorage.removeItem(SAVED_PARENT_FOLDER_KEY);
    }
  } catch {
    // Non-blocking preference persistence
  }
}

export function buildEmojiFaviconDataUrl(emoji: string): string {
  const escaped = emoji.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-size="82" font-family="Apple Color Emoji, Segoe UI Emoji, Segoe UI Symbol, Noto Color Emoji, sans-serif">${escaped}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

type IconNodeTuple = readonly [string, Readonly<Record<string, unknown>>];

/** Renders a @pikaicons/core-free icon tuple into a crisp adaptive SVG tab favicon. */
function buildSectionFaviconDataUrl(icon: readonly IconNodeTuple[]): string {
  const shapes = icon
    .map(([tag, attrs]) => {
      if (tag !== "path" || typeof attrs.d !== "string") return "";
      const d = attrs.d.replace(/"/g, "&quot;");
      return `<path d="${d}"/>`;
    })
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><style>:root{--bg:#f4f4f5;--fg:#18181b}@media(prefers-color-scheme:dark){:root{--bg:#27272a;--fg:#f4f4f5}}</style><rect width="32" height="32" rx="8" fill="var(--bg)"/><g transform="translate(5.5 5.5) scale(0.875)" fill="none" stroke="var(--fg)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${shapes}</g></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export const SECTION_FAVICON_DATA_URLS = {
  home: buildSectionFaviconDataUrl(HomeSimpleIcon as unknown as readonly IconNodeTuple[]),
  library: buildSectionFaviconDataUrl(
    LayoutGridStackLeftIcon as unknown as readonly IconNodeTuple[],
  ),
  canvas: buildSectionFaviconDataUrl(LayerThreeIcon as unknown as readonly IconNodeTuple[]),
  map: buildSectionFaviconDataUrl(MapIcon as unknown as readonly IconNodeTuple[]),
  database: buildSectionFaviconDataUrl(DatabaseIcon as unknown as readonly IconNodeTuple[]),
  file: buildSectionFaviconDataUrl(File02Icon as unknown as readonly IconNodeTuple[]),
} as const;

export function downloadMarkdownFile(file: VaultFileRecord): void {
  const blob = new Blob([file.content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const trimmedTitle = file.title.trim();
  const downloadBase = trimmedTitle
    ? `${slugifyRouteSegment(trimmedTitle, "page")}.md`
    : file.name.endsWith(".md")
      ? file.name
      : `${file.name}.md`;
  a.download = downloadBase;
  a.click();
  URL.revokeObjectURL(url);
}
