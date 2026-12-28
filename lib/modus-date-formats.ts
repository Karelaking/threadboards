import {
  addDays,
  addMonths,
  addWeeks,
  addYears,
  endOfMonth,
  endOfWeek,
  endOfYear,
  startOfMonth,
  startOfWeek,
  startOfYear,
} from "date-fns";

/**
 * Obsidian-compatible date & reminder formats.
 *
 * Covers the date tokens used by Daily Notes / Templater / Dataview (Moment-style),
 * natural-language dates (`@today`, `@tomorrow`, `@next monday`, `@in 3 days`, `eow`),
 * and the line syntax used by the Obsidian Reminder and Tasks plugins.
 */

export interface ObsidianDatePreset {
  id: string;
  label: string;
  format: string;
  hint?: string;
}

export interface ObsidianNaturalDatePreset {
  id: string;
  expression: string;
  label: string;
  aliases: string[];
}

export interface ObsidianReminderPreset {
  id: string;
  label: string;
  hint: string;
  aliases: string[];
  /** Returns the text to insert; includes a trailing space for reminder lines. */
  build: (now: Date) => string;
}

export const OBSIDIAN_DATE_FORMATS: ObsidianDatePreset[] = [
  { id: "iso-date", label: "Daily note", format: "YYYY-MM-DD", hint: "Obsidian default" },
  { id: "iso-datetime", label: "Date & time", format: "YYYY-MM-DD HH:mm" },
  { id: "iso-datetime-sec", label: "Date & time (seconds)", format: "YYYY-MM-DD HH:mm:ss" },
  { id: "iso-t", label: "ISO datetime", format: "YYYY-MM-DDTHH:mm" },
  { id: "iso-tz", label: "ISO with timezone", format: "YYYY-MM-DDTHH:mmZ" },
  { id: "us-slash", label: "US numeric", format: "MM/DD/YYYY" },
  { id: "eu-slash", label: "EU numeric", format: "DD/MM/YYYY" },
  { id: "eu-dot", label: "Dot separated", format: "DD.MM.YYYY" },
  { id: "year-slash", label: "Year-first slash", format: "YYYY/MM/DD" },
  { id: "mon-d-y", label: "Short month", format: "MMM D, YYYY" },
  { id: "d-mon-y", label: "Day first", format: "D MMM YYYY" },
  { id: "long", label: "Long date", format: "dddd, MMMM D, YYYY" },
  { id: "ordinal-long", label: "Ordinal long date", format: "dddd, MMMM Do, YYYY" },
  { id: "month-ordinal", label: "Month & ordinal day", format: "MMMM Do, YYYY" },
  { id: "short-year", label: "Two-digit year", format: "YY-MM-DD" },
  { id: "week", label: "Weekly note", format: "YYYY-[W]WW", hint: "ISO week" },
  { id: "week-year", label: "Week year", format: "GGGG-[W]WW", hint: "ISO week-numbering year" },
  { id: "month", label: "Monthly note", format: "YYYY-MM" },
  { id: "quarter", label: "Quarter", format: "YYYY-[Q]Q" },
  { id: "day-of-year", label: "Day of year", format: "YYYY-[D]DDD" },
  { id: "time-24", label: "Time (24h)", format: "HH:mm" },
  { id: "time-12", label: "Time (12h)", format: "h:mm A" },
];

export const OBSIDIAN_NATURAL_DATES: ObsidianNaturalDatePreset[] = [
  { id: "today", expression: "today", label: "Today", aliases: ["today", "now"] },
  { id: "tomorrow", expression: "tomorrow", label: "Tomorrow", aliases: ["tomorrow", "tmr"] },
  { id: "yesterday", expression: "yesterday", label: "Yesterday", aliases: ["yesterday"] },
  { id: "in-3-days", expression: "in 3 days", label: "In 3 days", aliases: ["in 3 days"] },
  { id: "next-monday", expression: "next monday", label: "Next Monday", aliases: ["next monday"] },
  { id: "2-weeks-ago", expression: "2 weeks ago", label: "2 weeks ago", aliases: ["2 weeks ago"] },
  { id: "next-week", expression: "next week", label: "Next week", aliases: ["next week"] },
  { id: "next-month", expression: "next month", label: "Next month", aliases: ["next month"] },
  { id: "next-year", expression: "next year", label: "Next year", aliases: ["next year"] },
  { id: "last-week", expression: "last week", label: "Last week", aliases: ["last week"] },
  { id: "noon", expression: "noon", label: "Noon", aliases: ["noon", "12pm"] },
  { id: "sod", expression: "sod", label: "Start of day", aliases: ["sod"] },
  { id: "eod", expression: "eod", label: "End of day (18:00)", aliases: ["eod", "tonight"] },
  { id: "sow", expression: "sow", label: "Start of week", aliases: ["sow"] },
  { id: "eow", expression: "eow", label: "End of week", aliases: ["eow"] },
  { id: "som", expression: "som", label: "Start of month", aliases: ["som"] },
  { id: "eom", expression: "eom", label: "End of month", aliases: ["eom"] },
  { id: "soy", expression: "soy", label: "Start of year", aliases: ["soy"] },
  { id: "eoy", expression: "eoy", label: "End of year", aliases: ["eoy"] },
];

