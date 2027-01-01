"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, PlusIcon } from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import {
  DbCellValue,
  DbEmptyState,
  getNotionColorVars,
} from "@/components/database/db-cell-renderer";
import {
  type DbExternalDbMap,
  type DbProperty,
  type DbPropValue,
  type DbRow,
  type DbTimelineConfig,
  type DbView,
  formatYmd,
  getRowAccentColor,
  type ModusDatabaseDoc,
  parseDateRangeValue,
} from "@/lib/modus-db";
import {
  buildDbGroups,
  buildSubitemSequence,
  buildSubitemTree,
  getRowBlockers,
  type SubitemSequenceItem,
} from "@/lib/modus-db-features";
import type { FxValue } from "@/lib/modus-db-formula";
import type { VaultFileRecord } from "@/lib/modus-vault";

const TL_UNITS: Record<
  DbTimelineConfig["unit"],
  { label: string; pxPerDay: number; padDays: number; stepDays: number }
> = {
  day: { label: "Day", pxPerDay: 38, padDays: 14, stepDays: 14 },
  week: { label: "Week", pxPerDay: 22, padDays: 28, stepDays: 28 },
  month: { label: "Month", pxPerDay: 9, padDays: 60, stepDays: 60 },
  quarter: { label: "Quarter", pxPerDay: 4, padDays: 120, stepDays: 90 },
  year: { label: "Year", pxPerDay: 1.8, padDays: 240, stepDays: 180 },
};

function parseYmdDayIndex(ymd: string): number {
  const [y, m, d] = ymd.slice(0, 10).split("-").map(Number);
  return Math.round(Date.UTC(y || 2026, (m || 1) - 1, d || 1) / 86400000);
}

