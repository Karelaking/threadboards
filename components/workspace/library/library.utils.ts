import {
  differenceInDays,
  differenceInHours,
  differenceInMinutes,
  differenceInWeeks,
  format,
  isValid,
  parseISO,
} from "date-fns";

export type LibraryTab = "recents" | "favorites" | "private" | `folder:${string}`;
export type LibrarySortKey = "visited" | "edited" | "title" | "location";
export type SortDirection = "ascending" | "descending";

export const textCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/**
 * Formats timestamps in concise Notion style (`4m ago`, `4h ago`, `3d ago`, `2w ago`, or `Oct 12`).
 */
export function formatNotionRelativeTime(iso: string): string {
  const date = parseISO(iso);
  if (!isValid(date)) return "—";
  const now = new Date();
  const min = Math.max(0, differenceInMinutes(now, date));
  if (min < 1) return "Just now";
  if (min < 60) return `${min}m ago`;
  const hr = differenceInHours(now, date);
  if (hr < 24) return `${hr}h ago`;
  const days = differenceInDays(now, date);
  if (days < 7) return `${days}d ago`;
  const weeks = differenceInWeeks(now, date);
  if (weeks < 5) return `${weeks}w ago`;
  return format(date, "MMM d");
}

export function getFolderDisplayName(folder: string): string {
  if (!folder) return "Vault root";
  const segments = folder.split("/");
  return segments[segments.length - 1] || folder;
}

/**
 * Clean Notion-style Library & Home workspace table with Favorites, Vault root, and folder tabs.
 */
