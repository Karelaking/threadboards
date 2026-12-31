"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { PikaIcon } from "@pikaicons/react";
import {
  CalendarIcon,
  DeleteDustbin01Icon,
  PencilEditIcon,
  Settings01Icon,
} from "@pikaicons/core-free";

const EventCalendar = dynamic(
  () => import("@/components/calendar/event-calendar").then((mod) => mod.EventCalendar),
  {
    ssr: false,
    loading: () => (
      <div
        aria-label="Loading calendar"
        className="flex h-80 w-full items-center justify-center rounded-xl bg-surface/60 text-xs text-muted-foreground"
      >
        Loading calendar…
      </div>
    ),
  },
);
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  getVisibleExternalCalendarEvents,
  getProviderLabel,
  subscribeExternalCalendars,
} from "@/lib/external-calendars";
import type { ExternalCalendarEvent } from "@/lib/ical-parser";
import {
  applyCalendarEventDropOrResize,
  createCalendarEventId,
  formatCalendarYmd,
  getOrderedCalendarViews,
  MODUS_CALENDAR_COLOR_OPTIONS,
  MODUS_CALENDAR_VIEW_OPTIONS,
  type ModusCalendarColor,
  type ModusCalendarDoc,
  type ModusCalendarEvent,
  type ModusCalendarView,
  parseCalendarJson,
  serializeCalendarJson,
  toFullCalendarEvent,
} from "@/lib/modus-calendar";
import { cn } from "@/lib/utils";

export interface ModusCalendarBlockViewProps {
  calendarJson: string;
  editable: boolean;
  onChange: (nextCalendarJson: string) => void;
  onRemove?: () => void;
}

interface EventDraft {
  id: string | null;
  title: string;
  allDay: boolean;
  start: string;
  end: string;
  color: ModusCalendarColor;
  notes: string;
}

