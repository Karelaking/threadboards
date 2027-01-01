"use client";

import * as React from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { PikaIcon } from "@pikaicons/react";
import { ChevronDownIcon, ChevronRightIcon } from "@pikaicons/core-free";

import { DbEmptyState, DbOptionPill } from "@/components/database/db-cell-renderer";
import { BoardCardContent } from "@/components/database/board/db-board-card";
import { DroppableBoardCell } from "@/components/database/board/db-board-column";
import type { DbBoardViewProps } from "@/components/database/board/board.types";
import { getVisibleProps } from "@/lib/modus-db";
import {
  buildDbGroups,
  buildSubitemTree,
  type DbGroupBucket,
  getGroupValueForDrop,
} from "@/lib/modus-db-features";

export type { DbBoardViewProps };

export function DbBoardView({
  doc,
  view,
  rows,
  hasActiveFilter = false,
  formulaCache,
  externalDbs,
  vaultFiles,
  readOnlyMode = false,
  onUpdateValue,
  onAddOption,
  onChangeOptionColor,
  onAddRowWithPreset,
  onOpenRow,
  onDuplicateRow,
  onDeleteRow,
  onAddSubitem,
  onOpenVaultNote,
  onUpdateView,
  onExecuteButton,
  onUpdatePeople,
  onCreateLinkedRow,
  onClearFilters,
}: DbBoardViewProps) {
  const [activeDrag, setActiveDrag] = React.useState<{
    rowId: string;
    gKey: string;
    sKey?: string;
  } | null>(null);
  const [boardNotice, setBoardNotice] = React.useState("");
  const boardScrollRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const el = boardScrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.shiftKey && e.deltaY !== 0 && el.scrollWidth > el.clientWidth) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const groupProp = React.useMemo(
    () =>
      doc.props.find((p) => p.id === view.group) ??
      doc.props.find((p) => p.type === "status" || p.type === "select") ??
      null,
    [doc.props, view.group],
  );
  const subGroupProp = React.useMemo(
    () =>
      view.subGroup && view.subGroup !== groupProp?.id
        ? (doc.props.find((p) => p.id === view.subGroup) ?? null)
        : null,
    [doc.props, groupProp?.id, view.subGroup],
  );

  const groupCfg = view.groupCfg ?? (view.groupByStatusGroup ? { by: "group" as const } : {});

  const cardProps = React.useMemo(
    () =>
      getVisibleProps(doc, view).filter(
        (p) =>
          p.type !== "title" &&
          (p.id !== groupProp?.id || groupCfg.by === "group") &&
          p.id !== subGroupProp?.id,
      ),
    [doc, groupCfg.by, groupProp?.id, subGroupProp?.id, view],
  );

  const buckets = React.useMemo(() => {
    if (!groupProp) return [];
    return buildDbGroups(doc, groupProp, groupCfg, rows, {
      includeEmptyBucket: true,
      emptyFirst: true,
      formulaCache,
      externalDbs,
    });
  }, [doc, externalDbs, formulaCache, groupCfg, groupProp, rows]);

  const swimlanes = React.useMemo(() => {
    if (!subGroupProp) return [];
    return buildDbGroups(doc, subGroupProp, view.subGroupCfg ?? {}, rows, {
      includeEmptyBucket: true,
      emptyFirst: false,
      formulaCache,
      externalDbs,
    });
  }, [doc, externalDbs, formulaCache, rows, subGroupProp, view.subGroupCfg]);

  const subTree = React.useMemo(() => buildSubitemTree(doc), [doc]);
  const doneProp = React.useMemo(
    () =>
      doc.props.find((p) => p.type === "status") ?? doc.props.find((p) => p.type === "checkbox"),
    [doc.props],
  );

  if (!groupProp) {
    return (
      <div className="rounded-xl border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
        Select a property to group by in View Settings or add a Status / Select field.
      </div>
    );
  }

  const activeDragRow = activeDrag ? (rows.find((r) => r.id === activeDrag.rowId) ?? null) : null;

  const parseDropKey = (id: string): { gKey: string; sKey?: string } => {
    const clean = id.includes("::") ? id.split("::")[0] : id;
    const sep = clean.indexOf("@@");
    if (sep >= 0) return { gKey: clean.slice(0, sep), sKey: clean.slice(sep + 2) };
    return { gKey: clean };
  };

  const handleDragStart = (event: DragStartEvent) => {
    const raw = String(event.active.id);
    const [dropPart, rowId] = raw.split("::");
    const parsed = parseDropKey(dropPart);
    setActiveDrag({ rowId, gKey: parsed.gKey, sKey: parsed.sKey });
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const prevDrag = activeDrag;
    setActiveDrag(null);
    const overId = event.over?.id ? String(event.over.id) : null;
    if (!overId || !prevDrag) return;
    const row = rows.find((r) => r.id === prevDrag.rowId);
    if (!row) return;
    const target = parseDropKey(overId);
    const nextGroupVal = getGroupValueForDrop(
      doc,
      row,
      groupProp,
      groupCfg,
      target.gKey,
      prevDrag.gKey,
      externalDbs,
    );
    if (nextGroupVal !== undefined) {
      onUpdateValue(row.id, groupProp.id, nextGroupVal);
      const destBucket = buckets.find((b) => b.key === target.gKey);
      setBoardNotice(`Moved ${row.title || "Untitled"} to ${destBucket?.label || "column"}`);
    }
    if (subGroupProp && target.sKey !== undefined) {
      const nextSubVal = getGroupValueForDrop(
        doc,
        row,
        subGroupProp,
        view.subGroupCfg ?? {},
        target.sKey,
        prevDrag.sKey,
        externalDbs,
      );
      if (nextSubVal !== undefined) {
        onUpdateValue(row.id, subGroupProp.id, nextSubVal);
      }
    }
  };

  const toggleSwimFold = (swimKey: string) => {
    if (!onUpdateView) return;
    const cur = new Set(view.subGroupCfg?.collapsed ?? []);
    if (cur.has(swimKey)) cur.delete(swimKey);
    else cur.add(swimKey);
    onUpdateView({
      subGroupCfg: { ...view.subGroupCfg, collapsed: Array.from(cur) },
    });
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      accessibility={{
        screenReaderInstructions: {
          draggable:
            "To pick up a card, press Space or Enter. Use Arrow keys to move between columns, then press Space or Enter to drop, or Escape to cancel.",
        },
        announcements: {
          onDragStart({ active }) {
            const [, rowId] = String(active.id).split("::");
            const r = rows.find((x) => x.id === rowId);
            return `Picked up card ${r?.title || "Untitled"}.`;
          },
          onDragOver({ active, over }) {
            if (!over) return;
            const [, rowId] = String(active.id).split("::");
            const r = rows.find((x) => x.id === rowId);
            const target = parseDropKey(String(over.id));
            const bucket = buckets.find((b) => b.key === target.gKey);
            return `Card ${r?.title || "Untitled"} is over ${bucket?.label || "column"}.`;
          },
          onDragEnd({ active, over }) {
            const [, rowId] = String(active.id).split("::");
            const r = rows.find((x) => x.id === rowId);
            if (!over) return `Canceled moving card ${r?.title || "Untitled"}.`;
            const target = parseDropKey(String(over.id));
            const bucket = buckets.find((b) => b.key === target.gKey);
            return `Moved card ${r?.title || "Untitled"} to ${bucket?.label || "column"}.`;
          },
          onDragCancel({ active }) {
            const [, rowId] = String(active.id).split("::");
            const r = rows.find((x) => x.id === rowId);
            return `Stopped dragging card ${r?.title || "Untitled"}.`;
          },
        },
      }}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className="sr-only" aria-live="polite">
        {boardNotice}
      </div>
      {rows.length === 0 && hasActiveFilter && (
        <div className="mb-3 rounded-xl border border-dashed border-border/80 bg-surface/35">
          <DbEmptyState
            hasActiveFilter
            itemLabel="card"
            onClearFilters={onClearFilters}
            className="py-6"
          />
        </div>
      )}

      {subGroupProp ? (
        <div className="space-y-4 overflow-x-auto pb-3">
          {/* Shared column headers across swimlanes */}
          <div className="flex gap-3.5 px-1">
            {buckets.map((bucket) => (
              <div
                key={bucket.key || "__empty__"}
                className="flex w-72 shrink-0 items-center justify-between px-2"
              >
                <div className="flex items-center gap-2">
                  {bucket.option ? (
                    <DbOptionPill option={bucket.option} isStatus={groupProp.type === "status"} />
                  ) : (
                    <span className="text-xs font-semibold text-foreground">{bucket.label}</span>
                  )}
                  <span className="tabular-nums text-[11px] text-muted-foreground">
                    {bucket.rows.length}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {swimlanes.map((lane) => {
            const laneFolded = (view.subGroupCfg?.collapsed ?? []).includes(lane.key);
            const laneSet = new Set(lane.rows.map((r) => r.id));
            return (
              <div
                key={lane.key || "__empty_swim__"}
                className="space-y-2 rounded-xl border border-border/70 bg-surface/20 p-2.5"
              >
                <div className="flex items-center gap-2 px-1">
                  <button
                    type="button"
                    onClick={() => toggleSwimFold(lane.key)}
                    className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-foreground"
                  >
                    <PikaIcon
                      icon={laneFolded ? ChevronRightIcon : ChevronDownIcon}
                      className="size-3.5"
                      aria-hidden="true"
                    />
                  </button>
                  {lane.option ? (
                    <DbOptionPill option={lane.option} isStatus={subGroupProp.type === "status"} />
                  ) : (
                    <span className="text-xs font-semibold text-foreground">{lane.label}</span>
                  )}
                  <span className="text-[11px] tabular-nums text-muted-foreground">
                    ({lane.rows.length})
                  </span>
                </div>
                {!laneFolded && (
                  <div className="flex gap-3.5">
                    {buckets.map((bucket) => {
                      const cellBucket: DbGroupBucket = {
                        ...bucket,
                        rows: bucket.rows.filter((r) => laneSet.has(r.id)),
                      };
                      const dropId = `${bucket.key}@@${lane.key}`;
                      return (
                        <DroppableBoardCell
                          key={dropId}
                          dropId={dropId}
                          bucket={cellBucket}
                          swimKey={lane.key}
                          groupProp={groupProp}
                          doc={doc}
                          view={view}
                          cardProps={cardProps}
                          formulaCache={formulaCache}
                          externalDbs={externalDbs}
                          vaultFiles={vaultFiles}
                          readOnlyMode={readOnlyMode}
                          subTree={subTree}
                          doneProp={doneProp}
                          showHeader={false}
                          onUpdateValue={onUpdateValue}
                          onAddOption={onAddOption}
                          onChangeOptionColor={onChangeOptionColor}
                          onAddRowWithPreset={onAddRowWithPreset}
                          onOpenRow={onOpenRow}
                          onDuplicateRow={onDuplicateRow}
                          onDeleteRow={onDeleteRow}
                          onAddSubitem={onAddSubitem}
                          onOpenVaultNote={onOpenVaultNote}
                          onUpdateView={onUpdateView}
                          onExecuteButton={onExecuteButton}
                          onUpdatePeople={onUpdatePeople}
                          onCreateLinkedRow={onCreateLinkedRow}
                        />
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div ref={boardScrollRef} className="flex w-full gap-3.5 overflow-x-auto pb-3">
          {buckets.map((bucket) => (
            <DroppableBoardCell
              key={bucket.key || "__empty__"}
              dropId={bucket.key}
              bucket={bucket}
              groupProp={groupProp}
              doc={doc}
              view={view}
              cardProps={cardProps}
              formulaCache={formulaCache}
              externalDbs={externalDbs}
              vaultFiles={vaultFiles}
              readOnlyMode={readOnlyMode}
              subTree={subTree}
              doneProp={doneProp}
              showHeader
              onUpdateValue={onUpdateValue}
              onAddOption={onAddOption}
              onChangeOptionColor={onChangeOptionColor}
              onAddRowWithPreset={onAddRowWithPreset}
              onOpenRow={onOpenRow}
              onDuplicateRow={onDuplicateRow}
              onDeleteRow={onDeleteRow}
              onAddSubitem={onAddSubitem}
              onOpenVaultNote={onOpenVaultNote}
              onUpdateView={onUpdateView}
              onExecuteButton={onExecuteButton}
              onUpdatePeople={onUpdatePeople}
              onCreateLinkedRow={onCreateLinkedRow}
            />
          ))}
        </div>
      )}

      <DragOverlay>
        {activeDragRow ? (
          <div className="w-72 rotate-1 rounded-lg border border-brand-purple/50 bg-card p-3 shadow-lg">
            <BoardCardContent
              doc={doc}
              row={activeDragRow}
              cardProps={cardProps}
              formulaCache={formulaCache}
              externalDbs={externalDbs}
              vaultFiles={vaultFiles}
              readOnlyMode={readOnlyMode}
              subKidsCount={0}
              subDoneCount={0}
              blockedCount={0}
              onUpdateValue={onUpdateValue}
              onAddOption={onAddOption}
              onChangeOptionColor={onChangeOptionColor}
              onOpenRow={onOpenRow}
              onOpenVaultNote={onOpenVaultNote}
            />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
