import {
  GITHUB_RELEASE_REPO,
  type LatestReleasePayload,
  parseGitHubReleasePayload,
} from "@/lib/release-downloads";

const CACHE_TTL_MS = 15 * 60 * 1000;
const FETCH_TIMEOUT_MS = 5000;

let cachedRelease: { payload: LatestReleasePayload; fetchedAt: number } | null = null;

function getConfiguredRepo(): string {
  const envRepo = process.env.GITHUB_RELEASE_REPO?.trim();
  if (envRepo && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(envRepo)) {
    return envRepo;
  }
  return GITHUB_RELEASE_REPO;
}

export async function GET() {
  const now = Date.now();
  if (cachedRelease && now - cachedRelease.fetchedAt < CACHE_TTL_MS) {
    return Response.json(cachedRelease.payload, {
      headers: {
        "Cache-Control": "public, max-age=300, s-maxage=900, stale-while-revalidate=3600",
      },
    });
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

    if (!res.ok) {
      if (cachedRelease) {
        return Response.json(cachedRelease.payload, {
          headers: {
            "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=3600",
          },
        });
      }
      return Response.json(
        { error: "Unable to load the latest release from GitHub." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }

    const raw = (await res.json()) as Record<string, unknown>;
    const payload = parseGitHubReleasePayload(raw);
    if (!payload) {
      return Response.json(
        { error: "Latest GitHub release response was invalid." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }

    cachedRelease = { payload, fetchedAt: now };

    return Response.json(payload, {
      headers: {
        "Cache-Control": "public, max-age=300, s-maxage=900, stale-while-revalidate=3600",
      },
    });
  } catch {
    if (cachedRelease) {
      return Response.json(cachedRelease.payload, {
        headers: {
          "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=3600",
        },
      });
    }
    return Response.json(
      { error: "Timed out reaching GitHub Releases." },
      { status: 504, headers: { "Cache-Control": "no-store" } },
    );
  }
}
