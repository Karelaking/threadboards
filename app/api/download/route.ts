import { track } from "@vercel/analytics/server";

import { recordDownloadEvent } from "@/lib/download-db";
import {
  type DetectedArch,
  type DetectedOs,
  GITHUB_RELEASE_REPO,
  type LatestReleasePayload,
  parseGitHubReleasePayload,
  RELEASES_LATEST_URL,
  resolveDownloadForPlatform,
} from "@/lib/release-downloads";

const CACHE_TTL_MS = 15 * 60 * 1000;
const FETCH_TIMEOUT_MS = 5000;

let cachedRelease: { payload: LatestReleasePayload; fetchedAt: number } | null = null;

const VALID_OS = new Set<DetectedOs>(["windows", "macos", "linux", "android", "ios", "unknown"]);
const VALID_ARCH = new Set<DetectedArch>(["x64", "arm64", "x86", "universal", "unknown"]);

function getConfiguredRepo(): string {
  const envRepo = process.env.GITHUB_RELEASE_REPO?.trim();
  if (envRepo && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(envRepo)) {
    return envRepo;
  }
  return GITHUB_RELEASE_REPO;
}

async function getLatestReleaseCached(forceRefresh = false): Promise<LatestReleasePayload | null> {
  const now = Date.now();
  if (!forceRefresh && cachedRelease && now - cachedRelease.fetchedAt < CACHE_TTL_MS) {
    return cachedRelease.payload;
  }

  const repo = getConfiguredRepo();
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "Threadboard-Web/1.0",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      next: { revalidate: 900 },
    });
    if (!res.ok) return cachedRelease?.payload ?? null;
    const raw = (await res.json()) as Record<string, unknown>;
    const payload = parseGitHubReleasePayload(raw);
    if (payload) {
      cachedRelease = { payload, fetchedAt: now };
    }
    return payload ?? cachedRelease?.payload ?? null;
  } catch {
    return cachedRelease?.payload ?? null;
  }
}

/**
 * Logs a download event to Neon Postgres (when `DATABASE_URL`/`POSTGRES_URL` is connected
 * via Vercel Marketplace), emits structured JSON to Vercel Function Logs, and forwards an
 * optional Web Analytics event before issuing a 302 redirect to GitHub Releases.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const requestedAsset = url.searchParams.get("asset")?.trim() || "";
  const rawOs = (url.searchParams.get("os") || "unknown").toLowerCase() as DetectedOs;
  const rawArch = (url.searchParams.get("arch") || "unknown").toLowerCase() as DetectedArch;
  const os: DetectedOs = VALID_OS.has(rawOs) ? rawOs : "unknown";
  const arch: DetectedArch = VALID_ARCH.has(rawArch) ? rawArch : "unknown";

  let release = await getLatestReleaseCached();

  let targetUrl = release?.releaseUrl || RELEASES_LATEST_URL;
  let trackedOs: DetectedOs = os;
  let trackedArch: DetectedArch = arch;
  let trackedFormat = "releases-page";
  let trackedAsset = "releases-page";
  let trackedVersion = release?.version || "latest";

  // If a specific requested asset isn't in the cached release (e.g. a release was just
  // updated/renamed), refresh once from GitHub before falling back.
  if (release && requestedAsset && !release.assets.some((a) => a.name === requestedAsset)) {
    const refreshed = await getLatestReleaseCached(true);
    if (refreshed) {
      release = refreshed;
      trackedVersion = refreshed.version || "latest";
      targetUrl = refreshed.releaseUrl || RELEASES_LATEST_URL;
    }
  }

  if (release) {
    const exactAsset = requestedAsset
      ? release.assets.find((a) => a.name === requestedAsset)
      : undefined;

    if (exactAsset) {
      targetUrl = exactAsset.url;
      trackedOs = exactAsset.os;
      trackedArch = exactAsset.arch;
      trackedFormat = exactAsset.format;
      trackedAsset = exactAsset.name;
    } else {
      const resolved = resolveDownloadForPlatform(release, { os, arch });
      // Never assign `resolved.href` here — it points back to `/api/download?...`,
      // which would cause an infinite 302 redirect loop.
      if (resolved.asset) {
        targetUrl = resolved.asset.url;
        trackedOs = resolved.asset.os;
        trackedArch = resolved.asset.arch;
        trackedFormat = resolved.asset.format;
        trackedAsset = resolved.asset.name;
      } else {
        targetUrl = release.releaseUrl || RELEASES_LATEST_URL;
      }
    }
  }

  if (!targetUrl.startsWith("https://")) {
    targetUrl = RELEASES_LATEST_URL;
  }

  const country = request.headers.get("x-vercel-ip-country") || "unknown";
  const userAgent = request.headers.get("user-agent") || "";
  const isBot = /bot|crawler|spider|preview|curl|wget|headless/i.test(userAgent);

  if (!isBot) {
    console.log(
      JSON.stringify({
        event: "app_download",
        version: trackedVersion,
        os: trackedOs,
        arch: trackedArch,
        format: trackedFormat,
        asset: trackedAsset,
        country,
        timestamp: new Date().toISOString(),
      }),
    );

    const dbPromise = recordDownloadEvent({
      version: trackedVersion,
      os: trackedOs,
      arch: trackedArch,
      format: trackedFormat,
      asset: trackedAsset,
      country,
      userAgent,
    }).catch((err) => {
      console.error("[download] Failed to persist event to Neon:", err);
      return false;
    });

    const analyticsPromise = track("app_download", {
      os: trackedOs,
      arch: trackedArch,
      version: trackedVersion,
      format: trackedFormat,
    }).catch(() => undefined);

    await Promise.race([
      Promise.allSettled([dbPromise, analyticsPromise]),
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]);
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: targetUrl,
      "Cache-Control": "no-store",
    },
  });
}
