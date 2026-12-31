import { convertFileSrc, invoke } from "@tauri-apps/api/core";

import { isStaticAppTarget, isTauriRuntime } from "@/lib/platform";

/**
 * Global free CDN mirror of `public/banners/` in the repository so desktop/mobile
 * installers ship only the 2.5 MB WebP thumbnails and never depend on website uptime.
 * Override via `NEXT_PUBLIC_BANNER_BASE_URL` (e.g. a custom CDN or R2 bucket).
 */
const DEFAULT_BANNER_CDN_BASE =
  "https://cdn.jsdelivr.net/gh/Karelaking/threadboards@main/public";

const RAW_GITHUB_BANNER_BASE =
  "https://raw.githubusercontent.com/Karelaking/threadboards/main/public";

const BANNER_CACHE_NAME = "threadboard-banners-v1";
const MAX_CACHE_BYTES = 25 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 8_000;

/** Session-wide resolved URL cache (0ms hits on repeat renders). */
const memoryBannerCache = new Map<string, string>();
/** Blob object URLs created from Cache API fallback so we don't leak duplicates. */
const objectUrlCache = new Map<string, string>();
/** Deduplicates concurrent downloads for the same banner. */
const inFlightBannerLoads = new Map<string, Promise<string>>();

export function getBannerCdnBase(): string {
  const configured = process.env.NEXT_PUBLIC_BANNER_BASE_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, "");
  }
  return DEFAULT_BANNER_CDN_BASE;
}

/**
 * Converts a local filesystem path into a zero-copy Tauri `asset://` URL for native
 * WebView streaming (images, PDFs, cached banners) without JS base64/IPC serialization.
 */
export function resolveLocalFileSrc(absPath: string): string | null {
  if (!absPath || !isTauriRuntime()) return null;
  try {
    return convertFileSrc(absPath);
  } catch {
    return null;
  }
}

/**
 * Maps a `/banners/...` path to its bundled local WebP thumbnail under `/banner-thumbs/`.
 */
export function toBannerThumbPath(source: string): string {
  return source.replace(/^\/banners\//, "/banner-thumbs/").replace(/\.[^.?#]+$/, ".webp");
}

function extractBannerExtension(source: string): string {
  const clean = source.split(/[?#]/)[0] ?? source;
  const match = clean.match(/\.([a-z0-9]{2,5})$/i);
  return match ? match[1].toLowerCase() : "jpg";
}

/**
 * Synchronous lookup for a banner's immediate display URL:
 * returns the cached full-res URL on web/warm desktop sessions, or the local
 * WebP thumbnail on cold desktop sessions so there is never a blank flash.
 */
export function resolveBannerAssetUrl(source: string, preferThumb = false): string {
  if (!source.startsWith("/banners/")) return source;
  if (!isStaticAppTarget()) return source;
  if (preferThumb) return toBannerThumbPath(source);
  const cached = memoryBannerCache.get(source);
  if (cached) return cached;
  return toBannerThumbPath(source);
}

/**
 * Returns ordered remote CDN URLs for a desktop banner cover:
 * primary CDN → raw GitHub.
 */
export function getBannerRemoteUrls(source: string): string[] {
  if (!source.startsWith("/banners/")) return [];
  const primary = `${getBannerCdnBase()}${source}`;
  const urls = [primary];
  const rawFallback = `${RAW_GITHUB_BANNER_BASE}${source}`;
  if (rawFallback !== primary) {
    urls.push(rawFallback);
  }
  return urls;
}

/**
 * Returns ordered fallback URLs for an `<img>` element when loading a desktop banner cover.
 */
export function getBannerFallbackUrls(source: string): string[] {
  if (!source.startsWith("/banners/") || !isStaticAppTarget()) return [];
  return [toBannerThumbPath(source)];
}

function isValidImageResponse(res: Response): boolean {
  if (!res.ok) return false;
  const contentType = res.headers.get("content-type")?.toLowerCase() ?? "";
  return contentType.startsWith("image/");
}

function rememberObjectUrl(source: string, blob: Blob): string {
  const existing = objectUrlCache.get(source);
  if (existing) {
    memoryBannerCache.set(source, existing);
    return existing;
  }
  const url = URL.createObjectURL(blob);
  objectUrlCache.set(source, url);
  memoryBannerCache.set(source, url);
  return url;
}

async function readFromNativeCache(source: string): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    const ext = extractBannerExtension(source);
    const absPath = await invoke<string | null>("banner_cache_get", {
      key: source,
      ext,
    });
    if (!absPath) return null;
    const assetUrl = resolveLocalFileSrc(absPath);
    if (!assetUrl) return null;
    memoryBannerCache.set(source, assetUrl);
    return assetUrl;
  } catch {
    return null;
  }
}

async function writeToNativeCache(source: string, bytes: Uint8Array): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    const ext = extractBannerExtension(source);
    const absPath = await invoke<string>("banner_cache_put", {
      key: source,
      ext,
      bytes: Array.from(bytes),
    });
    return resolveLocalFileSrc(absPath);
  } catch {
    return null;
  }
}

