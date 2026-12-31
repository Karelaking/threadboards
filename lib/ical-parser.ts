import {
  addDaysToYmd,
  formatCalendarYmd,
  type ModusCalendarColor,
  type ModusCalendarEvent,
} from "@/lib/modus-calendar";

export interface ExternalCalendarEvent extends ModusCalendarEvent {
  external: true;
  sourceId: string;
  sourceName: string;
  sourceProvider: "google" | "icloud" | "outlook" | "other";
  location?: string;
}

interface ParsedDateValue {
  date: Date;
  allDay: boolean;
  ymd: string;
  hm: string;
  /** Original raw date token preserved for local-floating math. */
  floating: boolean;
}

interface RawVEvent {
  uid: string;
  summary: string;
  description?: string;
  location?: string;
  status?: string;
  dtStart?: { params: Record<string, string>; value: string };
  dtEnd?: { params: Record<string, string>; value: string };
  duration?: string;
  rrule?: string;
  exdates: string[];
  recurrenceId?: string;
}

const WEEKDAY_MAP: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

const MAX_OCCURRENCES_PER_EVENT = 250;
const MAX_TOTAL_EVENTS = 1500;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatLocalHm(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function unescapeIcalText(raw: string): string {
  return raw
    .replace(/\\n|\\N/g, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

/**
 * Unfolds RFC 5545 folded lines (CRLF/LF followed by a single space or tab).
 */
function unfoldIcalLines(icsText: string): string[] {
  const normalized = icsText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rawLines = normalized.split("\n");
  const unfolded: string[] = [];

  for (const line of rawLines) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += line.slice(1);
    } else if (line.length > 0) {
      unfolded.push(line);
    }
  }
  return unfolded;
}

function parseContentLine(
  line: string,
): { name: string; params: Record<string, string>; value: string } | null {
  const colonIdx = line.indexOf(":");
  if (colonIdx <= 0) return null;
  const header = line.slice(0, colonIdx);
  const value = line.slice(colonIdx + 1);
  const parts = header.split(";");
  const name = parts[0].trim().toUpperCase();
  const params: Record<string, string> = {};
  for (let i = 1; i < parts.length; i++) {
    const eq = parts[i].indexOf("=");
    if (eq > 0) {
      const k = parts[i].slice(0, eq).trim().toUpperCase();
      const v = parts[i]
        .slice(eq + 1)
        .trim()
        .replace(/^"|"$/g, "");
      params[k] = v;
    }
  }
  return { name, params, value };
}

/**
 * Converts a wall-clock datetime expressed in an IANA `TZID` into a JS `Date`
 * representing the true instant (handles DST cleanly via `Intl.DateTimeFormat`).
 */
function zonedWallTimeToDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string,
): Date {
  try {
    const approxUtc = Date.UTC(year, month - 1, day, hour, minute, second);
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    const parts = formatter.formatToParts(new Date(approxUtc));
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? "0");
    const h = get("hour") === 24 ? 0 : get("hour");
    const asTzUtc = Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      h,
      get("minute"),
      get("second"),
    );
    const offsetMs = asTzUtc - approxUtc;
    return new Date(approxUtc - offsetMs);
  } catch {
    // Unknown timezone name (e.g. legacy Windows TZID) — fall back to local wall time.
    return new Date(year, month - 1, day, hour, minute, second);
  }
}