export const OBSIDIAN_REMINDER_FORMATS: ObsidianReminderPreset[] = [
  {
    id: "reminder-line",
    label: "Reminder line",
    hint: "@YYYY-MM-DD HH:mm ",
    aliases: ["reminder", "alert", "at"],
    build: (now) => `@${formatObsidianDate(now, "YYYY-MM-DD")} 18:00 `,
  },
  {
    id: "reminder-tomorrow",
    label: "Tomorrow reminder",
    hint: "@tomorrow 09:00 ",
    aliases: ["tomorrow reminder", "morning"],
    build: (now) => `@${formatObsidianDate(addDays(now, 1), "YYYY-MM-DD")} 09:00 `,
  },
  {
    id: "due",
    label: "Due date (Tasks)",
    hint: "📅 YYYY-MM-DD",
    aliases: ["due", "deadline", "tasks"],
    build: (now) => `📅 ${formatObsidianDate(now, "YYYY-MM-DD")}`,
  },
  {
    id: "scheduled",
    label: "Scheduled (Tasks)",
    hint: "⏳ YYYY-MM-DD",
    aliases: ["scheduled", "schedule", "wait"],
    build: (now) => `⏳ ${formatObsidianDate(now, "YYYY-MM-DD")}`,
  },
  {
    id: "start",
    label: "Start date (Tasks)",
    hint: "🛫 YYYY-MM-DD",
    aliases: ["start", "begin"],
    build: (now) => `🛫 ${formatObsidianDate(now, "YYYY-MM-DD")}`,
  },
  {
    id: "reminder-time",
    label: "Reminder time (Tasks)",
    hint: "⏰ HH:mm",
    aliases: ["time", "clock", "alarm"],
    build: (now) => `⏰ ${formatObsidianDate(now, "HH:mm")}`,
  },
  {
    id: "recurrence",
    label: "Recurrence (Tasks)",
    hint: "🔁 every day",
    aliases: ["recurrence", "repeat", "every"],
    build: () => "🔁 every day",
  },
  {
    id: "task-due",
    label: "To-do with due date",
    hint: "- [ ] 📅 YYYY-MM-DD ",
    aliases: ["todo due", "task due", "checkbox"],
    build: (now) => `- [ ] 📅 ${formatObsidianDate(now, "YYYY-MM-DD")} `,
  },
  {
    id: "task-due-reminder",
    label: "To-do with due + reminder",
    hint: "- [ ] 📅 YYYY-MM-DD ⏰ HH:mm ",
    aliases: ["todo reminder", "task reminder"],
    build: (now) => `- [ ] 📅 ${formatObsidianDate(now, "YYYY-MM-DD")} ⏰ 18:00 `,
  },
];