async function readFromWebCache(source: string): Promise<string | null> {
  if (typeof window === "undefined" || !("caches" in window)) return null;
  try {
    const cache = await window.caches.open(BANNER_CACHE_NAME);
    const match = await cache.match(source);
    if (!match || !isValidImageResponse(match)) return null;
    const blob = await match.blob();
    if (blob.size <= 0 || blob.size > MAX_CACHE_BYTES) {
      await cache.delete(source);
      return null;
    }
    return rememberObjectUrl(source, blob);
  } catch {
    return null;
  }
}

async function writeToWebCache(source: string, bytes: Uint8Array, contentType: string): Promise<void> {
  if (typeof window === "undefined" || !("caches" in window)) return;
  try {
    const cache = await window.caches.open(BANNER_CACHE_NAME);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    await cache.put(
      source,
      new Response(copy, {
        status: 200,
        headers: {
          "Content-Type": contentType || "image/jpeg",
          "Cache-Control": "public, max-age=31536000, immutable",
        },
      }),
    );
  } catch {
    // Non-fatal: quota or private-mode restrictions never surface to users.
  }
}

async function fetchBannerFromNetwork(source: string): Promise<string | null> {
  const urls = getBannerRemoteUrls(source);
  for (const url of urls) {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        cache: "force-cache",
      });
      if (!isValidImageResponse(res)) continue;

      const contentType = res.headers.get("content-type") ?? "image/jpeg";
      const buf = await res.arrayBuffer();
      if (buf.byteLength === 0 || buf.byteLength > MAX_CACHE_BYTES) continue;

      const bytes = new Uint8Array(buf);
      const nativeUrl = await writeToNativeCache(source, bytes);
      void writeToWebCache(source, bytes, contentType);

      if (nativeUrl) {
        memoryBannerCache.set(source, nativeUrl);
        return nativeUrl;
      }

      return rememberObjectUrl(source, new Blob([bytes], { type: contentType }));
    } catch {
      // Try next fallback URL silently.
    } finally {
      globalThis.clearTimeout(timer);
    }
  }
  return null;
}

/**
 * Loads a full-resolution gallery banner once and caches it locally (memory → Tauri native
 * disk cache → Cache API → CDN fetch → raw GitHub → bundled local WebP thumbnail).
 * Never rejects — always resolves to a safe renderable image URL.
 */
export function loadCachedBannerUrl(source: string): Promise<string> {
  if (!source.startsWith("/banners/") || !isStaticAppTarget()) {
    return Promise.resolve(source);
  }

  const memHit = memoryBannerCache.get(source);
  if (memHit) return Promise.resolve(memHit);

  const inFlight = inFlightBannerLoads.get(source);
  if (inFlight) return inFlight;

  const task = (async () => {
    const thumb = toBannerThumbPath(source);
    try {
      const nativeHit = await readFromNativeCache(source);
      if (nativeHit) return nativeHit;

      const webHit = await readFromWebCache(source);
      if (webHit) return webHit;

      const downloaded = await fetchBannerFromNetwork(source);
      if (downloaded) return downloaded;
    } catch {
      // Always degrade silently to the bundled local thumbnail.
    }
    return thumb;
  })().finally(() => {
    inFlightBannerLoads.delete(source);
  });

  inFlightBannerLoads.set(source, task);
  return task;
}

/**
 * Self-healing eviction called if a cached banner fails to decode in an `<img>`.
 * Clears all cache layers silently so the next load re-fetches cleanly.
 */
export async function evictCorruptBannerCache(source: string): Promise<void> {
  if (!source.startsWith("/banners/")) return;

  memoryBannerCache.delete(source);
  const objUrl = objectUrlCache.get(source);
  if (objUrl) {
    try {
      URL.revokeObjectURL(objUrl);
    } catch {
      // Ignore revoke errors.
    }
    objectUrlCache.delete(source);
  }

  if (isTauriRuntime()) {
    try {
      await invoke("banner_cache_delete", {
        key: source,
        ext: extractBannerExtension(source),
      });
    } catch {
      // Non-fatal.
    }
  }

  if (typeof window !== "undefined" && "caches" in window) {
    try {
      const cache = await window.caches.open(BANNER_CACHE_NAME);
      await cache.delete(source);
    } catch {
      // Non-fatal.
    }
  }
}
