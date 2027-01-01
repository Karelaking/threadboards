import { formatCoordinates, parseGoogleMapsUrl, parseYouTubeUrl } from "@/lib/modus-bookmark";
import {
  assertPublicHost,
  fallbackResponse,
  FETCH_TIMEOUT_MS,
  isRateLimited,
  MAX_REDIRECTS,
  MAX_URL_LENGTH,
  parseMetadataFromHtml,
  parseSafePublicUrl,
  type PreviewPayload,
  pruneRateLimitBuckets,
  readHeadLimitedHtml,
  resolveSafeHttpUrl,
} from "@/lib/link-preview/ssrf-and-meta";

export async function GET(request: Request) {
  pruneRateLimitBuckets(Date.now());
  const rl = isRateLimited(request);
  if (rl.limited) {
    return Response.json(
      { error: "Too many preview requests. Please try again later." },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(rl.retryAfterSec),
        },
      },
    );
  }

  const reqUrl = new URL(request.url);
  const rawTarget = reqUrl.searchParams.get("url")?.trim() ?? "";
  if (rawTarget.length > MAX_URL_LENGTH) {
    return Response.json({ error: "URL is too long." }, { status: 400 });
  }
  let target = parseSafePublicUrl(rawTarget);
  if (!target) {
    return Response.json({ error: "Invalid or unsupported URL." }, { status: 400 });
  }

  try {
    const yt = parseYouTubeUrl(target.toString());
    if (yt) {
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${yt.videoId}`)}&format=json`;
      try {
        const ytRes = await fetch(oembedUrl, {
          method: "GET",
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
          headers: {
            "User-Agent": "Mozilla/5.0 (compatible; ThreadboardPreview/1.0)",
            Accept: "application/json",
          },
        });
        if (ytRes.ok) {
          const data = (await ytRes.json()) as {
            title?: unknown;
            author_name?: unknown;
            thumbnail_url?: unknown;
          };
          const title =
            typeof data.title === "string" && data.title.trim()
              ? data.title.trim()
              : "YouTube video";
          const author =
            typeof data.author_name === "string" && data.author_name.trim()
              ? data.author_name.trim()
              : "";
          const thumbnail =
            typeof data.thumbnail_url === "string"
              ? resolveSafeHttpUrl(data.thumbnail_url, yt.watchUrl) || yt.thumbnailUrl
              : yt.thumbnailUrl;
          return Response.json(
            {
              url: target.toString(),
              title: title.slice(0, 180),
              description: author.slice(0, 320),
              siteName: "YouTube",
              image: thumbnail,
              favicon: "https://www.youtube.com/favicon.ico",
            } satisfies PreviewPayload,
            {
              status: 200,
              headers: {
                "Cache-Control":
                  "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
              },
            },
          );
        }
      } catch {
        // Fall through to standard deterministic YouTube metadata
      }
      return Response.json(
        {
          url: target.toString(),
          title: "YouTube video",
          description: "",
          siteName: "YouTube",
          image: yt.thumbnailUrl,
          favicon: "https://www.youtube.com/favicon.ico",
        } satisfies PreviewPayload,
        {
          status: 200,
          headers: {
            "Cache-Control": "public, max-age=1800, stale-while-revalidate=86400",
          },
        },
      );
    }

    let response: Response | null = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!(await assertPublicHost(target))) {
        return Response.json({ error: "URL host is not permitted." }, { status: 403 });
      }

      const res = await fetch(target.toString(), {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; ThreadboardPreview/1.0)",
          Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
          "Accept-Language": "en-US,en;q=0.9",
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        void res.body?.cancel().catch(() => {});
        if (!location || hop === MAX_REDIRECTS) {
          return fallbackResponse(target.toString());
        }
        const nextUrl = parseSafePublicUrl(new URL(location, target).toString());
        if (!nextUrl) {
          return fallbackResponse(target.toString());
        }
        target = nextUrl;
        continue;
      }

      response = res;
      break;
    }

    if (!response || !response.ok) {
      return fallbackResponse(target.toString());
    }

    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
      void response.body?.cancel().catch(() => {});
      return fallbackResponse(target.toString());
    }

    const html = await readHeadLimitedHtml(response);
    const finalUrl = target.toString();
    const payload = parseMetadataFromHtml(html, finalUrl);

    const mapsInfo = parseGoogleMapsUrl(finalUrl);
    if (mapsInfo) {
      const cleanOgTitle = payload.title.replace(/\s*[-·]\s*Google Maps\s*$/i, "").trim();
      const isGenericTitle =
        !cleanOgTitle ||
        cleanOgTitle.toLowerCase() === "google maps" ||
        cleanOgTitle.toLowerCase() === "before you continue";
      const coords = formatCoordinates(mapsInfo.lat, mapsInfo.lng);
      return Response.json(
        {
          url: finalUrl,
          title: (!isGenericTitle ? cleanOgTitle : mapsInfo.label || "Google Maps").slice(0, 180),
          description: (
            coords ||
            (payload.description.includes("Find local businesses") ? "" : payload.description)
          ).slice(0, 320),
          siteName: "Google Maps",
          image:
            payload.image && !/\/images\/branding\/|google\.com\/logos\//i.test(payload.image)
              ? payload.image
              : "",
          favicon: "https://www.google.com/favicon.ico",
        } satisfies PreviewPayload,
        {
          status: 200,
          headers: {
            "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
          },
        },
      );
    }

    return Response.json(payload, {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
      },
    });
  } catch {
    return fallbackResponse(target.toString());
  }
}
