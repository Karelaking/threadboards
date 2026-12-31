export type DetectedOs = "windows" | "macos" | "linux" | "android" | "ios" | "unknown";
export type DetectedArch = "x64" | "arm64" | "x86" | "universal" | "unknown";

export interface ClientPlatformInfo {
  os: DetectedOs;
  arch: DetectedArch;
}

export interface ReleaseDownloadAsset {
  name: string;
  url: string;
  size: number;
  os: Exclude<DetectedOs, "unknown">;
  arch: DetectedArch;
  format: string;
  signed: boolean;
  /** Lower number = higher priority when selecting the default installer for an OS + arch. */
  priority: number;
}

export interface LatestReleasePayload {
  version: string;
  tagName: string;
  publishedAt: string | null;
  releaseUrl: string;
  assets: ReleaseDownloadAsset[];
}

export interface ResolvedDownload {
  /** Direct download URL when an installer matches, otherwise the GitHub releases page. */
  href: string;
  /** Whether `href` points directly to a binary installer asset. */
  isDirectAsset: boolean;
  /** Matching installer asset when found. */
  asset: ReleaseDownloadAsset | null;
  /** Whether the matched asset's architecture matches the detected device architecture. */
  exactArchMatch: boolean;
  /** Concise CTA button label (e.g. "Download for Windows"). */
  label: string;
  /** Short technical sublabel (e.g. "x64 · NSIS .exe · v0.7.0"). */
  sublabel: string;
}

export const GITHUB_RELEASE_REPO = "Karelaking/threadboards";
export const RELEASES_LATEST_URL = `https://github.com/${GITHUB_RELEASE_REPO}/releases/latest`;
export const RELEASES_ALL_URL = `https://github.com/${GITHUB_RELEASE_REPO}/releases`;

export const OS_DISPLAY_ORDER: readonly Exclude<DetectedOs, "unknown">[] = [
  "windows",
  "macos",
  "linux",
  "android",
  "ios",
];

export function getOsLabel(os: DetectedOs): string {
  switch (os) {
    case "windows":
      return "Windows";
    case "macos":
      return "macOS";
    case "linux":
      return "Linux";
    case "android":
      return "Android";
    case "ios":
      return "iOS";
    default:
      return "your device";
  }
}

export function getArchLabel(os: DetectedOs, arch: DetectedArch): string {
  if (os === "macos") {
    if (arch === "arm64") return "Apple Silicon";
    if (arch === "x64") return "Intel";
    if (arch === "universal") return "Universal";
  }
  if (arch === "arm64") return "ARM64";
  if (arch === "x64") return "x64";
  if (arch === "x86") return "x86";
  if (arch === "universal") return "Universal";
  return "";
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  if (mb >= 100) return `${Math.round(mb)} MB`;
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function isAllowedDownloadUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return (
      parsed.protocol === "https:" &&
      (parsed.hostname === "github.com" || parsed.hostname === "objects.githubusercontent.com")
    );
  } catch {
    return false;
  }
}

function detectArchFromFilename(lower: string): DetectedArch {
  if (/(^|[._-])universal([._-]|$)/.test(lower)) return "universal";
  if (/(^|[._-])(aarch64|arm64)([._-]|$)/.test(lower)) return "arm64";
  if (/(^|[._-])(x86_64|amd64|x64)([._-]|$)/.test(lower)) return "x64";
  if (/(^|[._-])(i686|i386|x86)([._-]|$)/.test(lower)) return "x86";
  return "unknown";
}

/**
 * Classifies a GitHub release asset filename into an installable Threadboard package.
 * Updater metadata (`latest.json`), signatures (`.sig`), and `.app.tar.gz` bundles are skipped.
 */
