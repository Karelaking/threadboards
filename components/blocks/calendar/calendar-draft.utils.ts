import {
  formatCalendarYmd,
  type ModusCalendarColor,
  type ModusCalendarEvent,
} from "@/lib/modus-calendar";

export interface EventDraft {
  id: string | null;
  title: string;
  allDay: boolean;
  start: string;
  end: string;
  color: ModusCalendarColor;
  notes: string;
}

export function makeEmptyDraft(dateStr: string): EventDraft {
  const day = dateStr.slice(0, 10) || formatCalendarYmd(new Date());
  return {
    id: null,
    title: "",
    allDay: true,
    start: day,
    end: day,
    color: "purple",
    notes: "",
  };
}

export function makeDraftFromEvent(ev: ModusCalendarEvent): EventDraft {
  return {
    id: ev.id,
    title: ev.title,
    allDay: ev.allDay,
    start: ev.allDay ? ev.start.slice(0, 10) : ev.start.slice(0, 16),
    end: ev.end
      ? ev.allDay
        ? ev.end.slice(0, 10)
        : ev.end.slice(0, 16)
      : ev.allDay
        ? ev.start.slice(0, 10)
        : ev.start.slice(0, 16),
    color: ev.color,
    notes: ev.notes ?? "",
  };
}