function makeEmptyDraft(dateStr: string): EventDraft {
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

function makeDraftFromEvent(ev: ModusCalendarEvent): EventDraft {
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

export const ModusCalendarBlockView = React.memo(function ModusCalendarBlockView({
  calendarJson,
  editable,
  onChange,
  onRemove,
}: ModusCalendarBlockViewProps) {
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  const titleInputRef = React.useRef<HTMLInputElement | null>(null);
  const doc = React.useMemo(() => parseCalendarJson(calendarJson), [calendarJson]);

  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [titleDraft, setTitleDraft] = React.useState(doc.title);
  const [descDraft, setDescDraft] = React.useState(doc.description);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [draft, setDraft] = React.useState<EventDraft>(() =>
    makeEmptyDraft(formatCalendarYmd(new Date())),
  );
  const [formError, setFormError] = React.useState<string | null>(null);
  const [externalEvents, setExternalEvents] = React.useState<ExternalCalendarEvent[]>(() =>
    getVisibleExternalCalendarEvents(),
  );
  const [activeExternal, setActiveExternal] = React.useState<ExternalCalendarEvent | null>(null);

  React.useEffect(() => {
    return subscribeExternalCalendars(() => {
      setExternalEvents(getVisibleExternalCalendarEvents());
    });
  }, []);

  const commitDoc = React.useCallback(
    (updater: (prev: ModusCalendarDoc) => ModusCalendarDoc) => {
      onChange(serializeCalendarJson(updater(doc)));
    },
    [doc, onChange],
  );

  // Keep ProseMirror from hijacking typing inside calendar settings or inputs.
  React.useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const stopKey = (ev: Event) => {
      ev.stopPropagation();
    };
    el.addEventListener("keydown", stopKey);
    el.addEventListener("keyup", stopKey);
    el.addEventListener("keypress", stopKey);
    return () => {
      el.removeEventListener("keydown", stopKey);
      el.removeEventListener("keyup", stopKey);
      el.removeEventListener("keypress", stopKey);
    };
  }, []);

  const availableViews = React.useMemo(
    () => getOrderedCalendarViews(doc.defaultView),
    [doc.defaultView],
  );

  const calendarEvents = React.useMemo(() => {
    const localItems = doc.events.map(toFullCalendarEvent);
    const syncedItems = externalEvents.map((ev) => ({
      ...toFullCalendarEvent(ev),
      editable: false,
      startEditable: false,
      durationEditable: false,
      classNames: ["modus-external-event"],
    }));
    return [...localItems, ...syncedItems];
  }, [doc.events, externalEvents]);

  const openCreateDialog = (dateStr?: string) => {
    if (!editable) return;
    setDraft(makeEmptyDraft(dateStr || formatCalendarYmd(new Date())));
    setFormError(null);
    setDialogOpen(true);
  };

  const openEditDialog = (eventId: string) => {
    const ext = externalEvents.find((ev) => ev.id === eventId);
    if (ext) {
      setActiveExternal(ext);
      return;
    }
    const target = doc.events.find((ev) => ev.id === eventId);
    if (!target) return;
    setDraft(makeDraftFromEvent(target));
    setFormError(null);
    setDialogOpen(true);
  };

  const handleToggleAllDay = (checked: boolean) => {
    setDraft((prev) => {
      if (checked === prev.allDay) return prev;
      if (checked) {
        return {
          ...prev,
          allDay: true,
          start: prev.start.slice(0, 10),
          end: (prev.end || prev.start).slice(0, 10),
        };
      }
      const startDay = prev.start.slice(0, 10);
      const endDay = (prev.end || startDay).slice(0, 10);
      return {
        ...prev,
        allDay: false,
        start: `${startDay}T09:00`,
        end: `${endDay}T10:00`,
      };
    });
  };

  const handleSaveEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editable) return;
    const cleanTitle = draft.title.trim();
    if (!cleanTitle) {
      setFormError("Enter an event title.");
      titleInputRef.current?.focus();
      return;
    }
    const cleanStart = draft.start.trim();
    if (!cleanStart) {
      setFormError("Choose a start date.");
      return;
    }
    const cleanEnd = draft.end.trim();
    if (cleanEnd && cleanEnd < cleanStart) {
      setFormError("End date cannot be earlier than start date.");
      return;
    }

    const nextEvent: ModusCalendarEvent = {
      id: draft.id ?? createCalendarEventId(),
      title: cleanTitle.slice(0, 180),
      start: draft.allDay ? cleanStart.slice(0, 10) : cleanStart.slice(0, 16),
      ...(cleanEnd && cleanEnd !== cleanStart
        ? { end: draft.allDay ? cleanEnd.slice(0, 10) : cleanEnd.slice(0, 16) }
        : {}),
      allDay: draft.allDay,
      color: draft.color,
      ...(draft.notes.trim() ? { notes: draft.notes.trim().slice(0, 2000) } : {}),
    };

    commitDoc((prev) => ({
      ...prev,
      events: draft.id
        ? prev.events.map((ev) => (ev.id === draft.id ? nextEvent : ev))
        : [...prev.events, nextEvent],
    }));
    setDialogOpen(false);
    setFormError(null);
  };

  const handleDeleteEvent = () => {
    if (!editable || !draft.id) return;
    const deleteId = draft.id;
    commitDoc((prev) => ({
      ...prev,
      events: prev.events.filter((ev) => ev.id !== deleteId),
    }));
    setDialogOpen(false);
  };

  const handleToggleSettings = () => {
    if (!settingsOpen) {
      setTitleDraft(doc.title);
      setDescDraft(doc.description);
    }
    setSettingsOpen((prev) => !prev);
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    commitDoc((prev) => ({
      ...prev,
      title: titleDraft.trim() || "Calendar",
      description: descDraft.trim(),
    }));
    setSettingsOpen(false);
  };

  const eventCountLabel =
    externalEvents.length > 0
      ? `${doc.events.length} local · ${externalEvents.length} synced`
      : `${doc.events.length} ${doc.events.length === 1 ? "event" : "events"}`;

  return (
    <div ref={hostRef} contentEditable={false} className="my-2.5 w-full">
      <Card
        data-slot="calendar-card"
        size="sm"
        className="w-full rounded-xl border border-border bg-surface text-surface-foreground shadow-none"
      >
        <CardHeader className="gap-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <PikaIcon
              icon={CalendarIcon}
              className="size-4 shrink-0 text-brand-purple"
              aria-hidden="true"
            />
            <CardTitle className="truncate">{doc.title || "Calendar"}</CardTitle>
            <span className="font-mono text-[11px] text-muted-foreground">{eventCountLabel}</span>
          </div>
          {doc.description && (
            <CardDescription className="text-xs">{doc.description}</CardDescription>
          )}
          {editable && (
            <CardAction className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-expanded={settingsOpen}
                onClick={handleToggleSettings}
                className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <PikaIcon icon={Settings01Icon} className="size-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Settings</span>
              </Button>
              {onRemove && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Remove calendar block"
                  onClick={onRemove}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <PikaIcon icon={DeleteDustbin01Icon} className="size-3.5" aria-hidden="true" />
                </Button>
              )}
            </CardAction>
          )}
        </CardHeader>

        <CardContent className="space-y-3">
          {settingsOpen && editable && (
            <form
              onSubmit={handleSaveSettings}
              className="grid grid-cols-1 gap-2.5 rounded-lg border border-border/80 bg-card p-3 sm:grid-cols-[1fr_1.2fr_auto_auto] sm:items-end"
            >
              <div className="space-y-1">
                <label
                  htmlFor="cal-block-title"
                  className="text-[11px] font-medium text-muted-foreground"
                >
                  Title
                </label>
                <Input
                  id="cal-block-title"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  placeholder="Calendar"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="cal-block-desc"
                  className="text-[11px] font-medium text-muted-foreground"
                >
                  Description
                </label>
                <Input
                  id="cal-block-desc"
                  value={descDraft}
                  onChange={(e) => setDescDraft(e.target.value)}
                  placeholder="Optional subtitle"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="cal-block-view"
                  className="text-[11px] font-medium text-muted-foreground"
                >
                  Default view
                </label>
                <NativeSelect
                  id="cal-block-view"
                  size="sm"
                  value={doc.defaultView}
                  onChange={(e) =>
                    commitDoc((prev) => ({
                      ...prev,
                      defaultView: e.target.value as ModusCalendarView,
                    }))
                  }
                >
                  {MODUS_CALENDAR_VIEW_OPTIONS.map((opt) => (
                    <NativeSelectOption key={opt.value} value={opt.value}>
                      {opt.label}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
              <Button type="submit" size="sm" className="h-8 text-xs">
                Save
              </Button>
            </form>
          )}

          <EventCalendar
            key={doc.defaultView}
            availableViews={availableViews}
            events={calendarEvents}
            eventColor="var(--brand-purple-soft)"
            eventContrastColor="var(--brand-purple)"
            editable={editable}
            selectable={editable}
            dayMaxEvents={3}
            height="auto"
            nowIndicator
            addButton={
              editable
                ? {
                    isPrimary: true,
                    text: "New event",
                    hint: "Add calendar event",
                    click: () => openCreateDialog(),
                  }
                : undefined
            }
            dateClick={(info) => {
              if (!editable) return;
              openCreateDialog(info.dateStr);
            }}
            eventClick={(info) => {
              openEditDialog(info.event.id);
            }}
            eventDrop={(info) => {
              if (!editable) return;
              commitDoc((prev) => ({
                ...prev,
                events: prev.events.map((ev) =>
                  ev.id === info.event.id
                    ? applyCalendarEventDropOrResize(
                        ev,
                        info.event.startStr,
                        info.event.endStr,
                        info.event.allDay,
                      )
                    : ev,
                ),
              }));
            }}
            eventResize={(info) => {
              if (!editable) return;
              commitDoc((prev) => ({
                ...prev,
                events: prev.events.map((ev) =>
                  ev.id === info.event.id
                    ? applyCalendarEventDropOrResize(
                        ev,
                        info.event.startStr,
                        info.event.endStr,
                        info.event.allDay,
                      )
                    : ev,
                ),
              }));
            }}
          />

          {doc.events.length === 0 && editable && (
            <p className="text-center text-xs text-muted-foreground">
              Click any date or press{" "}
              <strong className="font-medium text-foreground">New event</strong> to add events
              directly inside this note — no database required.
            </p>
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent initialFocus={titleInputRef} className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-lg bg-brand-purple-soft text-brand-purple">
                <PikaIcon
                  icon={draft.id ? PencilEditIcon : CalendarIcon}
                  className="size-4"
                  aria-hidden="true"
                />
              </span>
              <div>
                <DialogTitle className="font-heading text-base">
                  {draft.id ? (editable ? "Edit event" : draft.title) : "New calendar event"}
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Saved directly inside this Markdown note.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <form onSubmit={handleSaveEvent} className="space-y-3">
            <div className="space-y-1">
              <label htmlFor="cal-ev-title" className="text-xs font-medium text-foreground">
                Title
              </label>
              <Input
                ref={titleInputRef}
                id="cal-ev-title"
                readOnly={!editable}
                value={draft.title}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, title: e.target.value }));
                  if (formError) setFormError(null);
                }}
                placeholder="e.g. Project review"
                className="h-9 text-sm"
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-border/70 bg-surface/50 px-3 py-2">
              <label
                htmlFor="cal-ev-allday"
                className="cursor-pointer text-xs font-medium text-foreground"
              >
                All-day event
              </label>
              <Switch
                id="cal-ev-allday"
                size="sm"
                disabled={!editable}
                checked={draft.allDay}
                onCheckedChange={(checked) => handleToggleAllDay(Boolean(checked))}
              />
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="cal-ev-start" className="text-xs font-medium text-foreground">
                  {draft.allDay ? "Start date" : "Starts"}
                </label>
                <Input
                  id="cal-ev-start"
                  type={draft.allDay ? "date" : "datetime-local"}
                  readOnly={!editable}
                  value={draft.start}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    setDraft((prev) => ({
                      ...prev,
                      start: nextStart,
                      end: !prev.end || prev.end < nextStart ? nextStart : prev.end,
                    }));
                    if (formError) setFormError(null);
                  }}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="cal-ev-end" className="text-xs font-medium text-foreground">
                  {draft.allDay ? "End date" : "Ends"}
                </label>
                <Input
                  id="cal-ev-end"
                  type={draft.allDay ? "date" : "datetime-local"}
                  readOnly={!editable}
                  value={draft.end}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, end: e.target.value }));
                    if (formError) setFormError(null);
                  }}
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-foreground">Color</span>
              <div className="flex flex-wrap gap-1.5">
                {MODUS_CALENDAR_COLOR_OPTIONS.map((opt) => {
                  const selected = draft.color === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={!editable}
                      aria-label={opt.label}
                      aria-pressed={selected}
                      onClick={() => setDraft((prev) => ({ ...prev, color: opt.value }))}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default disabled:opacity-60",
                        selected
                          ? "border-foreground/35 bg-surface font-medium text-foreground"
                          : "border-border/70 text-muted-foreground hover:bg-surface/60 hover:text-foreground",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className="size-2.5 rounded-full"
                        style={{ backgroundColor: opt.dot }}
                      />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="cal-ev-notes" className="text-xs font-medium text-foreground">
                Notes
              </label>
              <Textarea
                id="cal-ev-notes"
                readOnly={!editable}
                value={draft.notes}
                onChange={(e) => setDraft((prev) => ({ ...prev, notes: e.target.value }))}
                placeholder="Optional details, location, or links…"
                rows={3}
                className="text-xs"
              />
            </div>

            {formError && <p className="text-xs text-destructive">{formError}</p>}

            <DialogFooter className="flex-row items-center justify-between gap-2 sm:justify-between">
              {draft.id && editable ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleDeleteEvent}
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                >
                  <PikaIcon icon={DeleteDustbin01Icon} data-icon="inline-start" />
                  Delete
                </Button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDialogOpen(false)}
                >
                  {editable ? "Cancel" : "Close"}
                </Button>
                {editable && (
                  <Button type="submit" size="sm">
                    {draft.id ? "Save changes" : "Add event"}
                  </Button>
                )}
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(activeExternal)}
        onOpenChange={(open) => {
          if (!open) setActiveExternal(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                {activeExternal ? getProviderLabel(activeExternal.sourceProvider) : ""}
              </span>
              {activeExternal?.sourceName && (
                <span className="text-[11px] text-muted-foreground">
                  {activeExternal.sourceName}
                </span>
              )}
              <span className="text-[11px] text-muted-foreground">Read-only</span>
            </div>
            <DialogTitle className="pt-1 text-base">{activeExternal?.title}</DialogTitle>
            <DialogDescription className="text-xs tabular-nums">
              {activeExternal
                ? activeExternal.end
                  ? `${activeExternal.start} → ${activeExternal.end}`
                  : activeExternal.start
                : ""}
            </DialogDescription>
          </DialogHeader>

          {(activeExternal?.location || activeExternal?.notes) && (
            <div className="space-y-2.5 text-xs text-foreground">
              {activeExternal.location && (
                <div>
                  <p className="text-[11px] font-medium text-muted-foreground">Location</p>
                  <p className="mt-0.5 break-words">{activeExternal.location}</p>
                </div>
              )}
              {activeExternal.notes && (
                <div>
                  <p className="text-[11px] font-medium text-muted-foreground">Details</p>
                  <p className="mt-0.5 max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-muted-foreground">
                    {activeExternal.notes}
                  </p>
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setActiveExternal(null)}
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
});
