import { lookup } from "node:dns/promises";
import net from "node:net";

export const MAX_HTML_BYTES = 128 * 1024;
export const MAX_REDIRECTS = 3;
export const FETCH_TIMEOUT_MS = 4500;
export const MAX_URL_LENGTH = 2048;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 30;

export interface PreviewPayload {
  url: string;
  title: string;
  description: string;
  siteName: string;
  image: string;
  favicon: string;
}

const HTML_ENTITY_MAP: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

type RateLimitBucket = { count: number; resetAt: number };
const rateLimitBuckets = new Map<string, RateLimitBucket>();

function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 128);
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 128);
  return "unknown";
}

export function isRateLimited(request: Request): { limited: boolean; retryAfterSec: number } {
  const now = Date.now();
  const ip = getClientIp(request);
  const existing = rateLimitBuckets.get(ip);
  if (!existing || existing.resetAt <= now) {
    rateLimitBuckets.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { limited: false, retryAfterSec: 0 };
  }
  existing.count += 1;
  if (existing.count > RATE_LIMIT_MAX_REQUESTS) {
    return {
      limited: true,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }
  return { limited: false, retryAfterSec: 0 };
}

const MAX_RATE_LIMIT_BUCKETS = 2000;

export function pruneRateLimitBuckets(now: number) {
  if (rateLimitBuckets.size < 500) return;
  for (const [key, bucket] of rateLimitBuckets) {
    if (bucket.resetAt <= now) rateLimitBuckets.delete(key);
  }
  while (rateLimitBuckets.size > MAX_RATE_LIMIT_BUCKETS) {
    const oldestKey = rateLimitBuckets.keys().next().value;
    if (oldestKey === undefined) break;
    rateLimitBuckets.delete(oldestKey);
  }
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    })
    .replace(/&([a-z]+);/gi, (full, name) => HTML_ENTITY_MAP[name.toLowerCase()] ?? full);
}

export function isPrivateIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true;
    // Carrier-grade / benchmark / documentation ranges are not private for SSRF in the same way,
    // but we still block obvious non-public ranges above. Public routable IPs are allowed.
    return false;
  }

  if (version === 6) {
    const normalized = ip.toLowerCase();
    if (normalized === "::" || normalized === "::1") return true;
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // fc00::/7
    if (normalized.startsWith("fe8") || normalized.startsWith("fe9")) return true; // fe80::/10
    if (normalized.startsWith("fea") || normalized.startsWith("feb")) return true; // fe80::/10
    if (normalized.startsWith("ff")) return true; // multicast
    if (normalized.startsWith("2001:db8")) return true; // documentation
    const mappedMatch = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mappedMatch) return isPrivateIp(mappedMatch[1]);
    // Also decode hex IPv4-mapped IPv6 addresses (e.g. ::ffff:7f00:1 -> 127.0.0.1, ::ffff:a9fe:a9fe -> 169.254.169.254)
    const hexMappedMatch = normalized.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMappedMatch) {
      const hi = Number.parseInt(hexMappedMatch[1], 16);
      const lo = Number.parseInt(hexMappedMatch[2], 16);
      const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isPrivateIp(ipv4);
    }
    return false;
  }

  return true;
}

export function parseSafePublicUrl(raw: string): URL | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== "80" && parsed.port !== "443") return null;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host.endsWith(".home.arpa")
    ) {
      return null;
    }
    // Block obvious non-public hostnames that may resolve unexpectedly.
    if (!host.includes(".") && net.isIP(host) === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function assertPublicHost(parsed: URL): Promise<boolean> {
  const host = parsed.hostname;
  if (net.isIP(host)) {
    return !isPrivateIp(host);
  }
  try {
    const records = await lookup(host, { all: true, verbatim: true });
    if (records.length === 0) return false;
    return records.every((rec) => !isPrivateIp(rec.address));
  } catch {
    return false;
  }
}

function extractAttr(tag: string, attrName: string): string {
  const re = new RegExp(
    `\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + "`" + `]+))`,
    "i",
  );
  const match = tag.match(re);
  const raw = match?.[1] ?? match?.[2] ?? match?.[3] ?? "";
  return decodeHtmlEntities(raw).replace(/\s+/g, " ").trim();
}

export function resolveSafeHttpUrl(raw: string, baseUrl: string): string {
  if (!raw) return "";
  try {
    const resolved = new URL(raw, baseUrl);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") return "";
    if (resolved.username || resolved.password) return "";
    return resolved.toString();
  } catch {
    return "";
  }
}

export function parseMetadataFromHtml(html: string, finalUrl: string): PreviewPayload {
  const host = (() => {
    try {
      return new URL(finalUrl).hostname.replace(/^www\./i, "");
    } catch {
      return finalUrl;
    }
  })();

  const metaValues = new Map<string, string>();
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0];
    const key = (extractAttr(tag, "property") || extractAttr(tag, "name")).toLowerCase();
    if (!key || metaValues.has(key)) continue;
    const content = extractAttr(tag, "content");
    if (content) metaValues.set(key, content);
  }

  let pageTitle = "";
  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch?.[1]) {
    pageTitle = decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, " ").trim();
  }

  let favicon = "";
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0];
    const rel = extractAttr(tag, "rel").toLowerCase();
    if (!rel.includes("icon")) continue;
    const href = extractAttr(tag, "href");
    if (href) {
      favicon = resolveSafeHttpUrl(href, finalUrl);
      if (favicon) break;
    }
  }
  if (!favicon) {
    favicon = resolveSafeHttpUrl("/favicon.ico", finalUrl);
  }

  const title = (
    metaValues.get("og:title") ||
    metaValues.get("twitter:title") ||
    pageTitle ||
    host
  ).slice(0, 180);

  const description = (
    metaValues.get("og:description") ||
    metaValues.get("twitter:description") ||
    metaValues.get("description") ||
    ""
  ).slice(0, 320);

  const siteName = (metaValues.get("og:site_name") || host).slice(0, 80);

  const rawImage = metaValues.get("og:image") || metaValues.get("twitter:image") || "";
  const image = resolveSafeHttpUrl(rawImage, finalUrl);

  return { url: finalUrl, title, description, siteName, image, favicon };
}

export async function readHeadLimitedHtml(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let totalBytes = 0;
  let html = "";
  try {
    while (totalBytes < MAX_HTML_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      html += decoder.decode(value, { stream: true });
      if (/<\/head>/i.test(html)) break;
    }
    html += decoder.decode();
  } finally {
    void reader.cancel().catch(() => {});
  }
  return html;
}

export function fallbackResponse(url: string, status = 200): Response {
  const host = (() => {
    try {
      return new URL(url).hostname.replace(/^www\./i, "");
    } catch {
      return url;
    }
  })();
  return Response.json(
    {
      url,
      title: host || "Bookmark",
      description: "",
      siteName: host,
      image: "",
      favicon: "",
    } satisfies PreviewPayload,
    {
      status,
      headers: {
        "Cache-Control": "public, max-age=300, stale-while-revalidate=3600",
      },
    },
  );
}
