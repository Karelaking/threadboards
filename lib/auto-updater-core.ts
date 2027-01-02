export interface MobileReleasePayload {
  tag_name?: unknown;
  body?: unknown;
  published_at?: unknown;
  html_url?: unknown;
  assets?: Array<{ name?: unknown; browser_download_url?: unknown }>;
}

export interface MobileReleaseUpdate {
  tag: string;
  version: string;
  notes?: string;
  publishedAt?: string;
  htmlUrl: string;
  apkUrl?: string;
  apkName?: string;
}

function parseSemverParts(raw: string): [number, number, number] | null {
  const m = raw
    .trim()
    .replace(/^v/i, "")
    .match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function isNewerSemver(candidate: string, current: string): boolean {
  const a = parseSemverParts(candidate);
  const b = parseSemverParts(current);
  if (!a || !b) return candidate.trim() !== current.trim();
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

export function normalizeMobileRelease(
  json: MobileReleasePayload,
  currentVersion: string,
): MobileReleaseUpdate | null {
  const tag = typeof json.tag_name === "string" ? json.tag_name.trim() : "";
  if (!tag) {
    throw new Error("No published release tag found.");
  }
  const version = tag.replace(/^v/i, "");
  if (!isNewerSemver(version, currentVersion)) {
    return null;
  }

  let apkUrl: string | undefined;
  let apkName: string | undefined;
  if (Array.isArray(json.assets)) {
    for (const asset of json.assets) {
      const name = typeof asset.name === "string" ? asset.name : "";
      const url = typeof asset.browser_download_url === "string" ? asset.browser_download_url : "";
      if (name.toLowerCase().endsWith(".apk") && url.startsWith("https://")) {
        apkUrl = url;
        apkName = name;
        break;
      }
    }
  }

  return {
    tag,
    version,
    notes: typeof json.body === "string" && json.body.trim() ? json.body : undefined,
    publishedAt: typeof json.published_at === "string" ? json.published_at : undefined,
    htmlUrl:
      typeof json.html_url === "string"
        ? json.html_url
        : "https://github.com/Karelaking/threadboards/releases/latest",
    apkUrl,
    apkName,
  };
}

export function formatUpdaterError(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : err == null
          ? ""
          : JSON.stringify(err);
  const lowered = raw.toLowerCase();
  if (
    lowered.includes("pubkey") ||
    lowered.includes("public key") ||
    lowered.includes("not configured") ||
    (lowered.includes("plugin") && lowered.includes("not found")) ||
    lowered.includes("updater")
  ) {
    return "Automatic updates aren't configured for this build yet.";
  }
  if (
    lowered.includes("network") ||
    lowered.includes("fetch") ||
    lowered.includes("timed out") ||
    lowered.includes("offline") ||
    lowered.includes("dns") ||
    lowered.includes("connection")
  ) {
    return "Couldn't reach the update server. Check your connection and try again.";
  }
  return raw || "Unable to check for updates right now.";
}

/**
 * Silent background checks must never leave the UI stuck in "checking".
 * Preserve real actionable states (available/downloading/ready) and real errors
 * shown by an explicit manual check.
 */
export function settleSilentCheckStatus<T extends { phase: string }>(prev: T, idle: T): T {
  if (prev.phase === "ready" || prev.phase === "available" || prev.phase === "downloading") {
    return prev;
  }
  return idle;
}
