"use client";

import * as React from "react";
import { useDroppable } from "@dnd-kit/core";
import { PikaIcon } from "@pikaicons/react";
import { PlusIcon } from "@pikaicons/core-free";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DbOptionPill, getNotionColorVars } from "@/components/database/db-cell-renderer";
import { getColumnMetricText } from "@/components/database/board/board.types";
import { DraggableBoardCard } from "@/components/database/board/db-board-card";
import {
  type DbExternalDbMap,
  type DbOptionColor,
  type DbPerson,
  type DbProperty,
  type DbPropValue,
  type DbRow,
  type DbSelectOption,
  type DbView,
  isRowDone,
  type ModusDatabaseDoc,
} from "@/lib/modus-db";
import {
  buildSubitemTree,
  type DbGroupBucket,
  getGroupPresetForNewRow,
  getRowBlockers,
} from "@/lib/modus-db-features";
import type { FxValue } from "@/lib/modus-db-formula";
import type { VaultFileRecord } from "@/lib/modus-vault";

export function DroppableBoardCell({
  dropId,
  bucket,
  swimKey,
  groupProp,
  doc,
  view,
  cardProps,
  formulaCache,
  externalDbs,
  vaultFiles,
  readOnlyMode = false,
  subTree,
  doneProp,
  showHeader,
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
}: {
  dropId: string;
  bucket: DbGroupBucket;
  swimKey?: string;
  groupProp: DbProperty;
  doc: ModusDatabaseDoc;
  view: DbView;
  cardProps: DbProperty[];
  formulaCache: Map<string, FxValue>;
  externalDbs?: DbExternalDbMap;
  vaultFiles: VaultFileRecord[];
  readOnlyMode?: boolean;
  subTree: ReturnType<typeof buildSubitemTree>;
  doneProp: DbProperty | undefined;
  showHeader: boolean;
  onUpdateValue: (rowId: string, propId: string, nextVal: DbPropValue) => void;
  onAddOption: (propId: string, name: string, color?: DbOptionColor) => DbSelectOption | null;
  onChangeOptionColor: (propId: string, optionId: string, color: DbOptionColor) => void;
  onAddRowWithPreset: (preset: Record<string, DbPropValue>) => void;
  onOpenRow: (rowId: string) => void;
  onDuplicateRow?: (rowId: string) => void;
  onDeleteRow?: (rowId: string) => void;
  onAddSubitem?: (parentRowId: string) => void;
  onOpenVaultNote: (target: string) => void;
  onUpdateView?: (patch: Partial<DbView>) => void;
  onExecuteButton?: (rowId: string, prop: DbProperty) => void;
  onUpdatePeople?: (people: DbPerson[], defaultPersonId?: string) => void;
  onCreateLinkedRow?: (targetDbPath: string, title: string) => DbRow | null;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: dropId });
  const colColor: DbOptionColor =
    bucket.option?.color ??
    (bucket.key === "g:done" ? "green" : bucket.key === "g:doing" ? "blue" : "default");
  const colVars = getNotionColorVars(colColor);
  const metricText = getColumnMetricText(doc, view, bucket.rows, formulaCache, externalDbs);
  const preset = getGroupPresetForNewRow(doc, view, bucket.key, swimKey, externalDbs);

  return (
    <section
      ref={setNodeRef}
      aria-label={bucket.label}
      style={
        isOver
          ? undefined
          : {
              backgroundColor: `color-mix(in oklab, ${colVars.bg} 42%, var(--surface))`,
            }
      }
      className={`flex w-66 sm:w-68 shrink-0 flex-col gap-2 rounded-xl border p-2.5 transition-colors ${
        isOver ? "border-brand-purple/50 bg-brand-purple-soft/50" : "border-border/75"
      }`}
    >
      {showHeader && (
        <div className="flex items-center justify-between gap-2 px-1 py-0.5">
          <div className="flex min-w-0 items-center gap-2">
            {bucket.option ? (
              <DbOptionPill option={bucket.option} isStatus={groupProp.type === "status"} />
            ) : (
              <span className="truncate text-xs font-semibold text-foreground">{bucket.label}</span>
            )}
            <span className="tabular-nums text-[11px] font-medium text-muted-foreground">
              {metricText}
            </span>
          </div>

          <div className="flex items-center gap-0.5">
            {onUpdateView && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label={`Column options for ${bucket.label}`}
                  className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-xs text-muted-foreground hover:bg-card hover:text-foreground"
                >
                  ···
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem
                    onClick={() =>
                      onUpdateView({
                        groupCfg: {
                          ...view.groupCfg,
                          hideEmpty: !view.groupCfg?.hideEmpty,
                        },
                      })
                    }
                  >
                    {view.groupCfg?.hideEmpty ? "Show empty columns" : "Hide empty columns"}
                  </DropdownMenuItem>
                  {bucket.key && (
                    <DropdownMenuItem
                      onClick={() =>
                        onUpdateView({
                          groupCfg: {
                            ...view.groupCfg,
                            hidden: Array.from(
                              new Set([...(view.groupCfg?.hidden ?? []), bucket.key]),
                            ),
                          },
                        })
                      }
                    >
                      Hide group
                    </DropdownMenuItem>
                  )}
                  {(view.groupCfg?.hidden?.length ?? 0) > 0 && (
                    <DropdownMenuItem
                      onClick={() =>
                        onUpdateView({
                          groupCfg: { ...view.groupCfg, hidden: undefined },
                        })
                      }
                    >
                      Show all hidden groups
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => onUpdateView({ colCalc: undefined })}>
                    Metric: Row count
                  </DropdownMenuItem>
                  {doc.props
                    .filter((p) => p.type === "number")
                    .map((np) => (
                      <DropdownMenuItem
                        key={np.id}
                        onClick={() => onUpdateView({ colCalc: { prop: np.id, fn: "sum" } })}
                      >
                        Metric: Sum of {np.name}
                      </DropdownMenuItem>
                    ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {!readOnlyMode && (
              <button
                type="button"
                aria-label={`Add item to ${bucket.label}`}
                onClick={() => onAddRowWithPreset(preset)}
                className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-card hover:text-brand-purple"
              >
                <PikaIcon icon={PlusIcon} className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Cards */}
      <div className="flex min-h-8 flex-col gap-2">
        {bucket.rows.map((row) => {
          const kids = subTree?.kids.get(row.id) ?? [];
          const doneCount = doneProp ? kids.filter((k) => isRowDone(doc, k, doneProp)).length : 0;
          const blockedCount = getRowBlockers(doc, row).length;
          return (
            <DraggableBoardCard
              key={`${dropId}:${row.id}`}
              dragId={`${dropId}::${row.id}`}
              doc={doc}
              row={row}
              cardProps={cardProps}
              formulaCache={formulaCache}
              externalDbs={externalDbs}
              vaultFiles={vaultFiles}
              readOnlyMode={readOnlyMode}
              subKidsCount={kids.length}
              subDoneCount={doneCount}
              blockedCount={blockedCount}
              onUpdateValue={onUpdateValue}
              onAddOption={onAddOption}
              onChangeOptionColor={onChangeOptionColor}
              onOpenRow={onOpenRow}
              onDuplicateRow={onDuplicateRow}
              onDeleteRow={onDeleteRow}
              onAddSubitem={onAddSubitem}
              onOpenVaultNote={onOpenVaultNote}
              onExecuteButton={onExecuteButton}
              onUpdatePeople={onUpdatePeople}
              onCreateLinkedRow={onCreateLinkedRow}
            />
          );
        })}
      </div>

      {!readOnlyMode && (
        <button
          type="button"
          onClick={() => onAddRowWithPreset(preset)}
          className="mt-0.5 flex h-8 w-full cursor-pointer items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-card hover:text-brand-purple"
        >
          <PikaIcon icon={PlusIcon} className="size-3.5" aria-hidden="true" />
          <span>New</span>
        </button>
      )}
    </section>
  );
}