export function classifyReleaseAsset(
  name: string,
  url: string,
  size: number,
): ReleaseDownloadAsset | null {
  if (!name || !isAllowedDownloadUrl(url)) return null;
  const lower = name.toLowerCase();

  // Skip updater bundles, signatures, and checksums
  if (
    lower.endsWith(".sig") ||
    lower.endsWith(".json") ||
    lower.endsWith(".app.tar.gz") ||
    lower.endsWith(".sha256") ||
    lower.endsWith(".blockmap")
  ) {
    return null;
  }

  const arch = detectArchFromFilename(lower);
  const unsigned = lower.includes("unsigned");

  // Windows installers
  if (lower.endsWith(".exe")) {
    return {
      name,
      url,
      size,
      os: "windows",
      arch: arch === "unknown" ? "x64" : arch,
      format: "Installer (.exe)",
      signed: !unsigned,
      priority: 1,
    };
  }
  if (lower.endsWith(".msi")) {
    return {
      name,
      url,
      size,
      os: "windows",
      arch: arch === "unknown" ? "x64" : arch,
      format: "MSI (.msi)",
      signed: !unsigned,
      priority: 2,
    };
  }

  // macOS disk image
  if (lower.endsWith(".dmg")) {
    return {
      name,
      url,
      size,
      os: "macos",
      arch: arch === "unknown" ? "universal" : arch,
      format: "Disk image (.dmg)",
      signed: !unsigned,
      priority: 1,
    };
  }

  // Linux packages
  if (lower.endsWith(".appimage")) {
    return {
      name,
      url,
      size,
      os: "linux",
      arch: arch === "unknown" ? "x64" : arch,
      format: "AppImage",
      signed: !unsigned,
      priority: 1,
    };
  }
  if (lower.endsWith(".deb")) {
    return {
      name,
      url,
      size,
      os: "linux",
      arch: arch === "unknown" ? "x64" : arch,
      format: "Debian (.deb)",
      signed: !unsigned,
      priority: 2,
    };
  }
  if (lower.endsWith(".rpm")) {
    return {
      name,
      url,
      size,
      os: "linux",
      arch: arch === "unknown" ? "x64" : arch,
      format: "RPM (.rpm)",
      signed: !unsigned,
      priority: 3,
    };
  }

  // Android APK
  if (lower.endsWith(".apk")) {
    return {
      name,
      url,
      size,
      os: "android",
      arch: arch === "unknown" ? "universal" : arch,
      format: unsigned ? "APK (sideload)" : "APK",
      signed: !unsigned,
      priority: unsigned ? 2 : 1,
    };
  }

  // iOS IPA
  if (lower.endsWith(".ipa")) {
    return {
      name,
      url,
      size,
      os: "ios",
      arch: arch === "unknown" ? "arm64" : arch,
      format: unsigned ? "IPA (sideload)" : "IPA",
      signed: !unsigned,
      priority: unsigned ? 2 : 1,
    };
  }

  return null;
}

interface RawGitHubAsset {
  name?: unknown;
  browser_download_url?: unknown;
  size?: unknown;
}

interface RawGitHubRelease {
  tag_name?: unknown;
  html_url?: unknown;
  published_at?: unknown;
  assets?: unknown;
}

