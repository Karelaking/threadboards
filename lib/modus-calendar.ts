import { safeJsonParseObject } from "@/lib/utils";

export type ModusCalendarView =
  | "dayGridMonth"
  | "timeGridWeek"
  | "timeGridDay"
  | "listWeek"
  | "multiMonthYear";

export type ModusCalendarColor =
  | "purple"
  | "blue"
  | "green"
  | "orange"
  | "pink"
  | "red"
  | "gray";

export interface ModusCalendarEvent {
  id: string;
  title: string;
  /** `YYYY-MM-DD` for all-day events or `YYYY-MM-DDTHH:mm` for timed events. */
  start: string;
  /** Inclusive `YYYY-MM-DD` for all-day events or `YYYY-MM-DDTHH:mm` for timed events. */
  end?: string;
  allDay: boolean;
  color: ModusCalendarColor;
  notes?: string;
}

export interface ModusCalendarDoc {
  version: 1;
  title: string;
  description: string;
  defaultView: ModusCalendarView;
  events: ModusCalendarEvent[];
}

export const MODUS_CALENDAR_VIEW_OPTIONS: Array<{ value: ModusCalendarView; label: string }> = [
  { value: "dayGridMonth", label: "Month" },
  { value: "timeGridWeek", label: "Week" },
  { value: "timeGridDay", label: "Day" },
  { value: "listWeek", label: "Agenda" },
  { value: "multiMonthYear", label: "Year" },
];

export const MODUS_CALENDAR_COLOR_OPTIONS: Array<{
  value: ModusCalendarColor;
  label: string;
  bg: string;
  fg: string;
  dot: string;
}> = [
  {
    value: "purple",
    label: "Purple",
    bg: "var(--brand-purple-soft)",
    fg: "var(--brand-purple)",
    dot: "var(--brand-purple)",
  },
  {
    value: "blue",
    label: "Blue",
    bg: "color-mix(in oklab, var(--notion-t-blue) 14%, transparent)",
    fg: "var(--notion-t-blue)",
    dot: "var(--notion-t-blue)",
  },
  {
    value: "green",
    label: "Green",
    bg: "color-mix(in oklab, var(--notion-t-green) 14%, transparent)",
    fg: "var(--notion-t-green)",
    dot: "var(--notion-t-green)",
  },
  {
    value: "orange",
    label: "Orange",
    bg: "color-mix(in oklab, var(--notion-t-orange) 14%, transparent)",
    fg: "var(--notion-t-orange)",
    dot: "var(--notion-t-orange)",
  },
  {
    value: "pink",
    label: "Pink",
    bg: "color-mix(in oklab, var(--notion-t-pink) 14%, transparent)",
    fg: "var(--notion-t-pink)",
    dot: "var(--notion-t-pink)",
  },
  {
    value: "red",
    label: "Red",
    bg: "color-mix(in oklab, var(--notion-t-red) 14%, transparent)",
    fg: "var(--notion-t-red)",
    dot: "var(--notion-t-red)",
  },
  {
    value: "gray",
    label: "Gray",
    bg: "color-mix(in oklab, var(--notion-t-gray) 15%, transparent)",
    fg: "var(--notion-t-gray)",
    dot: "var(--notion-t-gray)",
  },
];

const VALID_VIEWS = new Set<ModusCalendarView>(MODUS_CALENDAR_VIEW_OPTIONS.map((o) => o.value));
const VALID_COLORS = new Set<ModusCalendarColor>(MODUS_CALENDAR_COLOR_OPTIONS.map((o) => o.value));
const COLOR_LOOKUP = new Map(MODUS_CALENDAR_COLOR_OPTIONS.map((o) => [o.value, o]));
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const YMD_HM_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

export function getCalendarColorTokens(color: ModusCalendarColor) {
  return COLOR_LOOKUP.get(color) ?? MODUS_CALENDAR_COLOR_OPTIONS[0];
}

export function formatCalendarYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysToYmd(ymd: string, delta: number): string {
  const parts = ymd.slice(0, 10).split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return formatCalendarYmd(new Date());
  }
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  dt.setDate(dt.getDate() + delta);
  return formatCalendarYmd(dt);
}

export function createCalendarEventId(): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `ev_${Date.now().toString(36)}_${rand}`;
}

export function getOrderedCalendarViews(defaultView: ModusCalendarView): ModusCalendarView[] {
  const all = MODUS_CALENDAR_VIEW_OPTIONS.map((o) => o.value);
  return [defaultView, ...all.filter((v) => v !== defaultView)];
}

export function createDefaultCalendarDoc(
  defaultView: ModusCalendarView = "dayGridMonth",
): ModusCalendarDoc {
  return {
    version: 1,
    title: "Calendar",
    description: "",
    defaultView,
    events: [],
  };
}

function normalizeDateToken(raw: unknown, allDay: boolean): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (allDay) {
    const day = trimmed.slice(0, 10);
    return YMD_RE.test(day) ? day : null;
  }
  if (YMD_HM_RE.test(trimmed)) {
    return trimmed.slice(0, 16);
  }
  const day = trimmed.slice(0, 10);
  return YMD_RE.test(day) ? `${day}T09:00` : null;
}