function dayIndexToYmd(idx: number): string {
  const d = new Date(idx * 86400000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function getBarSpanForRow(
  row: DbRow,
  startPropId: string,
  endPropId?: string,
): { startIdx: number; endIdx: number } | null {
  const sRange = parseDateRangeValue(row.props[startPropId]);
  if (!sRange) return null;
  const sIdx = parseYmdDayIndex(sRange.start);
  if (endPropId && endPropId !== startPropId) {
    const eRange = parseDateRangeValue(row.props[endPropId]);
    if (eRange) {
      const eIdx = parseYmdDayIndex(eRange.end || eRange.start);
      return eIdx < sIdx ? { startIdx: eIdx, endIdx: sIdx } : { startIdx: sIdx, endIdx: eIdx };
    }
  }
  const eIdx = parseYmdDayIndex(sRange.end || sRange.start);
  return eIdx < sIdx ? { startIdx: eIdx, endIdx: sIdx } : { startIdx: sIdx, endIdx: eIdx };
}

function buildDependencyPath(x1: number, y1: number, x2: number, y2: number, rowH: number): string {
  const k = 10;
  const r = (n: number) => Math.round(n * 10) / 10;
  if (x2 - k >= x1 + k) {
    return `M${r(x1)},${r(y1)}H${r(x1 + k)}V${r(y2)}H${r(x2)}`;
  }
  const midY = y1 + (y2 >= y1 ? 1 : -1) * (rowH / 2);
  return `M${r(x1)},${r(y1)}H${r(x1 + k)}V${r(midY)}H${r(x2 - k)}V${r(y2)}H${r(x2)}`;
}

export interface DbTimelineViewProps {
  doc: ModusDatabaseDoc;
  view: DbView;
  rows: DbRow[];
  hasActiveFilter?: boolean;
  searchActive?: boolean;
  formulaCache?: Map<string, FxValue>;
  externalDbs?: DbExternalDbMap;
  vaultFiles?: VaultFileRecord[];
  readOnlyMode?: boolean;
  onUpdateValue: (rowId: string, propId: string, nextVal: DbPropValue) => void;
  onUpdateTimelineSpan?: (rowId: string, startYmd: string, endYmd: string) => void;
  onLinkDependency?: (predId: string, succId: string) => void;
  onUnlinkDependency?: (predId: string, succId: string) => void;
  onToggleSubOpen?: (rowId: string) => void;
  onUpdateView: (patch: Partial<DbView>) => void;
  onAddRowWithPreset: (preset: Record<string, DbPropValue>) => void;
  onOpenRow: (rowId: string) => void;
  onClearFilters?: () => void;
}

export function DbTimelineView({
  doc,
  view,
  rows,
  hasActiveFilter = false,
  searchActive = false,
  formulaCache,
  externalDbs,
  vaultFiles = [],
  readOnlyMode = false,
  onUpdateValue,
  onUpdateTimelineSpan,
  onLinkDependency,
  onUnlinkDependency,
  onToggleSubOpen,
  onUpdateView,
  onAddRowWithPreset,
  onOpenRow,
  onClearFilters,
}: DbTimelineViewProps) {
  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const barMovedRef = React.useRef(false);
  const wheelPanCooldownRef = React.useRef(0);
  const [todayYmd] = React.useState(() => formatYmd(new Date()));
  const [panDays, setPanDays] = React.useState(0);
  const [timelineNotice, setTimelineNotice] = React.useState("");
  const [dragPreview, setDragPreview] = React.useState<{
    rowId: string;
    startIdx: number;
    endIdx: number;
  } | null>(null);
  const [depLinkDrag, setDepLinkDrag] = React.useState<{
    fromRowId: string;
    fromX: number;
    fromY: number;
    curX: number;
    curY: number;
    hoverRowId: string | null;
  } | null>(null);

  const tlCfg: DbTimelineConfig = view.timeline ?? { unit: "month", showTable: true };
  const unitSpec = TL_UNITS[tlCfg.unit] ?? TL_UNITS.month;
  const dateProps = React.useMemo(() => doc.props.filter((p) => p.type === "date"), [doc.props]);
  const dateProp = dateProps.find((p) => p.id === view.dateProp) ?? dateProps[0] ?? null;
  const endProp =
    tlCfg.endProp && tlCfg.endProp !== dateProp?.id
      ? (dateProps.find((p) => p.id === tlCfg.endProp) ?? null)
      : null;

  const extraSideCols = React.useMemo(
    () =>
      (tlCfg.cols ?? [])
        .map((id) => doc.props.find((p) => p.id === id))
        .filter((p): p is DbProperty => Boolean(p && p.id !== "title")),
    [doc.props, tlCfg.cols],
  );

  const todayIdx = React.useMemo(() => parseYmdDayIndex(todayYmd), [todayYmd]);

  const { rangeStart, totalDays } = React.useMemo(() => {
    let minIdx = todayIdx - unitSpec.padDays + panDays;
    let maxIdx = todayIdx + unitSpec.padDays + panDays;
    if (dateProp) {
      for (const r of rows) {
        const span = getBarSpanForRow(r, dateProp.id, endProp?.id);
        if (!span) continue;
        if (span.startIdx - 10 < minIdx) minIdx = span.startIdx - 10;
        if (span.endIdx + 14 > maxIdx) maxIdx = span.endIdx + 14;
      }
    }
    return { rangeStart: minIdx, totalDays: Math.max(30, maxIdx - minIdx + 1) };
  }, [dateProp, endProp?.id, panDays, rows, todayIdx, unitSpec.padDays]);

  const sideColsW = extraSideCols.length * 105;
  const sideWidth = tlCfg.showTable !== false ? 210 + sideColsW : 0;
  const trackWidth = Math.round(totalDays * unitSpec.pxPerDay);
  const ROW_H = 40;

  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el || panDays !== 0) return;
    const todayOffset = (todayIdx - rangeStart) * unitSpec.pxPerDay;
    el.scrollLeft = Math.max(0, todayOffset - el.clientWidth / 3);
  }, [panDays, rangeStart, todayIdx, unitSpec.pxPerDay]);

  // Swap vertical mouse-wheel scrolling to horizontal left-right panning over the Timeline grid
  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const targetEl = e.target instanceof HTMLElement ? e.target : null;
      const inSidebar = Boolean(targetEl?.closest("[data-tl-sidebar='true']"));
      const hasVerticalOverflow = el.scrollHeight > el.clientHeight + 2;

      // Keep vertical scroll inside the frozen Task column when tall; Shift+Wheel always pans horizontally
      if (
        inSidebar &&
        hasVerticalOverflow &&
        !e.shiftKey &&
        Math.abs(e.deltaY) >= Math.abs(e.deltaX)
      ) {
        return;
      }

      const scale = e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? el.clientWidth * 0.85 : 1;
      const dx = e.deltaX * scale;
      const dy = e.deltaY * scale;
      const deltaPx = Math.abs(dx) > Math.abs(dy) ? dx : dy;
      if (deltaPx === 0) return;

      e.preventDefault();
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      const nextScroll = el.scrollLeft + deltaPx;
      const now = Date.now();
      const step = Math.max(7, Math.round(unitSpec.stepDays / 2));

      if (nextScroll < -2 && now - wheelPanCooldownRef.current > 140) {
        wheelPanCooldownRef.current = now;
        setPanDays((d) => d - step);
        window.requestAnimationFrame(() => {
          el.scrollLeft = Math.max(0, step * unitSpec.pxPerDay + deltaPx);
        });
        return;
      }

      if (nextScroll > maxScroll + 2 && now - wheelPanCooldownRef.current > 140) {
        wheelPanCooldownRef.current = now;
        setPanDays((d) => d + step);
        return;
      }

      el.scrollLeft = Math.max(0, Math.min(maxScroll, nextScroll));
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [unitSpec.pxPerDay, unitSpec.stepDays]);

  const subTree = React.useMemo(() => buildSubitemTree(doc), [doc]);
  const groupProp = React.useMemo(
    () => (view.group ? (doc.props.find((p) => p.id === view.group) ?? null) : null),
    [doc.props, view.group],
  );

  const timelineItems = React.useMemo(() => {
    if (groupProp) {
      const buckets = buildDbGroups(doc, groupProp, view.groupCfg ?? {}, rows, {
        formulaCache,
        externalDbs,
      });
      const out: Array<
        { kind: "group"; label: string; key: string } | { kind: "row"; seq: SubitemSequenceItem }
      > = [];
      for (const g of buckets) {
        out.push({ kind: "group", label: g.label, key: g.key });
        for (const r of g.rows) {
          out.push({
            kind: "row",
            seq: { type: "row", row: r, depth: 0, kidsCount: 0, open: false, ghost: false },
          });
        }
      }
      return out;
    }
    if (tlCfg.showTable === false) {
      return rows.map((r) => ({
        kind: "row" as const,
        seq: { type: "row" as const, row: r, depth: 0, kidsCount: 0, open: false, ghost: false },
      }));
    }
    return buildSubitemSequence(doc, view, rows, {
      allowGhostParents: true,
      includeAddRow: false,
      searchActive,
    })
      .filter((s) => s.type === "row" && Boolean(s.row))
      .map((seq) => ({ kind: "row" as const, seq }));
  }, [doc, externalDbs, formulaCache, groupProp, rows, searchActive, tlCfg.showTable, view]);

  // Row index map for orthogonal dependency SVG arrows
  const rowIndexMap = React.useMemo(() => {
    const map = new Map<string, number>();
    timelineItems.forEach((item, idx) => {
      if (item.kind === "row" && item.seq.row) map.set(item.seq.row.id, idx);
    });
    return map;
  }, [timelineItems]);

  if (!dateProp) {
    return (
      <div className="rounded-xl border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
        Add a <strong>Date</strong> property to display items on the Timeline.
      </div>
    );
  }

  const commitSpan = (rowId: string, startIdx: number, endIdx: number) => {
    const startYmd = dayIndexToYmd(startIdx);
    const endYmd = dayIndexToYmd(endIdx);
    if (onUpdateTimelineSpan) {
      onUpdateTimelineSpan(rowId, startYmd, endYmd);
      return;
    }
    if (endProp) {
      onUpdateValue(rowId, dateProp.id, startYmd);
      onUpdateValue(rowId, endProp.id, endYmd);
    } else {
      onUpdateValue(rowId, dateProp.id, endYmd !== startYmd ? `${startYmd}/${endYmd}` : startYmd);
    }
  };

  const ticks = Array.from({ length: totalDays }, (_, i) => {
    const idx = rangeStart + i;
    const d = new Date(idx * 86400000);
    const dayOfMonth = d.getUTCDate();
    const isMonthStart = dayOfMonth === 1;
    const isQuarterStart = isMonthStart && d.getUTCMonth() % 3 === 0;
    const showLabel =
      tlCfg.unit === "day" ||
      (tlCfg.unit === "week" && (dayOfMonth === 1 || d.getUTCDay() === 1)) ||
      (tlCfg.unit === "month" && isMonthStart) ||
      (tlCfg.unit === "quarter" && isMonthStart) ||
      (tlCfg.unit === "year" && isQuarterStart);
    return {
      idx,
      left: i * unitSpec.pxPerDay,
      isWeekend: d.getUTCDay() === 0 || d.getUTCDay() === 6,
      isMonthStart,
      label: showLabel
        ? isMonthStart
          ? d.toLocaleDateString(
              undefined,
              tlCfg.unit === "year" || tlCfg.unit === "quarter"
                ? { month: "short", year: "2-digit", timeZone: "UTC" }
                : { month: "short", day: "numeric", timeZone: "UTC" },
            )
          : String(dayOfMonth)
        : "",
    };
  });

  const startBarDrag = (
    e: React.PointerEvent,
    row: DbRow,
    mode: "move" | "left" | "right",
    origStart: number,
    origEnd: number,
  ) => {
    if (readOnlyMode) return;
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    let curStart = origStart;
    let curEnd = origEnd;
    let canceled = false;
    barMovedRef.current = false;
    setDragPreview({ rowId: row.id, startIdx: origStart, endIdx: origEnd });

    const onMove = (ev: PointerEvent) => {
      if (canceled) return;
      if (Math.abs(ev.clientX - x0) > 4) barMovedRef.current = true;
      const deltaDays = Math.round((ev.clientX - x0) / unitSpec.pxPerDay);
      if (mode === "move") {
        curStart = origStart + deltaDays;
        curEnd = origEnd + deltaDays;
      } else if (mode === "left") {
        curStart = Math.min(origEnd, origStart + deltaDays);
        curEnd = origEnd;
      } else {
        curStart = origStart;
        curEnd = Math.max(origStart, origEnd + deltaDays);
      }
      setDragPreview({ rowId: row.id, startIdx: curStart, endIdx: curEnd });
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("keydown", onKey, true);
      setDragPreview(null);
      window.requestAnimationFrame(() => {
        barMovedRef.current = false;
      });
    };

    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        canceled = true;
        cleanup();
      }
    };

    const onUp = () => {
      cleanup();
      if (!canceled && (curStart !== origStart || curEnd !== origEnd)) {
        commitSpan(row.id, curStart, curEnd);
        setTimelineNotice(
          `Updated ${row.title || "Untitled"} to ${dayIndexToYmd(curStart)} through ${dayIndexToYmd(curEnd)}`,
        );
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("keydown", onKey, true);
  };

  const startDepDotDrag = (e: React.PointerEvent, fromRowId: string, xPx: number, yPx: number) => {
    if (readOnlyMode || !onLinkDependency) return;
    e.preventDefault();
    e.stopPropagation();
    let latestTarget: string | null = null;
    setDepLinkDrag({ fromRowId, fromX: xPx, fromY: yPx, curX: xPx, curY: yPx, hoverRowId: null });

    const onMove = (ev: PointerEvent) => {
      const container = scrollRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const curX = ev.clientX - rect.left + container.scrollLeft - sideWidth;
      const curY = ev.clientY - rect.top + container.scrollTop - 36;
      const el = document
        .elementFromPoint(ev.clientX, ev.clientY)
        ?.closest<HTMLElement>("[data-tl-row]");
      const targetId = el?.dataset.tlRow ?? null;
      latestTarget = targetId && targetId !== fromRowId ? targetId : null;
      setDepLinkDrag({
        fromRowId,
        fromX: xPx,
        fromY: yPx,
        curX,
        curY,
        hoverRowId: latestTarget,
      });
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("keydown", onKey, true);
      setDepLinkDrag(null);
    };

    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        latestTarget = null;
        cleanup();
      }
    };

    const onUp = () => {
      const target = latestTarget;
      cleanup();
      if (target) onLinkDependency(fromRowId, target);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("keydown", onKey, true);
  };

  const todayLeftPx = (todayIdx - rangeStart) * unitSpec.pxPerDay;
  const showDeps = Boolean(doc.deps && tlCfg.showDeps !== false);
  const unitOrder: DbTimelineConfig["unit"][] = ["year", "quarter", "month", "week", "day"];

  const jumpToToday = () => {
    setPanDays(0);
    const el = scrollRef.current;
    if (el) {
      el.scrollTo({
        left: Math.max(0, todayLeftPx - el.clientWidth / 3),
        behavior: "smooth",
      });
    }
    setTimelineNotice("Centered timeline on Today");
  };

  const handleViewportKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable)
    ) {
      return;
    }

    const el = scrollRef.current;
    if (!el) return;

    // Only capture ArrowLeft/ArrowRight on viewport itself (bars & handles handle their own arrows)
    if (e.target === el && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      const pxStep = e.shiftKey ? 280 : 110;
      const dir = e.key === "ArrowLeft" ? -1 : 1;
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      if (dir < 0 && el.scrollLeft <= 2) {
        setPanDays((d) => d - unitSpec.stepDays);
      } else if (dir > 0 && el.scrollLeft >= maxScroll - 2) {
        setPanDays((d) => d + unitSpec.stepDays);
      } else {
        el.scrollBy({ left: dir * pxStep, behavior: "smooth" });
      }
      return;
    }

    if (e.key === "[" || e.key === "]") {
      e.preventDefault();
      const step = e.key === "[" ? -unitSpec.stepDays : unitSpec.stepDays;
      setPanDays((d) => d + step);
      setTimelineNotice(step < 0 ? "Panned timeline backward" : "Panned timeline forward");
    } else if (e.key === "t" || e.key === "T" || (e.target === el && e.key === "Home")) {
      e.preventDefault();
      jumpToToday();
    } else if (e.key === "+" || e.key === "=") {
      const idx = unitOrder.indexOf(tlCfg.unit);
      if (idx < unitOrder.length - 1) {
        e.preventDefault();
        const nextUnit = unitOrder[idx + 1];
        onUpdateView({ timeline: { ...tlCfg, unit: nextUnit } });
        setTimelineNotice(`Zoomed timeline to ${TL_UNITS[nextUnit].label}`);
      }
    } else if (e.key === "-" || e.key === "_") {
      const idx = unitOrder.indexOf(tlCfg.unit);
      if (idx > 0) {
        e.preventDefault();
        const nextUnit = unitOrder[idx - 1];
        onUpdateView({ timeline: { ...tlCfg, unit: nextUnit } });
        setTimelineNotice(`Zoomed timeline to ${TL_UNITS[nextUnit].label}`);
      }
    } else if (!readOnlyMode && e.target === el && (e.key === "n" || e.key === "N")) {
      e.preventDefault();
      onAddRowWithPreset({ [dateProp.id]: todayYmd });
    }
  };

  return (
    <section aria-label="Timeline database view" className="flex flex-col gap-2">
      <div className="sr-only" aria-live="polite">
        {timelineNotice}
      </div>

      {/* Timeline Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {(Object.keys(TL_UNITS) as DbTimelineConfig["unit"][]).map((unit) => (
            <button
              key={unit}
              type="button"
              aria-pressed={tlCfg.unit === unit}
              onClick={() => {
                onUpdateView({ timeline: { ...tlCfg, unit } });
                setTimelineNotice(`Switched timeline scale to ${TL_UNITS[unit].label}`);
              }}
              className={`cursor-pointer rounded-md border px-2 py-1 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple ${
                tlCfg.unit === unit
                  ? "border-brand-purple/50 bg-brand-purple-soft text-brand-purple"
                  : "border-border bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              {TL_UNITS[unit].label}
            </button>
          ))}
          <div className="ml-1 flex items-center gap-0.5">
            <button
              type="button"
              title="Pan backward ([)"
              aria-label="Pan backward"
              onClick={() => {
                setPanDays((d) => d - unitSpec.stepDays);
                setTimelineNotice("Panned timeline backward");
              }}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple"
            >
              <PikaIcon icon={ChevronLeftIcon} className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              title="Center on Today (T)"
              onClick={jumpToToday}
              className="cursor-pointer rounded-md border border-border bg-card px-2 py-1 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple"
            >
              Today
            </button>
            <button
              type="button"
              title="Pan forward (])"
              aria-label="Pan forward"
              onClick={() => {
                setPanDays((d) => d + unitSpec.stepDays);
                setTimelineNotice("Panned timeline forward");
              }}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple"
            >
              <PikaIcon icon={ChevronRightIcon} className="size-3.5" aria-hidden="true" />
            </button>
          </div>
          <span className="hidden text-[11px] text-muted-foreground/80 lg:inline">
            Scroll wheel pans left/right · ←/→ pan · +/− zoom · T today
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {dateProps.length > 1 && (
            <NativeSelect
              size="sm"
              aria-label="End date property"
              value={tlCfg.endProp ?? ""}
              onChange={(e) =>
                onUpdateView({
                  timeline: { ...tlCfg, endProp: e.target.value || undefined },
                })
              }
              className="h-7 text-xs"
            >
              <NativeSelectOption value="">Single range ({dateProp.name})</NativeSelectOption>
              {dateProps
                .filter((p) => p.id !== dateProp.id)
                .map((p) => (
                  <NativeSelectOption key={p.id} value={p.id}>
                    End: {p.name}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              onUpdateView({ timeline: { ...tlCfg, showTable: tlCfg.showTable === false } })
            }
            className="h-7 text-xs"
          >
            {tlCfg.showTable !== false ? "Hide sidebar" : "Show sidebar"}
          </Button>
          {!readOnlyMode && (
            <Button
              type="button"
              size="sm"
              onClick={() => onAddRowWithPreset({ [dateProp.id]: todayYmd })}
              className="h-7 gap-1 bg-brand-purple px-2.5 text-xs text-brand-purple-foreground hover:bg-brand-purple/90"
            >
              <PikaIcon icon={PlusIcon} className="size-3" aria-hidden="true" />
              <span>New</span>
            </Button>
          )}
        </div>
      </div>

      {/* Gantt Grid (Wheel pans left/right; Shift+Wheel always horizontal) */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex */}
      <div
        ref={scrollRef}
        tabIndex={0}
        onKeyDown={handleViewportKeyDown}
        aria-label="Timeline canvas. Scroll mouse wheel to pan left and right. Use Arrow keys to scroll, Plus and Minus to zoom, and T for Today."
        className="relative max-h-[calc(100vh-18rem)] w-full overflow-auto rounded-xl border border-border/80 bg-card focus-visible:outline-2 focus-visible:outline-brand-purple"
      >
        <div style={{ width: `${sideWidth + trackWidth}px`, minWidth: "100%" }}>
          {/* Timeline Header */}
          <div className="sticky top-0 z-20 flex h-9 border-b border-border/80 bg-surface/95 text-[11px] font-medium text-muted-foreground backdrop-blur-sm">
            {sideWidth > 0 && (
              <div
                data-tl-sidebar="true"
                style={{ width: `${sideWidth}px`, minWidth: `${sideWidth}px` }}
                className="sticky left-0 z-30 flex items-center border-r border-border bg-surface px-3 font-medium shadow-[2px_0_6px_-2px_oklch(0_0_0/0.06)]"
              >
                <span className="w-46.25 shrink-0 truncate">{doc.props[0]?.name ?? "Task"}</span>
                {extraSideCols.map((col) => (
                  <span key={col.id} className="w-26.25 shrink-0 truncate pl-2">
                    {col.name}
                  </span>
                ))}
              </div>
            )}
            <div className="relative flex-1" style={{ width: `${trackWidth}px` }}>
              {ticks.map((t) =>
                t.label ? (
                  <div
                    key={t.idx}
                    style={{ left: `${t.left}px` }}
                    className={`absolute inset-y-0 flex items-center border-l pl-1.5 text-[10px] tabular-nums whitespace-nowrap ${
                      t.isMonthStart
                        ? "border-border font-semibold text-foreground"
                        : "border-border/40"
                    }`}
                  >
                    {t.label}
                  </div>
                ) : null,
              )}
            </div>
          </div>

          {timelineItems.length === 0 ? (
            <DbEmptyState
              hasActiveFilter={hasActiveFilter}
              itemLabel="timeline item"
              onAddRow={
                readOnlyMode ? undefined : () => onAddRowWithPreset({ [dateProp.id]: todayYmd })
              }
              onClearFilters={onClearFilters}
            />
          ) : (
            <div className="relative">
              {/* Orthogonal Dependency SVG Overlay */}
              {showDeps && doc.deps && (
                <svg
                  style={{
                    left: `${sideWidth}px`,
                    width: `${trackWidth}px`,
                    height: `${timelineItems.length * ROW_H}px`,
                  }}
                  className="pointer-events-none absolute top-0 z-10"
                >
                  {timelineItems.map((item) => {
                    if (item.kind !== "row" || !item.seq.row) return null;
                    const pred = item.seq.row;
                    const predIdx = rowIndexMap.get(pred.id);
                    const predSpan = getBarSpanForRow(pred, dateProp.id, endProp?.id);
                    if (predIdx === undefined || !predSpan) return null;
                    const succIds = Array.isArray(pred.props[doc.deps!.blockingProp])
                      ? (pred.props[doc.deps!.blockingProp] as string[])
                      : [];
                    return succIds.map((sid) => {
                      const succ = rows.find((r) => r.id === sid);
                      const succIdx = rowIndexMap.get(sid);
                      const succSpan = succ
                        ? getBarSpanForRow(succ, dateProp.id, endProp?.id)
                        : null;
                      if (!succ || succIdx === undefined || !succSpan) return null;
                      const x1 = (predSpan.endIdx + 1 - rangeStart) * unitSpec.pxPerDay;
                      const y1 = predIdx * ROW_H + ROW_H / 2;
                      const x2 = (succSpan.startIdx - rangeStart) * unitSpec.pxPerDay;
                      const y2 = succIdx * ROW_H + ROW_H / 2;
                      const conflict = succSpan.startIdx <= predSpan.endIdx;
                      const d = buildDependencyPath(x1, y1, x2, y2, ROW_H);
                      return (
                        <g
                          key={`${pred.id}->${sid}`}
                          onClick={(e) => {
                            if (readOnlyMode || !onUnlinkDependency) return;
                            e.stopPropagation();
                            onUnlinkDependency(pred.id, sid);
                          }}
                          className="pointer-events-auto cursor-pointer"
                        >
                          <title>
                            {pred.title || "Untitled"} → {succ.title || "Untitled"}
                            {conflict ? " (Overlapping)" : ""}
                            {!readOnlyMode ? " · Click to unlink" : ""}
                          </title>
                          <path d={d} fill="none" stroke="transparent" strokeWidth={10} />
                          <path
                            d={d}
                            fill="none"
                            stroke={conflict ? "var(--destructive)" : "var(--brand-purple)"}
                            strokeWidth={1.6}
                            strokeOpacity={0.8}
                          />
                          <path
                            d={`M${Math.round(x2)},${Math.round(y2)}l-5,-3.5v7z`}
                            fill={conflict ? "var(--destructive)" : "var(--brand-purple)"}
                          />
                        </g>
                      );
                    });
                  })}
                  {depLinkDrag && (
                    <path
                      d={`M${depLinkDrag.fromX},${depLinkDrag.fromY}L${depLinkDrag.curX},${depLinkDrag.curY}`}
                      fill="none"
                      stroke="var(--brand-purple)"
                      strokeWidth={2}
                      strokeDasharray="4 3"
                    />
                  )}
                </svg>
              )}

              {timelineItems.map((item) => {
                if (item.kind === "group") {
                  return (
                    <div
                      key={`tl-grp-${item.key}`}
                      style={{ height: `${ROW_H}px` }}
                      className="flex items-center border-b border-border/60 bg-surface/50 px-3 text-xs font-semibold text-foreground"
                    >
                      <span className="sticky left-3">{item.label}</span>
                    </div>
                  );
                }

                const row = item.seq.row!;
                const preview = dragPreview?.rowId === row.id ? dragPreview : null;
                const liveSpan = getBarSpanForRow(row, dateProp.id, endProp?.id);
                const startIdx = preview?.startIdx ?? liveSpan?.startIdx ?? null;
                const endIdx = preview?.endIdx ?? liveSpan?.endIdx ?? null;
                const accent = getRowAccentColor(doc, row);
                const vars = getNotionColorVars(accent);
                const barLeft = startIdx !== null ? (startIdx - rangeStart) * unitSpec.pxPerDay : 0;
                const barWidth =
                  startIdx !== null && endIdx !== null
                    ? Math.max(18, (endIdx - startIdx + 1) * unitSpec.pxPerDay)
                    : 0;
                const isDepHovered = depLinkDrag?.hoverRowId === row.id;
                const blockers = getRowBlockers(doc, row);

                return (
                  <div
                    key={row.id}
                    data-tl-row={row.id}
                    style={{ height: `${ROW_H}px` }}
                    className={`group flex border-b border-border/50 hover:bg-surface/40 ${
                      isDepHovered ? "bg-brand-purple-soft/50" : ""
                    }`}
                  >
                    {sideWidth > 0 && (
                      <div
                        data-tl-sidebar="true"
                        style={{ width: `${sideWidth}px`, minWidth: `${sideWidth}px` }}
                        className="sticky left-0 z-10 flex items-center border-r border-border/70 bg-card px-2.5 text-xs"
                      >
                        <div
                          style={{ paddingLeft: `${item.seq.depth * 14}px` }}
                          className="flex w-48.75 shrink-0 items-center gap-1"
                        >
                          {subTree &&
                            !groupProp &&
                            (item.seq.kidsCount > 0 || (onToggleSubOpen && !readOnlyMode)) && (
                              <button
                                type="button"
                                onClick={() => onToggleSubOpen?.(row.id)}
                                className={`inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-foreground ${
                                  item.seq.kidsCount === 0 ? "opacity-0 group-hover:opacity-70" : ""
                                }`}
                              >
                                <PikaIcon
                                  icon={item.seq.open ? ChevronDownIcon : ChevronRightIcon}
                                  className="size-3"
                                />
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() => onOpenRow(row.id)}
                            className="flex min-w-0 flex-1 cursor-pointer items-center gap-1 truncate text-left font-medium text-foreground hover:text-brand-purple"
                          >
                            {row.icon && <span className="shrink-0">{row.icon}</span>}
                            <span className="truncate">{row.title || "Untitled"}</span>
                          </button>
                          {blockers.length > 0 && (
                            <span
                              title={`Blocked by ${blockers.map((b) => b.title || "Untitled").join(", ")}`}
                              className="shrink-0 text-[10px] text-destructive"
                            >
                              !
                            </span>
                          )}
                        </div>
                        {extraSideCols.map((col) => (
                          <div key={col.id} className="w-26.25 shrink-0 truncate pl-2">
                            <DbCellValue
                              doc={doc}
                              row={row}
                              prop={col}
                              compact
                              readOnlyMode={readOnlyMode}
                              formulaCache={formulaCache}
                              externalDbs={externalDbs}
                              vaultFiles={vaultFiles}
                              onUpdateValue={onUpdateValue}
                              onOpenRow={onOpenRow}
                              onOpenVaultNote={() => {}}
                            />
                          </div>
                        ))}
                      </div>
                    )}

                    <div
                      onClick={(e) => {
                        if (readOnlyMode || startIdx !== null) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const clickIdx =
                          rangeStart + Math.floor((e.clientX - rect.left) / unitSpec.pxPerDay);
                        const ymd = dayIndexToYmd(clickIdx);
                        onUpdateValue(row.id, dateProp.id, ymd);
                      }}
                      className={`relative flex-1 ${startIdx === null && !readOnlyMode ? "cursor-crosshair" : ""}`}
                      style={{ width: `${trackWidth}px` }}
                    >
                      {todayLeftPx >= 0 && todayLeftPx <= trackWidth && (
                        <div
                          style={{ left: `${todayLeftPx}px` }}
                          className="pointer-events-none absolute inset-y-0 z-0 w-px bg-destructive/65"
                        />
                      )}

                      {startIdx !== null && endIdx !== null ? (
                        <div
                          style={{
                            left: `${barLeft}px`,
                            width: `${barWidth}px`,
                            backgroundColor: vars.bg,
                            color: vars.fg,
                            borderColor: vars.fg,
                          }}
                          className="group/bar absolute top-1.5 z-10 flex h-7 items-center rounded-md border text-[11px] font-medium shadow-2xs select-none"
                        >
                          {!readOnlyMode && (
                            <button
                              type="button"
                              aria-label={`Resize start date for ${row.title || "Untitled"}`}
                              title="Drag or use Arrow Left/Right to change start date"
                              onPointerDown={(e) => startBarDrag(e, row, "left", startIdx, endIdx)}
                              onKeyDown={(e) => {
                                if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  const delta =
                                    (e.key === "ArrowLeft" ? -1 : 1) * (e.altKey ? 7 : 1);
                                  const nextStart = Math.min(endIdx, startIdx + delta);
                                  if (nextStart !== startIdx) {
                                    commitSpan(row.id, nextStart, endIdx);
                                    setTimelineNotice(
                                      `Start date updated to ${dayIndexToYmd(nextStart)}`,
                                    );
                                  }
                                }
                              }}
                              className="absolute inset-y-0 left-0 z-10 w-2 cursor-ew-resize rounded-l-md border-0 bg-transparent p-0 hover:bg-current/25 focus-visible:bg-current/25 focus-visible:outline-2 focus-visible:outline-brand-purple"
                            />
                          )}
                          <button
                            type="button"
                            onPointerDown={(e) => startBarDrag(e, row, "move", startIdx, endIdx)}
                            onClick={() => {
                              if (!barMovedRef.current) onOpenRow(row.id);
                            }}
                            onKeyDown={(e) => {
                              if (readOnlyMode) return;
                              if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                                e.preventDefault();
                                e.stopPropagation();
                                const step = (e.key === "ArrowLeft" ? -1 : 1) * (e.altKey ? 7 : 1);
                                if (e.shiftKey) {
                                  const nextEnd = Math.max(startIdx, endIdx + step);
                                  commitSpan(row.id, startIdx, nextEnd);
                                  setTimelineNotice(
                                    `Resized ${row.title || "Untitled"} to end ${dayIndexToYmd(nextEnd)}`,
                                  );
                                } else {
                                  commitSpan(row.id, startIdx + step, endIdx + step);
                                  setTimelineNotice(
                                    `Moved ${row.title || "Untitled"} to ${dayIndexToYmd(startIdx + step)}`,
                                  );
                                }
                              }
                            }}
                            aria-label={`${row.title || "Untitled"} (${dayIndexToYmd(startIdx)} to ${dayIndexToYmd(endIdx)}). Press Enter to open, Arrow keys to move, Shift plus Arrow keys to resize.`}
                            title={`${row.title || "Untitled"} (${dayIndexToYmd(startIdx)} → ${dayIndexToYmd(endIdx)}) · Drag or use ←/→`}
                            className="flex h-full w-full cursor-grab items-center rounded-md border-0 bg-transparent px-2 text-left text-inherit active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-brand-purple"
                          >
                            <span
                              className={
                                barWidth < 52
                                  ? "ml-1.5 whitespace-nowrap text-foreground"
                                  : "truncate"
                              }
                            >
                              {row.icon ? `${row.icon} ` : ""}
                              {row.title || "Untitled"}
                            </span>
                          </button>
                          {!readOnlyMode && (
                            <button
                              type="button"
                              aria-label={`Resize end date for ${row.title || "Untitled"}`}
                              title="Drag or use Arrow Left/Right to change end date"
                              onPointerDown={(e) => startBarDrag(e, row, "right", startIdx, endIdx)}
                              onKeyDown={(e) => {
                                if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  const delta =
                                    (e.key === "ArrowLeft" ? -1 : 1) * (e.altKey ? 7 : 1);
                                  const nextEnd = Math.max(startIdx, endIdx + delta);
                                  if (nextEnd !== endIdx) {
                                    commitSpan(row.id, startIdx, nextEnd);
                                    setTimelineNotice(
                                      `End date updated to ${dayIndexToYmd(nextEnd)}`,
                                    );
                                  }
                                }
                              }}
                              className="absolute inset-y-0 right-0 z-10 w-2 cursor-ew-resize rounded-r-md border-0 bg-transparent p-0 hover:bg-current/25 focus-visible:bg-current/25 focus-visible:outline-2 focus-visible:outline-brand-purple"
                            />
                          )}
                          {!readOnlyMode && onLinkDependency && doc.deps && (
                            <button
                              type="button"
                              aria-label={`Link dependency from ${row.title || "item"}`}
                              title="Drag to another row to link dependency"
                              onPointerDown={(e) => {
                                const rowIdx = rowIndexMap.get(row.id) ?? 0;
                                startDepDotDrag(
                                  e,
                                  row.id,
                                  barLeft + barWidth + 4,
                                  rowIdx * ROW_H + ROW_H / 2,
                                );
                              }}
                              className="absolute -right-2.5 z-20 size-3 cursor-crosshair rounded-full border border-brand-purple bg-card opacity-0 transition-opacity group-hover/bar:opacity-100 group-focus-within/bar:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-brand-purple"
                            />
                          )}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (readOnlyMode) onOpenRow(row.id);
                            else onUpdateValue(row.id, dateProp.id, todayYmd);
                          }}
                          className="absolute inset-y-1.5 left-3 cursor-pointer rounded px-2 text-[11px] text-muted-foreground/70 hover:bg-surface hover:text-brand-purple"
                        >
                          {readOnlyMode ? "No date" : "+ Schedule today"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