const MONTH_LONG = new Intl.DateTimeFormat("en-US", { month: "long" });
const MONTH_SHORT = new Intl.DateTimeFormat("en-US", { month: "short" });
const DOW_LONG = new Intl.DateTimeFormat("en-US", { weekday: "long" });
const DOW_SHORT = new Intl.DateTimeFormat("en-US", { weekday: "short" });

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function ordinal(value: number): string {
  const mod100 = value % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${value}th`;
  switch (value % 10) {
    case 1:
      return `${value}st`;
    case 2:
      return `${value}nd`;
    case 3:
      return `${value}rd`;
    default:
      return `${value}th`;
  }
}

function isoWeek(date: Date): { year: number; week: number } {
  const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const year = utc.getUTCFullYear();
  const yearStart = new Date(Date.UTC(year, 0, 1));
  return { year, week: Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7) };
}

function dayOfYear(date: Date): number {
  const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const start = Date.UTC(date.getFullYear(), 0, 1);
  return (day - start) / 86400000 + 1;
}

function timezoneOffset(date: Date, compact: boolean): string {
  const minutes = -date.getTimezoneOffset();
  const sign = minutes >= 0 ? "+" : "-";
  const abs = Math.abs(minutes);
  return `${sign}${pad2(Math.floor(abs / 60))}${compact ? "" : ":"}${pad2(abs % 60)}`;
}

/** Formats a date with Obsidian / Moment-style date tokens (including `[literal]` escapes). */
export function formatObsidianDate(date: Date, format: string): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hour = date.getHours();
  const sampleMonth = new Date(2000, month - 1, 1);
  const sampleDay = new Date(2024, 0, 7 + date.getDay());
  const { year: isoYear, week } = isoWeek(date);
  const doy = dayOfYear(date);
  const tokens: Record<string, string | number> = {
    YYYY: year,
    YY: pad2(year % 100),
    GGGG: isoYear,
    MMMM: MONTH_LONG.format(sampleMonth),
    MMM: MONTH_SHORT.format(sampleMonth),
    MM: pad2(month),
    Mo: ordinal(month),
    M: month,
    DDDD: String(doy).padStart(3, "0"),
    DDD: doy,
    DD: pad2(day),
    Do: ordinal(day),
    D: day,
    dddd: DOW_LONG.format(sampleDay),
    ddd: DOW_SHORT.format(sampleDay),
    dd: DOW_SHORT.format(sampleDay).slice(0, 2),
    do: ordinal(day),
    d: date.getDay(),
    HH: pad2(hour),
    H: hour,
    hh: pad2(hour % 12 || 12),
    h: hour % 12 || 12,
    mm: pad2(date.getMinutes()),
    m: date.getMinutes(),
    ss: pad2(date.getSeconds()),
    s: date.getSeconds(),
    A: hour < 12 ? "AM" : "PM",
    a: hour < 12 ? "am" : "pm",
    ZZ: timezoneOffset(date, true),
    Z: timezoneOffset(date, false),
    WW: pad2(week),
    W: week,
    wo: ordinal(week),
    w: Math.ceil((dayOfYear(date) + date.getDay()) / 7),
    Q: Math.floor((month - 1) / 3) + 1,
    X: Math.floor(date.getTime() / 1000),
    x: date.getTime(),
  };
  return format.replace(
    /\[([^\]]*)\]|YYYY|YY|GGGG|MMMM|MMM|MM|Mo|M|DDDD|DDD|DD|Do|D|dddd|ddd|dd|do|d|HH|H|hh|h|mm|m|ss|s|A|a|ZZ|Z|WW|W|wo|w|Q|X|x/g,
    (token, literal: string | undefined) => (literal != null ? literal : String(tokens[token])),
  );
}

export interface ResolvedObsidianDate {
  date: Date;
  isoDate: string;
  isoDateTime: string;
  hasTime: boolean;
  /** Any non-date text following the expression (e.g. reminder message). */
  remainder: string;
}

function makeResolved(date: Date, hasTime: boolean, remainder = ""): ResolvedObsidianDate {
  return {
    date,
    isoDate: formatObsidianDate(date, "YYYY-MM-DD"),
    isoDateTime: formatObsidianDate(date, "YYYY-MM-DDTHH:mm"),
    hasTime,
    remainder: remainder.trim(),
  };
}

function setTime(date: Date, hours: number, minutes: number): Date {
  const next = new Date(date);
  next.setHours(hours, minutes, 0, 0);
  return next;
}

function parseTimeToken(input: string): { hours: number; minutes: number; length: number } | null {
  const match = input.trimStart().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = match[2] ? Number(match[2]) : 0;
  const meridiem = match[3]?.toLowerCase();
  if (hours > 23 || minutes > 59) return null;
  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    if (meridiem === "am") hours = hours % 12;
    else hours = (hours % 12) + 12;
  }
  return { hours, minutes, length: match[0].length };
}

function validYmd(year: number, month: number, day: number): Date | null {
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}

function parseAbsoluteDate(expression: string, now: Date): { date: Date; consumed: number } | null {
  const isoMatch = expression.match(
    /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?:\s*(am|pm))?)?/i,
  );
  if (isoMatch) {
    const date = validYmd(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    if (!date) return null;
    let consumed = isoMatch[0].length;
    if (isoMatch[4]) {
      const time = parseTimeToken(`${isoMatch[4]}:${isoMatch[5]} ${isoMatch[6] ?? ""}`);
      if (!time) return null;
      date.setHours(time.hours, time.minutes, 0, 0);
    } else {
      const afterDate = expression.slice(consumed);
      const leadingWhitespace = afterDate.length - afterDate.trimStart().length;
      const time = parseTimeToken(afterDate);
      if (time && time.length <= 12) {
        date.setHours(time.hours, time.minutes, 0, 0);
        consumed += leadingWhitespace + time.length;
      }
    }
    return { date, consumed };
  }

  const numericMatch = expression.match(/^(\d{1,2})([/.])(\d{1,2})\2(\d{4})\b/);
  if (numericMatch) {
    const first = Number(numericMatch[1]);
    const second = Number(numericMatch[3]);
    const year = Number(numericMatch[4]);
    // If the first number is > 12 it must be the day (DD/MM/YYYY), otherwise prefer US MM/DD/YYYY.
    const month = first > 12 ? second : first;
    const day = first > 12 ? first : second;
    const date = validYmd(year, month, day);
    if (!date) return null;
    return { date, consumed: numericMatch[0].length };
  }

  const monthNameMatch = expression.match(
    /^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/i,
  );
  if (monthNameMatch && MONTHS[monthNameMatch[1].toLowerCase()]) {
    const year = monthNameMatch[3] ? Number(monthNameMatch[3]) : now.getFullYear();
    const date = validYmd(year, MONTHS[monthNameMatch[1].toLowerCase()], Number(monthNameMatch[2]));
    if (date) return { date, consumed: monthNameMatch[0].length };
  }

  const dayFirstMatch = expression.match(
    /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\.?(?:,?\s+(\d{4}))?\b/i,
  );
  if (dayFirstMatch && MONTHS[dayFirstMatch[2].toLowerCase()]) {
    const year = dayFirstMatch[3] ? Number(dayFirstMatch[3]) : now.getFullYear();
    const date = validYmd(year, MONTHS[dayFirstMatch[2].toLowerCase()], Number(dayFirstMatch[1]));
    if (date) return { date, consumed: dayFirstMatch[0].length };
  }

  return null;
}

/**
 * Resolves Obsidian natural-language and absolute date expressions.
 * Examples: `today`, `@tomorrow`, `next friday`, `in 3 days`, `2 weeks ago`,
 * `eow`, `2027-01-05 14:30`, `01/15/2027`, `Jan 15, 2027`, `tomorrow 9am Pay rent`.
 */
export function resolveObsidianDate(
  input: string,
  now: Date = new Date(),
): ResolvedObsidianDate | null {
  if (typeof input !== "string") return null;
  const expression = input.trim().replace(/^@+/, "").trim();
  if (!expression || expression.length > 120) return null;
  const lower = expression.toLowerCase();

  let base: Date | null = null;
  let consumed = 0;
  let hasTime = false;

  const startOfToday = setTime(now, 0, 0);

  if (/^(today|now|tonight|noon|midnight)\b/.test(lower)) {
    base = startOfToday;
    const token = lower.match(/^(today|now|tonight|noon|midnight)\b/)![1];
    consumed = token.length;
    if (token === "tonight" || token === "noon") {
      base = setTime(base, token === "noon" ? 12 : 20, 0);
      hasTime = true;
    } else if (token === "midnight") {
      hasTime = true;
    }
  } else if (/^tomorrow\b/.test(lower)) {
    base = setTime(addDays(now, 1), 0, 0);
    consumed = "tomorrow".length;
  } else if (/^yesterday\b/.test(lower)) {
    base = setTime(addDays(now, -1), 0, 0);
    consumed = "yesterday".length;
  } else if (/^(eod|sod|eow|sow|eom|som|eoy|soy)\b/.test(lower)) {
    const token = lower.match(/^(eod|sod|eow|sow|eom|som|eoy|soy)\b/)![1];
    consumed = token.length;
    const isEnd = token.startsWith("eo");
    if (token.endsWith("d")) {
      base = setTime(now, isEnd ? 18 : 0, 0);
      hasTime = isEnd;
    } else if (token.endsWith("w")) {
      base = isEnd ? endOfWeek(now, { weekStartsOn: 1 }) : startOfWeek(now, { weekStartsOn: 1 });
      if (isEnd) base = setTime(base, 18, 0);
      hasTime = isEnd;
    } else if (token.endsWith("m")) {
      base = isEnd ? endOfMonth(now) : startOfMonth(now);
      if (isEnd) base = setTime(base, 18, 0);
      hasTime = isEnd;
    } else {
      base = isEnd ? endOfYear(now) : startOfYear(now);
      if (isEnd) base = setTime(base, 18, 0);
      hasTime = isEnd;
    }
  } else if (/^(in\s+)?(\d+)\s+(day|week|month|year)s?\s+ago\b/.test(lower)) {
    const match = lower.match(/^(in\s+)?(\d+)\s+(day|week|month|year)s?\s+ago\b/)!;
    const amount = -Number(match[2]);
    const unit = match[3];
    base =
      unit === "day"
        ? addDays(now, amount)
        : unit === "week"
          ? addWeeks(now, amount)
          : unit === "month"
            ? addMonths(now, amount)
            : addYears(now, amount);
    consumed = match[0].length;
  } else if (/^in\s+(\d+)\s+(day|week|month|year)s?\b/.test(lower)) {
    const match = lower.match(/^in\s+(\d+)\s+(day|week|month|year)s?\b/)!;
    const amount = Number(match[1]);
    if (amount > 3650) return null;
    const unit = match[2];
    base =
      unit === "day"
        ? addDays(now, amount)
        : unit === "week"
          ? addWeeks(now, amount)
          : unit === "month"
            ? addMonths(now, amount)
            : addYears(now, amount);
    consumed = match[0].length;
  } else if (/^(next|last|this)\s+(week|month|year)\b/.test(lower)) {
    const match = lower.match(/^(next|last|this)\s+(week|month|year)\b/)!;
    const direction = match[1] === "next" ? 1 : match[1] === "last" ? -1 : 0;
    const unit = match[2];
    base =
      unit === "week"
        ? addWeeks(startOfToday, direction)
        : unit === "month"
          ? addMonths(startOfToday, direction)
          : addYears(startOfToday, direction);
    consumed = match[0].length;
  } else if (
    /^(next|last|this)?\s*(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)\b/.test(
      lower,
    )
  ) {
    const match = lower.match(
      /^(next|last|this)?\s*(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)\b/,
    )!;
    const qualifier = match[1];
    const dow = WEEKDAYS[match[2]];
    const daysAhead = (dow - startOfToday.getDay() + 7) % 7;
    if (qualifier === "last") {
      base = addDays(startOfToday, -(daysAhead || 7));
    } else if (qualifier === "next") {
      base = addDays(startOfToday, daysAhead || 7);
    } else {
      base = addDays(startOfToday, daysAhead);
    }
    consumed = match[0].length;
  } else {
    const absolute = parseAbsoluteDate(expression, now);
    if (!absolute) return null;
    base = absolute.date;
    consumed = absolute.consumed;
    hasTime = base.getHours() !== 0 || base.getMinutes() !== 0;
  }

  const rest = expression
    .slice(consumed)
    .replace(/^\s*(at|@)\s+/i, "")
    .replace(/^[\s,•·-]+/, "");
  const timeMatch = rest.match(/^(noon|midnight)\b/i);
  if (timeMatch) {
    base = setTime(base, timeMatch[1].toLowerCase() === "noon" ? 12 : 0, 0);
    hasTime = true;
    const afterTime = rest.slice(timeMatch[0].length);
    return makeResolved(base, hasTime, afterTime.replace(/^[\s,•·-]+/, ""));
  }
  const parsedTime = parseTimeToken(rest);
  if (parsedTime) {
    base = setTime(base, parsedTime.hours, parsedTime.minutes);
    hasTime = true;
    const leadingWhitespace = rest.length - rest.trimStart().length;
    const afterTime = rest.slice(leadingWhitespace + parsedTime.length);
    return makeResolved(base, hasTime, afterTime.replace(/^[\s,•·-]+/, ""));
  }

  return makeResolved(base, hasTime, rest.replace(/^[\s,•·-]+/, ""));
}