export function parseGitHubReleasePayload(raw: RawGitHubRelease): LatestReleasePayload | null {
  const tagName = typeof raw.tag_name === "string" ? raw.tag_name.trim() : "";
  if (!tagName) return null;

  const version = tagName.replace(/^v/i, "");
  const releaseUrl =
    typeof raw.html_url === "string" && isAllowedDownloadUrl(raw.html_url)
      ? raw.html_url
      : RELEASES_LATEST_URL;
  const publishedAt = typeof raw.published_at === "string" ? raw.published_at : null;

  const rawAssets = Array.isArray(raw.assets) ? (raw.assets as RawGitHubAsset[]) : [];
  const assets: ReleaseDownloadAsset[] = [];

  for (const item of rawAssets) {
    if (typeof item?.name !== "string" || typeof item?.browser_download_url !== "string") {
      continue;
    }
    const size = typeof item.size === "number" && Number.isFinite(item.size) ? item.size : 0;
    const classified = classifyReleaseAsset(item.name, item.browser_download_url, size);
    if (classified) assets.push(classified);
  }

  assets.sort((a, b) => {
    const osDiff = OS_DISPLAY_ORDER.indexOf(a.os) - OS_DISPLAY_ORDER.indexOf(b.os);
    if (osDiff !== 0) return osDiff;
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (a.signed !== b.signed) return a.signed ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return { version, tagName, publishedAt, releaseUrl, assets };
}

function normalizeArch(raw: string): DetectedArch {
  const lower = raw.toLowerCase();
  if (/arm64|aarch64|^arm$/.test(lower)) return "arm64";
  if (/x86_64|x64|amd64|win64|wow64|x86-64|intel/.test(lower)) return "x64";
  if (/x86|i686|i386/.test(lower)) return "x86";
  return "unknown";
}

function detectMacArchViaWebGl(): DetectedArch {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl") ?? canvas.getContext("experimental-webgl");
    if (!gl || !("getExtension" in gl)) return "unknown";
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    if (!ext) return "unknown";
    const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? "");
    if (/apple\s*(m\d|gpu)/i.test(renderer)) return "arm64";
    if (/intel|amd|radeon|nvidia/i.test(renderer)) return "x64";
  } catch {
    return "unknown";
  }
  return "unknown";
}

interface NavigatorWithUAData extends Navigator {
  userAgentData?: {
    platform?: string;
    mobile?: boolean;
    getHighEntropyValues?: (
      hints: string[],
    ) => Promise<{ platform?: string; architecture?: string; bitness?: string; mobile?: boolean }>;
  };
}

/**
 * Detects the visitor's OS and CPU architecture on the client using User-Agent Client Hints
 * when available, with safe UA, iPadOS, and WebGL Apple Silicon fallbacks.
 */
export async function detectClientPlatform(): Promise<ClientPlatformInfo> {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return { os: "unknown", arch: "unknown" };
  }

  const nav = navigator as NavigatorWithUAData;
  const ua = navigator.userAgent || "";
  const legacyPlatform = navigator.platform || "";

  let os: DetectedOs = "unknown";
  let arch: DetectedArch = "unknown";

  // 1. Modern Client Hints (Chromium: Windows/macOS/Linux/Android with exact CPU arch)
  if (nav.userAgentData?.getHighEntropyValues) {
    try {
      const hints = await nav.userAgentData.getHighEntropyValues([
        "platform",
        "architecture",
        "bitness",
        "mobile",
      ]);
      const p = (hints.platform || nav.userAgentData.platform || "").toLowerCase();
      if (p.includes("win")) os = "windows";
      else if (p.includes("mac")) os = "macos";
      else if (p.includes("android")) os = "android";
      else if (p.includes("ios") || p.includes("ipad") || p.includes("iphone")) os = "ios";
      else if (p.includes("linux") || p.includes("cros")) os = "linux";

      if (hints.architecture) {
        const hintArch = hints.architecture.toLowerCase();
        if (hintArch === "arm") {
          arch = "arm64";
        } else if (hintArch === "x86") {
          arch = hints.bitness === "32" ? "x86" : "x64";
        } else {
          arch = normalizeArch(hintArch);
        }
      }
    } catch {
      // Fall through to UA parsing below.
    }
  }

  // 2. Classic User-Agent & platform fallback (Safari, Firefox, iOS, older browsers)
  if (os === "unknown") {
    const isIpadOs = legacyPlatform === "MacIntel" && navigator.maxTouchPoints > 1;
    if (/android/i.test(ua)) os = "android";
    else if (isIpadOs || /iphone|ipad|ipod/i.test(ua)) os = "ios";
    else if (/windows|win32|win64/i.test(ua) || /win/i.test(legacyPlatform)) os = "windows";
    else if (/macintosh|mac os x/i.test(ua) || /mac/i.test(legacyPlatform)) os = "macos";
    else if (/linux|x11/i.test(ua) || /linux/i.test(legacyPlatform)) os = "linux";
  }

  if (arch === "unknown") {
    if (os === "ios") {
      arch = "arm64";
    } else if (os === "macos") {
      const glArch = detectMacArchViaWebGl();
      // Default modern Safari/macOS to Apple Silicon when hardware info is hidden
      arch = glArch !== "unknown" ? glArch : "arm64";
    } else if (/arm64|aarch64/i.test(ua) || /arm64|aarch64/i.test(legacyPlatform)) {
      arch = "arm64";
    } else if (/x86_64|amd64|win64|wow64|x64/i.test(ua) || /x86_64|win64/i.test(legacyPlatform)) {
      arch = "x64";
    } else if (os === "windows" || os === "linux") {
      arch = "x64";
    }
  }

  return { os, arch };
}

