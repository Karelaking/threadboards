"use client";

import * as React from "react";
import { Virtuoso } from "react-virtuoso";
import { PikaIcon } from "@pikaicons/react";
import { ChevronDownIcon, ChevronRightIcon, PlusIcon } from "@pikaicons/core-free";

import {
  DbCellValue,
  DbEmptyState,
  DbOptionPill,
  getNotionColorVars,
} from "@/components/database/db-cell-renderer";
import { DbRowActionsMenu } from "@/components/database/row-peek/db-row-actions-menu";
import type { SharedExtraViewProps } from "@/components/database/extra-views/shared";
import { type DbRow, getVisibleProps } from "@/lib/modus-db";
import {
  buildDbGroups,
  buildSubitemSequence,
  buildSubitemTree,
  getGroupPresetForNewRow,
  getRowBlockers,
  type SubitemSequenceItem,
} from "@/lib/modus-db-features";

export function DbListView({
  doc,
  view,
  rows,
  hasActiveFilter = false,
  searchActive = false,
  formulaCache,
  externalDbs,
  vaultFiles,
  readOnlyMode = false,
  onUpdateValue,
  onAddOption,
  onChangeOptionColor,
  onAddRow,
  onOpenRow,
  onDuplicateRow,
  onDeleteRow,
  onAddSubitem,
  onMakeTopLevel,
  onToggleSubOpen,
  onUpdateView,
  onOpenVaultNote,
  onExecuteButton,
  onUpdatePeople,
  onCreateLinkedRow,
  onClearFilters,
}: SharedExtraViewProps) {
  const visibleProps = React.useMemo(
    () => getVisibleProps(doc, view).filter((p) => p.type !== "title"),
    [doc, view],
  );
  const subTree = React.useMemo(() => buildSubitemTree(doc), [doc]);
  const groupProp = React.useMemo(
    () => (view.group ? (doc.props.find((p) => p.id === view.group) ?? null) : null),
    [doc.props, view.group],
  );
  const groups = React.useMemo(() => {
    if (!groupProp) return [];
    const cfg = view.groupCfg ?? (view.groupByStatusGroup ? { by: "group" as const } : {});
    return buildDbGroups(doc, groupProp, cfg, rows, { formulaCache, externalDbs });
  }, [doc, externalDbs, formulaCache, groupProp, rows, view.groupByStatusGroup, view.groupCfg]);

  const seq = React.useMemo(() => {
    if (groupProp) return [];
    return buildSubitemSequence(doc, view, rows, {
      allowGhostParents: true,
      includeAddRow: !readOnlyMode && Boolean(onAddSubitem),
      searchActive,
    });
  }, [doc, groupProp, onAddSubitem, readOnlyMode, rows, searchActive, view]);

  const toggleGroupFold = (groupKey: string) => {
    if (!onUpdateView) return;
    const cur = new Set(view.groupCfg?.collapsed ?? []);
    if (cur.has(groupKey)) cur.delete(groupKey);
    else cur.add(groupKey);
    onUpdateView({ groupCfg: { ...view.groupCfg, collapsed: Array.from(cur) } });
  };

  const renderListRow = (row: DbRow, item?: SubitemSequenceItem) => {
    const depth = item?.depth ?? 0;
    const blockers = getRowBlockers(doc, row);
    return (
      <div
        key={row.id}
        style={depth > 0 ? { paddingLeft: `${14 + depth * 18}px` } : undefined}
        className={`group flex flex-wrap items-center justify-between gap-3 border-b border-border/50 px-3.5 py-2.5 transition-colors last:border-b-0 hover:bg-surface/65 ${
          item?.ghost ? "opacity-60" : ""
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {subTree &&
            !groupProp &&
            item &&
            (item.kidsCount > 0 || (onToggleSubOpen && !readOnlyMode && !item.ghost)) && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSubOpen?.(row.id);
                }}
                aria-label={item.open ? "Collapse sub-items" : "Expand sub-items"}
                className={`inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-brand-purple ${
                  item.kidsCount === 0
                    ? "opacity-0 group-hover:opacity-70 group-focus-within:opacity-70"
                    : ""
                }`}
              >
                <PikaIcon
                  icon={item.open ? ChevronDownIcon : ChevronRightIcon}
                  className="size-3"
                  aria-hidden="true"
                />
              </button>
            )}
          <button
            type="button"
            onClick={() => onOpenRow(row.id)}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 truncate rounded text-left text-sm font-medium text-foreground hover:text-brand-purple focus-visible:outline-2 focus-visible:outline-brand-purple"
          >
            {row.icon && <span className="shrink-0 text-sm">{row.icon}</span>}
            <span className="truncate">
              {row.title || <span className="text-muted-foreground">Untitled</span>}
            </span>
          </button>
          {blockers.length > 0 && (
            <span
              style={{
                backgroundColor: getNotionColorVars("red").bg,
                color: getNotionColorVars("red").fg,
              }}
              className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium"
            >
              Blocked
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {visibleProps.map((prop) => {
            const raw = row.props[prop.id];
            if (
              prop.type !== "formula" &&
              prop.type !== "rollup" &&
              prop.type !== "checkbox" &&
              prop.type !== "button" &&
              (raw == null || raw === "" || (Array.isArray(raw) && raw.length === 0))
            ) {
              return null;
            }
            return (
              <div key={prop.id} className="max-w-44">
                <DbCellValue
                  doc={doc}
                  row={row}
                  prop={prop}
                  compact
                  readOnlyMode={readOnlyMode}
                  formulaCache={formulaCache}
                  externalDbs={externalDbs}
                  vaultFiles={vaultFiles}
                  onUpdateValue={onUpdateValue}
                  onAddOption={onAddOption}
                  onChangeOptionColor={onChangeOptionColor}
                  onOpenRow={onOpenRow}
                  onOpenVaultNote={onOpenVaultNote}
                  onExecuteButton={onExecuteButton}
                  onUpdatePeople={onUpdatePeople}
                  onCreateLinkedRow={onCreateLinkedRow}
                />
              </div>
            );
          })}
          <div className="opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100">
            <DbRowActionsMenu
              row={row}
              doc={doc}
              readOnlyMode={readOnlyMode}
              onOpenRow={onOpenRow}
              onDuplicateRow={onDuplicateRow}
              onAddSubitem={onAddSubitem}
              onMakeTopLevel={onMakeTopLevel}
              onDeleteRow={onDeleteRow}
            />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="overflow-hidden rounded-xl border border-border/80 bg-card/85">
      {rows.length === 0 ? (
        <DbEmptyState
          hasActiveFilter={hasActiveFilter}
          itemLabel="row"
          onAddRow={readOnlyMode ? undefined : () => onAddRow()}
          onClearFilters={onClearFilters}
        />
      ) : groupProp ? (
        <div className="divide-y divide-border/70">
          {groups.map((g) => {
            const folded = (view.groupCfg?.collapsed ?? []).includes(g.key);
            return (
              <div key={g.key || "__empty__"}>
                <div className="flex items-center justify-between gap-2 bg-surface/55 px-3.5 py-2 text-xs">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleGroupFold(g.key)}
                      className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-foreground"
                    >
                      <PikaIcon
                        icon={folded ? ChevronRightIcon : ChevronDownIcon}
                        className="size-3.5"
                        aria-hidden="true"
                      />
                    </button>
                    {g.option ? (
                      <DbOptionPill option={g.option} isStatus={groupProp.type === "status"} />
                    ) : (
                      <span className="font-semibold text-foreground">{g.label}</span>
                    )}
                    <span className="tabular-nums text-[11px] text-muted-foreground">
                      {g.rows.length}
                    </span>
                  </div>
                  {!readOnlyMode && (
                    <button
                      type="button"
                      onClick={() =>
                        onAddRow(getGroupPresetForNewRow(doc, view, g.key, undefined, externalDbs))
                      }
                      className="inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-surface hover:text-brand-purple"
                    >
                      <PikaIcon icon={PlusIcon} className="size-3" aria-hidden="true" />
                      <span>New</span>
                    </button>
                  )}
                </div>
                {!folded && <div>{g.rows.map((r) => renderListRow(r))}</div>}
              </div>
            );
          })}
        </div>
      ) : subTree && view.subMode !== "flat" && view.subMode !== "parents" ? (
        <div>
          {seq.map((item) =>
            item.type === "add" && item.parentId && onAddSubitem ? (
              <button
                key={`add-sub-${item.parentId}`}
                type="button"
                onClick={() => onAddSubitem(item.parentId!)}
                style={{ paddingLeft: `${14 + item.depth * 18}px` }}
                className="flex h-8 w-full cursor-pointer items-center gap-1.5 border-b border-border/50 text-left text-[11px] font-medium text-muted-foreground hover:bg-surface/65 hover:text-brand-purple"
              >
                <PikaIcon icon={PlusIcon} className="size-3" aria-hidden="true" />
                <span>New sub-item</span>
              </button>
            ) : item.row ? (
              renderListRow(item.row, item)
            ) : null,
          )}
        </div>
      ) : rows.length > 40 ? (
        <Virtuoso
          data={rows}
          computeItemKey={(_, row) => row.id}
          style={{ height: Math.min(rows.length * 52, 560) }}
          itemContent={(_, row) => renderListRow(row)}
        />
      ) : (
        <div>{rows.map((r) => renderListRow(r))}</div>
      )}

      {rows.length > 0 && !readOnlyMode && (
        <button
          type="button"
          onClick={() => onAddRow()}
          className="flex h-9 w-full cursor-pointer items-center gap-1.5 border-t border-border/50 px-3.5 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-surface/75 hover:text-brand-purple focus-visible:outline-2 focus-visible:outline-brand-purple"
        >
          <PikaIcon icon={PlusIcon} className="size-3.5" aria-hidden="true" />
          <span>New row</span>
        </button>
      )}
    </div>
  );
}
