import { lookup } from "node:dns/promises";
import net from "node:net";

const MAX_ICS_BYTES = 10 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;

function normalizeFeedUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  const normalized = trimmed.replace(/^webcals?:\/\//i, "https://");
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function isPrivateIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return true;
    const [a, b] = parts;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  if (version === 6) {
    const lower = ip.toLowerCase();
    return (
      lower === "::" ||
      lower === "::1" ||
      lower.startsWith("fc") ||
      lower.startsWith("fd") ||
      lower.startsWith("fe8") ||
      lower.startsWith("fe9") ||
      lower.startsWith("fea") ||
      lower.startsWith("feb")
    );
  }
  return true;
}

async function isSafePublicUrl(raw: string): Promise<boolean> {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
      return false;
    }
    if (net.isIP(host) !== 0) {
      return !isPrivateIp(host);
    }
    const records = await lookup(host, { all: true });
    if (records.length === 0) return false;
    return records.every((rec) => !isPrivateIp(rec.address));
  } catch {
    return false;
  }
}

/**
 * SSRF-guarded web proxy for external `.ics` calendar feeds when running outside Tauri.
 * Desktop builds bypass this route and fetch natively in Rust (`fetch_ical_feed`).
 */
export async function GET(request: Request) {
  const reqUrl = new URL(request.url);
  const rawFeed = reqUrl.searchParams.get("url") ?? "";
  let currentUrl = normalizeFeedUrl(rawFeed);
  if (!currentUrl) {
    return Response.json(
      { error: "Provide a valid https:// or webcal:// calendar URL." },
      { status: 400 },
    );
  }

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const safe = await isSafePublicUrl(currentUrl);
    if (!safe) {
      return Response.json(
        { error: "Local or private network calendar URLs are not allowed." },
        { status: 400 },
      );
    }

    try {
      const res = await fetch(currentUrl, {
        redirect: "manual",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          Accept: "text/calendar, text/plain;q=0.9, */*;q=0.5",
          "User-Agent": "Threadboard-CalendarSync/1.0",
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        if (!location || hop === MAX_REDIRECTS) {
          return Response.json({ error: "Too many redirects." }, { status: 502 });
        }
        const resolved = new URL(location, currentUrl).toString();
        const normalizedNext = normalizeFeedUrl(resolved);
        if (!normalizedNext) {
          return Response.json({ error: "Blocked unsafe redirect." }, { status: 400 });
        }
        currentUrl = normalizedNext;
        continue;
      }

      if (!res.ok) {
        return Response.json(
          { error: `Calendar server returned HTTP ${res.status}.` },
          { status: 502 },
        );
      }

      const lenHeader = Number(res.headers.get("content-length") ?? "0");
      if (Number.isFinite(lenHeader) && lenHeader > MAX_ICS_BYTES) {
        return Response.json({ error: "Calendar feed exceeds 10 MB limit." }, { status: 413 });
      }

      const buf = await res.arrayBuffer();
      if (buf.byteLength > MAX_ICS_BYTES) {
        return Response.json({ error: "Calendar feed exceeds 10 MB limit." }, { status: 413 });
      }

      const text = new TextDecoder("utf-8", { fatal: false }).decode(buf);
      if (!text.includes("BEGIN:VCALENDAR")) {
        return Response.json(
          { error: "This link did not return a valid .ics calendar file." },
          { status: 422 },
        );
      }

      return new Response(text, {
        status: 200,
        headers: {
          "Content-Type": "text/calendar; charset=utf-8",
          "Cache-Control": "private, max-age=120",
        },
      });
    } catch {
      return Response.json(
        { error: "Could not reach the calendar server. Please try again." },
        { status: 502 },
      );
    }
  }

  return Response.json({ error: "Too many redirects." }, { status: 502 });
}
