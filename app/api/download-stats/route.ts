import { getNeonDownloadSummary, type NeonDownloadSummary } from "@/lib/download-db";
import { classifyReleaseAsset, GITHUB_RELEASE_REPO } from "@/lib/release-downloads";

const CACHE_TTL_MS = 15 * 60 * 1000;
const FETCH_TIMEOUT_MS = 5000;

export interface DownloadStatsPayload {
  repo: string;
  updatedAt: string;
  totalDownloads: number;
  byOs: Record<string, number>;
  byArch: Record<string, number>;
  byFormat: Record<string, number>;
  byVersion: Array<{
    tag: string;
    version: string;
    publishedAt: string | null;
    total: number;
    byOs: Record<string, number>;
  }>;
  neon: NeonDownloadSummary;
}

let cachedStats: {
  payload: Omit<DownloadStatsPayload, "neon">;
  fetchedAt: number;
} | null = null;

function getConfiguredRepo(): string {
  const envRepo = process.env.GITHUB_RELEASE_REPO?.trim();
  if (envRepo && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(envRepo)) {
    return envRepo;
  }
  return GITHUB_RELEASE_REPO;
}

function addCount(map: Record<string, number>, key: string, count: number) {
  map[key] = (map[key] ?? 0) + count;
}

async function getGitHubStats(): Promise<Omit<DownloadStatsPayload, "neon"> | null> {
  const now = Date.now();
  if (cachedStats && now - cachedStats.fetchedAt < CACHE_TTL_MS) {
    return cachedStats.payload;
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
    const res = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=100`, {
      headers,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      next: { revalidate: 900 },
    });
    if (!res.ok) return cachedStats?.payload ?? null;

    const releases = (await res.json()) as Array<{
      tag_name?: string;
      published_at?: string | null;
      draft?: boolean;
      assets?: Array<{
        name?: string;
        browser_download_url?: string;
        size?: number;
        download_count?: number;
      }>;
    }>;

    let totalDownloads = 0;
    const byOs: Record<string, number> = {};
    const byArch: Record<string, number> = {};
    const byFormat: Record<string, number> = {};
    const byVersion: DownloadStatsPayload["byVersion"] = [];

    for (const rel of Array.isArray(releases) ? releases : []) {
      if (rel.draft || !rel.tag_name) continue;
      const versionOs: Record<string, number> = {};
      let versionTotal = 0;

      for (const item of Array.isArray(rel.assets) ? rel.assets : []) {
        if (!item.name || !item.browser_download_url) continue;
        const classified = classifyReleaseAsset(
          item.name,
          item.browser_download_url,
          item.size ?? 0,
        );
        if (!classified) continue;

        const count = typeof item.download_count === "number" ? item.download_count : 0;
        if (count <= 0) continue;

        totalDownloads += count;
        versionTotal += count;
        addCount(byOs, classified.os, count);
        addCount(byArch, classified.arch, count);
        addCount(byFormat, classified.format, count);
        addCount(versionOs, classified.os, count);
      }

      byVersion.push({
        tag: rel.tag_name,
        version: rel.tag_name.replace(/^v/i, ""),
        publishedAt: rel.published_at ?? null,
        total: versionTotal,
        byOs: versionOs,
      });
    }

    const payload = {
      repo,
      updatedAt: new Date(now).toISOString(),
      totalDownloads,
      byOs,
      byArch,
      byFormat,
      byVersion,
    };
    cachedStats = { payload, fetchedAt: now };
    return payload;
  } catch {
    return cachedStats?.payload ?? null;
  }
}

/**
 * Returns combined download analytics: exact GitHub Releases asset counts plus
 * granular click-through metrics persisted in Neon Postgres (when configured).
 */
export async function GET() {
  const [github, neon] = await Promise.all([
    getGitHubStats(),
    getNeonDownloadSummary().catch<NeonDownloadSummary>(() => ({
      enabled: false,
      totalEvents: 0,
      last24h: 0,
      last7d: 0,
      byOs: {},
      byArch: {},
      byVersion: [],
      byCountry: [],
    })),
  ]);

  if (!github && !neon.enabled) {
    return Response.json(
      { error: "Unable to fetch download counts right now." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }

  const payload: DownloadStatsPayload = {
    ...(github ?? {
      repo: getConfiguredRepo(),
      updatedAt: new Date().toISOString(),
      totalDownloads: 0,
      byOs: {},
      byArch: {},
      byFormat: {},
      byVersion: [],
    }),
    neon,
  };

  return Response.json(payload, {
    headers: {
      "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=900",
    },
  });
}