export function normalizeCalendarEvent(raw: unknown, fallbackIndex = 0): ModusCalendarEvent | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const rawStart = typeof obj.start === "string" ? obj.start.trim() : "";
  const inferredAllDay = !YMD_HM_RE.test(rawStart);
  const allDay = typeof obj.allDay === "boolean" ? obj.allDay : inferredAllDay;
  const start = normalizeDateToken(rawStart, allDay);
  if (!start) return null;

  const rawEnd = normalizeDateToken(obj.end, allDay);
  const end = rawEnd && rawEnd >= start ? rawEnd : undefined;
  const title =
    typeof obj.title === "string" && obj.title.trim() ? obj.title.trim().slice(0, 180) : "Untitled";
  const color: ModusCalendarColor =
    typeof obj.color === "string" && VALID_COLORS.has(obj.color as ModusCalendarColor)
      ? (obj.color as ModusCalendarColor)
      : "purple";
  const id =
    typeof obj.id === "string" && obj.id.trim()
      ? obj.id.trim().slice(0, 64)
      : `ev_${fallbackIndex + 1}`;
  const notes =
    typeof obj.notes === "string" && obj.notes.trim() ? obj.notes.trim().slice(0, 2000) : undefined;

  return {
    id,
    title,
    start,
    ...(end ? { end } : {}),
    allDay,
    color,
    ...(notes ? { notes } : {}),
  };
}

export function normalizeCalendarDoc(
  raw: unknown,
  fallbackView: ModusCalendarView = "dayGridMonth",
): ModusCalendarDoc {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return createDefaultCalendarDoc(fallbackView);
  }
  const obj = raw as Record<string, unknown>;
  const title =
    typeof obj.title === "string" ? obj.title.trim().slice(0, 120) || "Calendar" : "Calendar";
  const description = typeof obj.description === "string" ? obj.description.trim().slice(0, 280) : "";
  const defaultView: ModusCalendarView =
    typeof obj.defaultView === "string" && VALID_VIEWS.has(obj.defaultView as ModusCalendarView)
      ? (obj.defaultView as ModusCalendarView)
      : fallbackView;

  const events: ModusCalendarEvent[] = [];
  if (Array.isArray(obj.events)) {
    const seen = new Set<string>();
    obj.events.slice(0, 2000).forEach((entry, idx) => {
      const normalized = normalizeCalendarEvent(entry, idx);
      if (!normalized) return;
      let id = normalized.id;
      let suffix = 2;
      while (seen.has(id)) {
        id = `${normalized.id}_${suffix}`;
        suffix += 1;
      }
      seen.add(id);
      events.push(id === normalized.id ? normalized : { ...normalized, id });
    });
  }

  return {
    version: 1,
    title,
    description,
    defaultView,
    events,
  };
}

export function parseCalendarJson(
  raw: string,
  fallbackView: ModusCalendarView = "dayGridMonth",
): ModusCalendarDoc {
  if (!raw || !raw.trim()) {
    return createDefaultCalendarDoc(fallbackView);
  }
  const parsed = safeJsonParseObject(raw);
  return normalizeCalendarDoc(parsed, fallbackView);
}

export function serializeCalendarJson(doc: ModusCalendarDoc): string {
  return JSON.stringify(normalizeCalendarDoc(doc, doc.defaultView), null, 2);
}

export function toFullCalendarEvent(ev: ModusCalendarEvent) {
  const palette = getCalendarColorTokens(ev.color);
  const borderColor = `color-mix(in oklab, ${palette.fg} 28%, transparent)`;
  if (ev.allDay) {
    const startDay = ev.start.slice(0, 10);
    const endDay = (ev.end ?? startDay).slice(0, 10);
    return {
      id: ev.id,
      title: ev.title,
      start: startDay,
      end: addDaysToYmd(endDay, 1),
      allDay: true,
      backgroundColor: palette.bg,
      borderColor,
      textColor: palette.fg,
    };
  }
  const startDt = ev.start.slice(0, 16);
  const endDt = ev.end ? ev.end.slice(0, 16) : undefined;
  return {
    id: ev.id,
    title: ev.title,
    start: `${startDt}:00`,
    ...(endDt && endDt > startDt ? { end: `${endDt}:00` } : {}),
    allDay: false,
    backgroundColor: palette.bg,
    borderColor,
    textColor: palette.fg,
  };
}

export function applyCalendarEventDropOrResize(
  ev: ModusCalendarEvent,
  startStr: string,
  endStr: string | undefined,
  allDay: boolean,
): ModusCalendarEvent {
  if (!allDay && startStr.includes("T")) {
    const start = startStr.slice(0, 16);
    const rawEnd = endStr && endStr.includes("T") ? endStr.slice(0, 16) : "";
    return {
      ...ev,
      allDay: false,
      start,
      end: rawEnd && rawEnd > start ? rawEnd : undefined,
    };
  }
  const start = startStr.slice(0, 10);
  const endExcl = endStr ? endStr.slice(0, 10) : "";
  const endIncl = endExcl && endExcl > start ? addDaysToYmd(endExcl, -1) : "";
  return {
    ...ev,
    allDay: true,
    start,
    end: endIncl && endIncl !== start ? endIncl : undefined,
  };
}
