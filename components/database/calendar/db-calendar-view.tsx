"use client";

import * as React from "react";

import { PikaIcon } from "@pikaicons/react";
import { ChevronDownIcon, ChevronRightIcon } from "@pikaicons/core-free";

import { EventCalendar } from "@/components/calendar/event-calendar";
import { Button } from "@/components/ui/button";
import { getNotionColorVars } from "@/components/database/db-cell-renderer";
import type { SharedExtraViewProps } from "@/components/database/extra-views/shared";
import {
  addDaysToYmd,
  type DbRow,
  effectivePropType,
  formatYmd,
  getRowAccentColor,
  getRowPropValue,
  parseDateRangeValue,
} from "@/lib/modus-db";

export function DbCalendarView({
  doc,
  view,
  rows,
  hasActiveFilter = false,
  formulaCache,
  externalDbs,
  readOnlyMode = false,
  onUpdateValue,
  onAddRow,
  onOpenRow,
  onUpdateView,
  onClearFilters,
}: SharedExtraViewProps) {
  const [showUndated, setShowUndated] = React.useState(false);

  const dateProps = React.useMemo(
    () =>
      doc.props.filter(
        (p) =>
          effectivePropType(doc, p, formulaCache, externalDbs) === "date" ||
          p.type === "created_time" ||
          p.type === "last_edited_time",
      ),
    [doc, externalDbs, formulaCache],
  );

  const dateProp = React.useMemo(() => {
    const candidate = view.dateProp ? dateProps.find((p) => p.id === view.dateProp) : undefined;
    return candidate ?? dateProps[0] ?? null;
  }, [dateProps, view.dateProp]);

  const isEditableDate = Boolean(dateProp && dateProp.type === "date" && !readOnlyMode);
  const [todayYmd] = React.useState(() => formatYmd(new Date()));

  const { events: calendarEvents, undatedRows } = React.useMemo(() => {
    if (!dateProp) return { events: [], undatedRows: [] as DbRow[] };
    const undated: DbRow[] = [];
    const events = rows.flatMap((row) => {
      const val = getRowPropValue(doc, row, dateProp, formulaCache, undefined, externalDbs);
      const range = parseDateRangeValue(val);
      if (!range) {
        undated.push(row);
        return [];
      }
      const hasTime = range.start.length > 10 || (range.end && range.end.length > 10);
      const start = range.start;
      const endIncl = range.end || range.start;
      const accent = getRowAccentColor(doc, row);
      const vars = getNotionColorVars(accent);
      const isDefault = accent === "default";
      const pillBg = isDefault ? "var(--brand-purple-soft)" : vars.bg;
      const pillFg = isDefault ? "var(--brand-purple)" : vars.fg;
      const pillBorder = `color-mix(in oklab, ${pillFg} 28%, transparent)`;
      return [
        {
          id: row.id,
          title: row.icon ? `${row.icon} ${row.title || "Untitled"}` : row.title || "Untitled",
          start: hasTime ? `${start}:00` : start.slice(0, 10),
          end: hasTime ? `${endIncl}:00` : addDaysToYmd(endIncl.slice(0, 10), 1),
          allDay: !hasTime,
          color: pillBg,
          backgroundColor: pillBg,
          borderColor: pillBorder,
          textColor: pillFg,
        },
      ];
    });
    return { events, undatedRows: undated };
  }, [dateProp, doc, externalDbs, formulaCache, rows]);

  if (!dateProp) {
    return (
      <div className="rounded-xl border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
        Add a <strong>Date</strong> property (or timestamp/date formula) to display items on the
        Calendar.
      </div>
    );
  }

  const commitEventDateRange = (
    eventId: string,
    startStr: string,
    endStr?: string,
    allDay = true,
  ) => {
    if (!isEditableDate) return;
    if (!allDay && startStr.includes("T")) {
      const start = startStr.slice(0, 16);
      const end = endStr && endStr.includes("T") ? endStr.slice(0, 16) : "";
      onUpdateValue(eventId, dateProp.id, end && end > start ? `${start}/${end}` : start);
      return;
    }
    const start = startStr.slice(0, 10);
    const endExcl = endStr ? endStr.slice(0, 10) : "";
    const endIncl = endExcl && endExcl > start ? addDaysToYmd(endExcl, -1) : "";
    onUpdateValue(
      eventId,
      dateProp.id,
      endIncl && endIncl !== start ? `${start}/${endIncl}` : start,
    );
  };

  return (
    <div className="flex flex-col gap-2.5">
      {rows.length === 0 && hasActiveFilter && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-surface/60 px-3 py-2 text-xs text-muted-foreground">
          <span>No calendar items match the active search or filters.</span>
          {onClearFilters && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClearFilters}
              className="h-7 text-xs"
            >
              Clear filters
            </Button>
          )}
        </div>
      )}
      <EventCalendar
        availableViews={
          view.calMode === "week"
            ? ["timeGridWeek", "dayGridMonth", "timeGridDay", "listWeek", "multiMonthYear"]
            : undefined
        }
        events={calendarEvents}
        eventColor="var(--brand-purple-soft)"
        eventContrastColor="var(--brand-purple)"
        editable={isEditableDate}
        selectable={!readOnlyMode}
        dayMaxEvents={4}
        height="auto"
        nowIndicator
        addButton={
          readOnlyMode
            ? undefined
            : {
                isPrimary: true,
                text: "New",
                hint: "Add calendar item",
                click: () => onAddRow(isEditableDate ? { [dateProp.id]: todayYmd } : undefined),
              }
        }
        dateClick={(info) => {
          if (readOnlyMode) return;
          onAddRow(isEditableDate ? { [dateProp.id]: info.dateStr.slice(0, 10) } : undefined);
        }}
        eventClick={(info) => {
          onOpenRow(info.event.id);
        }}
        eventDrop={(info) => {
          commitEventDateRange(
            info.event.id,
            info.event.startStr,
            info.event.endStr,
            info.event.allDay,
          );
        }}
        eventResize={(info) => {
          commitEventDateRange(
            info.event.id,
            info.event.startStr,
            info.event.endStr,
            info.event.allDay,
          );
        }}
      />

      {dateProps.length > 1 && onUpdateView && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
          <span>Calendar field:</span>
          {dateProps.map((dp) => (
            <button
              key={dp.id}
              type="button"
              onClick={() => onUpdateView({ dateProp: dp.id })}
              className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                dp.id === dateProp.id
                  ? "border-brand-purple/50 bg-brand-purple-soft text-brand-purple"
                  : "border-border/70 bg-card hover:text-foreground"
              }`}
            >
              {dp.name}
            </button>
          ))}
        </div>
      )}

      {undatedRows.length > 0 && (
        <div className="rounded-xl border border-border/75 bg-surface/40 px-3 py-2 text-xs">
          <button
            type="button"
            onClick={() => setShowUndated((v) => !v)}
            className="flex w-full cursor-pointer items-center justify-between text-left font-medium text-muted-foreground hover:text-foreground"
          >
            <span>No date ({undatedRows.length})</span>
            <PikaIcon
              icon={showUndated ? ChevronDownIcon : ChevronRightIcon}
              className="size-3.5"
              aria-hidden="true"
            />
          </button>
          {showUndated && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {undatedRows.map((r) => (
                <div
                  key={r.id}
                  className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-card px-2 py-1 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => onOpenRow(r.id)}
                    className="inline-flex cursor-pointer items-center gap-1 text-foreground hover:text-brand-purple"
                  >
                    {r.icon && <span>{r.icon}</span>}
                    <span>{r.title || "Untitled"}</span>
                  </button>
                  {isEditableDate && (
                    <button
                      type="button"
                      title={`Schedule ${r.title || "item"} for today`}
                      onClick={() => onUpdateValue(r.id, dateProp.id, todayYmd)}
                      className="ml-1 cursor-pointer rounded bg-surface px-1.5 py-0.5 text-[10px] font-medium text-brand-purple hover:bg-brand-purple-soft"
                    >
                      + Today
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
