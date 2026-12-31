import changelogData from "@/lib/generated-changelog.json";
import { isTauriRuntime } from "@/lib/platform";

export interface ReleaseNoteItem {
  scope?: string;
  breaking?: boolean;
  message: string;
}

export interface ReleaseNoteGroup {
  name: string;
  items: ReleaseNoteItem[];
}

export interface ReleaseChangelogEntry {
  version: string;
  tag: string;
  date: string;
  groups: ReleaseNoteGroup[];
}

interface GeneratedChangelogFile {
  generatedAt: string;
  currentVersion: string;
  releases: ReleaseChangelogEntry[];
}

const GENERATED = changelogData as GeneratedChangelogFile;

export const APP_FALLBACK_VERSION = GENERATED.currentVersion;
export const RELEASES_PAGE_URL = "https://github.com/Karelaking/threadboards/releases";

export function getAllLocalReleases(): ReleaseChangelogEntry[] {
  return GENERATED.releases;
}

export function getLocalReleaseNotes(version: string): ReleaseChangelogEntry | null {
  const clean = version.trim().replace(/^v/i, "");
  return (
    GENERATED.releases.find((entry) => entry.version === clean) ??
    GENERATED.releases[0] ??
    null
  );
}

export function isPrereleaseVersion(version: string): boolean {
  return version.includes("-");
}

export async function getDesktopAppVersion(): Promise<string> {
  if (!isTauriRuntime()) return APP_FALLBACK_VERSION;
  try {
    const { getVersion } = await import("@tauri-apps/api/app");
    return await getVersion();
  } catch {
    return APP_FALLBACK_VERSION;
  }
}

/**
 * Parses `git-cliff` / GitHub Release Markdown notes (from Tauri updater `latest.json`)
 * into structured groups matching the local git changelog renderer.
 */
export function parseMarkdownReleaseNotes(markdown: string | undefined): ReleaseNoteGroup[] {
  if (!markdown || !markdown.trim()) return [];
  const groups: ReleaseNoteGroup[] = [];
  let current: ReleaseNoteGroup | null = null;

  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("## ")) continue;

    const headingMatch = line.match(/^#{3,4}\s+(.+)$/);
    if (headingMatch) {
      current = { name: headingMatch[1].trim(), items: [] };
      groups.push(current);
      continue;
    }

    const bulletMatch = line.match(
      /^[-*]\s+(?:\*\*([^:*]+):\*\*\s*)?(?:\[\*\*breaking\*\*\]\s*)?(.+)$/i,
    );
    if (bulletMatch) {
      if (!current) {
        current = { name: "Changes", items: [] };
        groups.push(current);
      }
      current.items.push({
        ...(bulletMatch[1] ? { scope: bulletMatch[1].trim() } : {}),
        ...(line.includes("[**breaking**]") ? { breaking: true } : {}),
        message: bulletMatch[2].trim(),
      });
      continue;
    }

    // Plain prose paragraph fallback
    if (!current) {
      current = { name: "Highlights", items: [] };
      groups.push(current);
    }
    current.items.push({ message: line });
  }

  return groups.filter((g) => g.items.length > 0);
}
