import type { FxDate } from "@/lib/db/formula-types";

const DATE_PART_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/;
export const pad2 = (n: number | string) => String(n).padStart(2, "0");

export function makeFxDate(d: Date, hasTime = false, end: FxDate | null = null): FxDate {
  const out = new Date(d.getTime()) as FxDate;
  out.__fxHasTime = !!hasTime;
  out.__fxEnd = end;
  return out;
}

export function isOkDate(d: unknown): d is Date {
  return d instanceof Date && !Number.isNaN(d.getTime());
}

export function formatDateLocalPart(d: Date, withTime = false): string {
  const base = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  return withTime ? `${base}T${pad2(d.getHours())}:${pad2(d.getMinutes())}` : base;
}

function normSingleDateIso(raw: string): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  if (/Z$|[+-]\d\d:\d\d$/.test(s)) {
    const parsed = new Date(s);
    return Number.isNaN(parsed.getTime()) ? "" : formatDateLocalPart(parsed, true);
  }
  const match = s.match(DATE_PART_RE);
  return match ? match[0] : "";
}

export function splitDateRangeValue(raw: unknown): { start: string; end: string } | null {
  let str = "";
  if (Array.isArray(raw)) {
    str = String(raw[0] ?? "") + (raw[1] ? `/${String(raw[1])}` : "");
  } else if (raw && typeof raw === "object" && !(raw instanceof Date)) {
    const obj = raw as Record<string, unknown>;
    const a = String(obj.start ?? obj.from ?? obj.date ?? "");
    const b = String(obj.end ?? obj.to ?? "");
    str = a + (a && b ? `/${b}` : "");
  } else {
    str = String(raw ?? "");
  }
  const slashIdx = str.indexOf("/");
  const start = normSingleDateIso(slashIdx < 0 ? str : str.slice(0, slashIdx));
  if (!start) return null;
  const end = slashIdx < 0 ? "" : normSingleDateIso(str.slice(slashIdx + 1));
  return end && end < start ? { start: end, end: start } : { start, end };
}

export function parseLooseDate(raw: string): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  let m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[T ](\d{1,2}):(\d{2}))?/);
  if (m) {
    return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}` + (m[4] ? `T${pad2(m[4])}:${m[5]}` : "");
  }
  m = s.match(/^(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일(?:\s+(\d{1,2}):(\d{2}))?/);
  if (m) {
    return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}` + (m[4] ? `T${pad2(m[4])}:${m[5]}` : "");
  }
  if (/[a-z]/i.test(s) && /\d{4}/.test(s)) {
    const parsed = new Date(s);
    if (!Number.isNaN(parsed.getTime())) {
      const hasTime = /\d{1,2}:\d{2}/.test(s);
      return formatDateLocalPart(parsed, hasTime);
    }
  }
  return "";
}

export function parseLooseDateRangeString(raw: string): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  const m = s.match(/^(.+?)\s*(?:→|->|~|–|—|\/(?=\d{4}-\d{2}-\d{2}))\s*(.+)$/);
  if (m) {
    const a = parseLooseDate(m[1]);
    let b = parseLooseDate(m[2]);
    if (a && !b) {
      const hm = m[2].match(/^(\d{1,2}):(\d{2})$/);
      const md = m[2].match(/^(\d{1,2})[./-](\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?$/);
      if (hm) b = `${a.slice(0, 10)}T${pad2(hm[1])}:${hm[2]}`;
      else if (md)
        b =
          `${a.slice(0, 4)}-${pad2(md[1])}-${pad2(md[2])}` +
          (md[3] ? `T${pad2(md[3])}:${md[4]}` : "");
    }
    if (a && b) {
      const range = splitDateRangeValue(`${a}/${b}`);
      return range ? range.start + (range.end ? `/${range.end}` : "") : "";
    }
  }
  const single = parseLooseDate(s);
  const range = splitDateRangeValue(single);
  return range ? range.start + (range.end ? `/${range.end}` : "") : "";
}

function parseLocalFxDatePart(isoPart: string): FxDate | null {
  const m = isoPart.match(DATE_PART_RE);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
  return makeFxDate(d, !!m[4]);
}

export function fxDateFromValue(raw: unknown): FxDate | null {
  if (raw instanceof Date) {
    if (!isOkDate(raw)) return null;
    const fx = raw as FxDate;
    return makeFxDate(
      raw,
      fx.__fxHasTime ?? (raw.getHours() !== 0 || raw.getMinutes() !== 0),
      fx.__fxEnd ?? null,
    );
  }
  const r = splitDateRangeValue(raw);
  if (!r) return null;
  const start = parseLocalFxDatePart(r.start);
  if (!start) return null;
  start.__fxEnd = r.end ? parseLocalFxDatePart(r.end) : null;
  return start;
}
