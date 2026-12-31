import { convertFileSrc } from "@tauri-apps/api/core";

import { isStaticAppTarget, isTauriRuntime } from "@/lib/platform";

const DEFAULT_BANNER_CDN_BASE = "https://threadboards.vercel.app";

/**
 * Returns the configured CDN origin used by desktop/mobile builds to fetch full-resolution
 * gallery banners on demand (since Tauri builds ship only the 2.5 MB thumbnails locally).
 */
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
 * Resolves a `/banners/...` cover URL for rendering.
 * - On web builds: returns the local `/banners/...` path unchanged.
 * - On Tauri desktop/mobile builds: returns the local `/banner-thumbs/...` WebP when
 *   `preferThumb` is true (instant & offline for small peeks), or streams the full-res
 *   asset on demand from the configured CDN origin.
 */
export function resolveBannerAssetUrl(source: string, preferThumb = false): string {
  if (!source.startsWith("/banners/")) return source;
  if (!isStaticAppTarget()) return source;
  if (preferThumb) {
    return source.replace(/^\/banners\//, "/banner-thumbs/").replace(/\.[^.?#]+$/, ".webp");
  }
  return `${getBannerCdnBase()}${source}`;
}