function parseIcalDate(
  rawValue: string,
  params: Record<string, string> = {},
): ParsedDateValue | null {
  const value = rawValue.trim();
  const isDateOnly = params.VALUE?.toUpperCase() === "DATE" || /^\d{8}$/.test(value);

  if (isDateOnly) {
    const m = value.match(/^(\d{4})(\d{2})(\d{2})/);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const date = new Date(y, mo - 1, d, 0, 0, 0, 0);
    return {
      date,
      allDay: true,
      ymd: `${m[1]}-${m[2]}-${m[3]}`,
      hm: "00:00",
      floating: true,
    };
  }

  const m = value.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const h = Number(m[4]);
  const mi = Number(m[5]);
  const s = m[6] ? Number(m[6]) : 0;
  const isUtc = Boolean(m[7]);
  const tzid = params.TZID;

  let date: Date;
  let floating = false;
  if (isUtc) {
    date = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  } else if (tzid) {
    date = zonedWallTimeToDate(y, mo, d, h, mi, s, tzid);
  } else {
    date = new Date(y, mo - 1, d, h, mi, s);
    floating = true;
  }

  return {
    date,
    allDay: false,
    ymd: formatCalendarYmd(date),
    hm: formatLocalHm(date),
    floating,
  };
}

function parseIcalDurationMs(raw?: string): number | null {
  if (!raw) return null;
  const m = raw
    .trim()
    .match(/^(-)?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
  if (!m) return null;
  const sign = m[1] ? -1 : 1;
  const weeks = Number(m[2] ?? 0);
  const days = Number(m[3] ?? 0);
  const hours = Number(m[4] ?? 0);
  const minutes = Number(m[5] ?? 0);
  const seconds = Number(m[6] ?? 0);
  return sign * (((weeks * 7 + days) * 24 + hours) * 3600 + minutes * 60 + seconds) * 1000;
}

function parseRrule(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of raw.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) {
      out[part.slice(0, eq).trim().toUpperCase()] = part.slice(eq + 1).trim();
    }
  }
  return out;
}

function expandOccurrences(
  start: ParsedDateValue,
  rruleRaw: string | undefined,
  exdateKeys: Set<string>,
  windowStart: Date,
  windowEnd: Date,
): Date[] {
  if (!rruleRaw) {
    if (start.date > windowEnd) return [];
    return [start.date];
  }

  const rule = parseRrule(rruleRaw);
  const freq = rule.FREQ?.toUpperCase();
  const interval = Math.max(1, Number.parseInt(rule.INTERVAL ?? "1", 10) || 1);
  const countLimit = rule.COUNT ? Math.max(1, Number.parseInt(rule.COUNT, 10) || 0) : Infinity;
  const untilParsed = rule.UNTIL ? parseIcalDate(rule.UNTIL) : null;
  const untilMs = untilParsed
    ? untilParsed.allDay
      ? untilParsed.date.getTime() + 86_400_000 - 1
      : untilParsed.date.getTime()
    : Infinity;

  const byDayTokens = rule.BYDAY
    ? rule.BYDAY.split(",")
        .map((tok) => tok.trim().toUpperCase())
        .map((tok) => WEEKDAY_MAP[tok.slice(-2)])
        .filter((n): n is number => n !== undefined)
    : [];

  const results: Date[] = [];
  const capMs = Math.min(windowEnd.getTime(), untilMs);
  let totalGenerated = 0;

  const pushIfValid = (dt: Date): boolean => {
    const ms = dt.getTime();
    if (ms > untilMs) return false;
    if (totalGenerated >= countLimit) return false;
    totalGenerated += 1;
    const key = start.allDay
      ? formatCalendarYmd(dt)
      : `${formatCalendarYmd(dt)}T${formatLocalHm(dt)}`;
    if (ms >= windowStart.getTime() && ms <= capMs && !exdateKeys.has(key)) {
      results.push(dt);
    }
    return ms <= capMs && results.length < MAX_OCCURRENCES_PER_EVENT;
  };

  if (freq === "DAILY") {
    for (let step = 0; step < 800; step++) {
      const next = new Date(start.date);
      next.setDate(next.getDate() + step * interval);
      if (
        next.getTime() > capMs ||
        totalGenerated >= countLimit ||
        results.length >= MAX_OCCURRENCES_PER_EVENT
      )
        break;
      pushIfValid(next);
    }
    return results;
  }

  if (freq === "WEEKLY") {
    const targetDays =
      byDayTokens.length > 0 ? byDayTokens.sort((a, b) => a - b) : [start.date.getDay()];
    const weekAnchor = new Date(start.date);
    weekAnchor.setDate(weekAnchor.getDate() - weekAnchor.getDay());

    for (let w = 0; w < 200; w++) {
      const weekStart = new Date(weekAnchor);
      weekStart.setDate(weekStart.getDate() + w * interval * 7);
      if (
        weekStart.getTime() > capMs ||
        totalGenerated >= countLimit ||
        results.length >= MAX_OCCURRENCES_PER_EVENT
      )
        break;
      for (const dow of targetDays) {
        const next = new Date(weekStart);
        next.setDate(weekStart.getDate() + dow);
        next.setHours(start.date.getHours(), start.date.getMinutes(), start.date.getSeconds(), 0);
        if (next.getTime() < start.date.getTime()) continue;
        if (
          next.getTime() > capMs ||
          totalGenerated >= countLimit ||
          results.length >= MAX_OCCURRENCES_PER_EVENT
        )
          break;
        pushIfValid(next);
      }
    }
    return results;
  }

  if (freq === "MONTHLY") {
    for (let step = 0; step < 60; step++) {
      const next = new Date(start.date);
      const origDay = start.date.getDate();
      next.setDate(1);
      next.setMonth(start.date.getMonth() + step * interval);
      const daysInMonth = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
      if (origDay > daysInMonth) continue;
      next.setDate(origDay);
      if (
        next.getTime() > capMs ||
        totalGenerated >= countLimit ||
        results.length >= MAX_OCCURRENCES_PER_EVENT
      )
        break;
      pushIfValid(next);
    }
    return results;
  }

  if (freq === "YEARLY") {
    for (let step = 0; step < 10; step++) {
      const next = new Date(start.date);
      next.setFullYear(start.date.getFullYear() + step * interval);
      if (
        next.getTime() > capMs ||
        totalGenerated >= countLimit ||
        results.length >= MAX_OCCURRENCES_PER_EVENT
      )
        break;
      pushIfValid(next);
    }
    return results;
  }

  return [start.date];
}

function stableHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/**
 * Parses an RFC 5545 `.ics` calendar feed into read-only `ExternalCalendarEvent` items
 * within a rolling window (`-6 months` to `+18 months` by default).
 */
export function parseIcalFeed(
  icsText: string,
  meta: {
    sourceId: string;
    sourceName: string;
    sourceProvider: "google" | "icloud" | "outlook" | "other";
    color: ModusCalendarColor;
  },
  options?: { now?: Date },
): { calendarName: string | null; events: ExternalCalendarEvent[] } {
  const lines = unfoldIcalLines(icsText);
  let calendarName: string | null = null;
  let current: RawVEvent | null = null;
  const rawEvents: RawVEvent[] = [];

  for (const line of lines) {
    const upper = line.toUpperCase();
    if (upper === "BEGIN:VEVENT") {
      current = { uid: "", summary: "Untitled", exdates: [] };
      continue;
    }
    if (upper === "END:VEVENT") {
      if (current) {
        rawEvents.push(current);
        current = null;
      }
      continue;
    }

    const parsed = parseContentLine(line);
    if (!parsed) continue;

    if (!current) {
      if (parsed.name === "X-WR-CALNAME" && parsed.value.trim()) {
        calendarName = unescapeIcalText(parsed.value);
      }
      continue;
    }

    switch (parsed.name) {
      case "UID":
        current.uid = parsed.value.trim();
        break;
      case "SUMMARY":
        current.summary = unescapeIcalText(parsed.value) || "Untitled";
        break;
      case "DESCRIPTION":
        current.description = unescapeIcalText(parsed.value);
        break;
      case "LOCATION":
        current.location = unescapeIcalText(parsed.value);
        break;
      case "STATUS":
        current.status = parsed.value.trim().toUpperCase();
        break;
      case "DTSTART":
        current.dtStart = { params: parsed.params, value: parsed.value };
        break;
      case "DTEND":
        current.dtEnd = { params: parsed.params, value: parsed.value };
        break;
      case "DURATION":
        current.duration = parsed.value.trim();
        break;
      case "RRULE":
        current.rrule = parsed.value.trim();
        break;
      case "EXDATE":
        for (const item of parsed.value.split(",")) {
          const dt = parseIcalDate(item, parsed.params);
          if (dt) {
            current.exdates.push(dt.allDay ? dt.ymd : `${dt.ymd}T${dt.hm}`);
          }
        }
        break;
      case "RECURRENCE-ID":
        current.recurrenceId = parsed.value.trim();
        break;
      default:
        break;
    }
  }

  const now = options?.now ?? new Date();
  const windowStart = new Date(now);
  windowStart.setMonth(windowStart.getMonth() - 6);
  const windowEnd = new Date(now);
  windowEnd.setMonth(windowEnd.getMonth() + 18);

  const events: ExternalCalendarEvent[] = [];

  for (const raw of rawEvents) {
    if (events.length >= MAX_TOTAL_EVENTS) break;
    if (raw.status === "CANCELLED" || !raw.dtStart) continue;

    const startParsed = parseIcalDate(raw.dtStart.value, raw.dtStart.params);
    if (!startParsed) continue;

    let durationMs = 0;
    if (raw.dtEnd) {
      const endParsed = parseIcalDate(raw.dtEnd.value, raw.dtEnd.params);
      if (endParsed) {
        durationMs = Math.max(0, endParsed.date.getTime() - startParsed.date.getTime());
      }
    } else if (raw.duration) {
      durationMs = Math.max(0, parseIcalDurationMs(raw.duration) ?? 0);
    } else if (startParsed.allDay) {
      durationMs = 86_400_000;
    }

    const exdateSet = new Set(raw.exdates);
    const occurrences = expandOccurrences(
      startParsed,
      raw.rrule,
      exdateSet,
      windowStart,
      windowEnd,
    );

    const baseKey = raw.uid || `${raw.summary}|${raw.dtStart.value}`;
    for (const occStart of occurrences) {
      if (events.length >= MAX_TOTAL_EVENTS) break;
      const occEnd = new Date(occStart.getTime() + durationMs);
      if (occEnd < windowStart) continue;

      let startStr: string;
      let endStr: string | undefined;
      if (startParsed.allDay) {
        startStr = formatCalendarYmd(occStart);
        // RFC 5545 all-day DTEND is exclusive; convert to Threadboard inclusive date.
        const spanDays = Math.max(1, Math.round(durationMs / 86_400_000));
        if (spanDays > 1) {
          endStr = addDaysToYmd(startStr, spanDays - 1);
        }
      } else {
        startStr = `${formatCalendarYmd(occStart)}T${formatLocalHm(occStart)}`;
        if (durationMs > 0) {
          const candidateEnd = `${formatCalendarYmd(occEnd)}T${formatLocalHm(occEnd)}`;
          if (candidateEnd > startStr) {
            endStr = candidateEnd;
          }
        }
      }

      const id = `ext_${stableHash(`${meta.sourceId}|${baseKey}|${startStr}`)}`;
      events.push({
        id,
        title: raw.summary.slice(0, 180),
        start: startStr,
        ...(endStr ? { end: endStr } : {}),
        allDay: startParsed.allDay,
        color: meta.color,
        ...(raw.description ? { notes: raw.description.slice(0, 2000) } : {}),
        ...(raw.location ? { location: raw.location.slice(0, 280) } : {}),
        external: true,
        sourceId: meta.sourceId,
        sourceName: meta.sourceName,
        sourceProvider: meta.sourceProvider,
      });
    }
  }

  return { calendarName, events };
}