export function groupAssetsByOs(
  assets: ReleaseDownloadAsset[],
): Array<{ os: Exclude<DetectedOs, "unknown">; label: string; assets: ReleaseDownloadAsset[] }> {
  return OS_DISPLAY_ORDER.map((os) => ({
    os,
    label: getOsLabel(os),
    assets: assets.filter((asset) => asset.os === os),
  })).filter((group) => group.assets.length > 0);
}

/**
 * Picks the best matching installer from the latest GitHub release for a detected device.
 * Falls back cleanly to the releases page when a platform has no asset in the latest release.
 */
/**
 * Builds the tracked Vercel serverless redirect URL for a release installer so every
 * download click logs OS/arch/format/version before redirecting to GitHub Releases.
 */
export function getTrackedDownloadHref(asset: ReleaseDownloadAsset): string {
  const params = new URLSearchParams({
    asset: asset.name,
    os: asset.os,
    arch: asset.arch,
  });
  return `/api/download?${params.toString()}`;
}

export function resolveDownloadForPlatform(
  release: LatestReleasePayload | null,
  detected: ClientPlatformInfo,
): ResolvedDownload {
  const osLabel = getOsLabel(detected.os);
  const archLabel = getArchLabel(detected.os, detected.arch);
  const fallbackHref = release?.releaseUrl || RELEASES_LATEST_URL;
  const versionSuffix = release?.version ? `v${release.version}` : "";

  if (detected.os === "unknown") {
    return {
      href: fallbackHref,
      isDirectAsset: false,
      asset: null,
      exactArchMatch: false,
      label: "Download Threadboard",
      sublabel: versionSuffix || "Latest GitHub release",
    };
  }

  if (!release) {
    const parts = [archLabel, versionSuffix || "Latest release"].filter(Boolean);
    return {
      href: fallbackHref,
      isDirectAsset: false,
      asset: null,
      exactArchMatch: false,
      label: `Download for ${osLabel}`,
      sublabel: parts.join(" · "),
    };
  }

  const osAssets = release.assets.filter((a) => a.os === detected.os);
  if (osAssets.length === 0) {
    return {
      href: RELEASES_ALL_URL,
      isDirectAsset: false,
      asset: null,
      exactArchMatch: false,
      label: `${osLabel} downloads`,
      sublabel: versionSuffix
        ? `No ${osLabel} build in ${versionSuffix} — view releases`
        : "View available releases",
    };
  }

  const exact =
    detected.arch !== "unknown"
      ? osAssets.find((a) => a.arch === detected.arch) ??
        osAssets.find((a) => a.arch === "universal")
      : undefined;
  const chosen = exact ?? osAssets[0];
  const chosenArchLabel = getArchLabel(chosen.os, chosen.arch);
  const exactArchMatch = Boolean(
    exact || detected.arch === "unknown" || chosen.arch === "universal",
  );

  const subParts = [
    chosenArchLabel || null,
    chosen.format.replace(/\s*\([^)]*\)/, ""),
    versionSuffix || null,
  ].filter(Boolean);

  return {
    href: getTrackedDownloadHref(chosen),
    isDirectAsset: true,
    asset: chosen,
    exactArchMatch,
    label: `Download for ${osLabel}`,
    sublabel: subParts.join(" · "),
  };
}
