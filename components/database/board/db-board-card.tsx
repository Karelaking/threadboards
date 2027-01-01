"use client";

import * as React from "react";
import { useDraggable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { PikaIcon } from "@pikaicons/react";
import { ThreeDotsMenuVerticalIcon } from "@pikaicons/core-free";

import { DbCellValue, getNotionColorVars } from "@/components/database/db-cell-renderer";
import { DbRowActionsMenu } from "@/components/database/row-peek/db-row-actions-menu";
import {
  type DbExternalDbMap,
  type DbOptionColor,
  type DbPerson,
  type DbProperty,
  type DbPropValue,
  type DbRow,
  type DbSelectOption,
  type ModusDatabaseDoc,
} from "@/lib/modus-db";
import type { FxValue } from "@/lib/modus-db-formula";
import type { VaultFileRecord } from "@/lib/modus-vault";

export function BoardCardContent({
  doc,
  row,
  cardProps,
  formulaCache,
  externalDbs,
  vaultFiles,
  readOnlyMode = false,
  dragHandleProps,
  subKidsCount,
  subDoneCount,
  blockedCount,
  onUpdateValue,
  onAddOption,
  onChangeOptionColor,
  onOpenRow,
  onDuplicateRow,
  onDeleteRow,
  onAddSubitem,
  onOpenVaultNote,
  onExecuteButton,
  onUpdatePeople,
  onCreateLinkedRow,
}: {
  doc: ModusDatabaseDoc;
  row: DbRow;
  cardProps: DbProperty[];
  formulaCache: Map<string, FxValue>;
  externalDbs?: DbExternalDbMap;
  vaultFiles: VaultFileRecord[];
  readOnlyMode?: boolean;
  dragHandleProps?: React.ButtonHTMLAttributes<HTMLButtonElement>;
  subKidsCount: number;
  subDoneCount: number;
  blockedCount: number;
  onUpdateValue: (rowId: string, propId: string, nextVal: DbPropValue) => void;
  onAddOption: (propId: string, name: string, color?: DbOptionColor) => DbSelectOption | null;
  onChangeOptionColor: (propId: string, optionId: string, color: DbOptionColor) => void;
  onOpenRow: (rowId: string) => void;
  onDuplicateRow?: (rowId: string) => void;
  onDeleteRow?: (rowId: string) => void;
  onAddSubitem?: (parentRowId: string) => void;
  onOpenVaultNote: (target: string) => void;
  onExecuteButton?: (rowId: string, prop: DbProperty) => void;
  onUpdatePeople?: (people: DbPerson[], defaultPersonId?: string) => void;
  onCreateLinkedRow?: (targetDbPath: string, title: string) => DbRow | null;
}) {
  return (
    <>
      <div className="mb-1.5 flex items-start justify-between gap-1">
        <button
          type="button"
          onClick={() => onOpenRow(row.id)}
          className="flex min-w-0 flex-1 cursor-pointer items-start gap-1.5 rounded text-left text-sm font-medium text-foreground group-hover:text-brand-purple focus-visible:outline-2 focus-visible:outline-brand-purple"
        >
          {row.icon && <span className="mt-0.5 shrink-0 text-sm leading-none">{row.icon}</span>}
          <span className="line-clamp-2 leading-snug">
            {row.title || <span className="text-muted-foreground">Untitled</span>}
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-0.5">
          <div className="opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100">
            <DbRowActionsMenu
              row={row}
              doc={doc}
              readOnlyMode={readOnlyMode}
              onOpenRow={onOpenRow}
              onDuplicateRow={onDuplicateRow}
              onAddSubitem={onAddSubitem}
              onDeleteRow={onDeleteRow}
            />
          </div>
          {dragHandleProps && !readOnlyMode && (
            <button
              type="button"
              aria-label={`Move ${row.title || "card"}`}
              title="Drag to move"
              {...dragHandleProps}
              onClick={(e) => e.stopPropagation()}
              className="inline-flex size-5 shrink-0 cursor-grab items-center justify-center rounded text-muted-foreground/60 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-80 hover:bg-surface hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-brand-purple active:cursor-grabbing"
            >
              <PikaIcon icon={ThreeDotsMenuVerticalIcon} className="size-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {(subKidsCount > 0 || blockedCount > 0) && (
        <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
          {subKidsCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded bg-surface px-1.5 py-0.5 font-medium text-muted-foreground">
              <span>
                ↳ {subDoneCount}/{subKidsCount}
              </span>
              <span className="inline-block h-1 w-8 overflow-hidden rounded-full bg-border">
                <span
                  className="block h-full bg-brand-purple"
                  style={{ width: `${Math.round((subDoneCount / subKidsCount) * 100)}%` }}
                />
              </span>
            </span>
          )}
          {blockedCount > 0 && (
            <span
              style={{
                backgroundColor: getNotionColorVars("red").bg,
                color: getNotionColorVars("red").fg,
              }}
              className="rounded px-1.5 py-0.5 font-medium"
            >
              Blocked ({blockedCount})
            </span>
          )}
        </div>
      )}

      {cardProps.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {cardProps.map((prop) => {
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
              <div key={prop.id} className="flex items-center justify-between gap-2">
                <span className="shrink-0 text-[11px] text-muted-foreground">{prop.name}</span>
                <div className="min-w-0">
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
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

export function DraggableBoardCard(props: {
  dragId: string;
  doc: ModusDatabaseDoc;
  row: DbRow;
  cardProps: DbProperty[];
  formulaCache: Map<string, FxValue>;
  externalDbs?: DbExternalDbMap;
  vaultFiles: VaultFileRecord[];
  readOnlyMode?: boolean;
  subKidsCount: number;
  subDoneCount: number;
  blockedCount: number;
  onUpdateValue: (rowId: string, propId: string, nextVal: DbPropValue) => void;
  onAddOption: (propId: string, name: string, color?: DbOptionColor) => DbSelectOption | null;
  onChangeOptionColor: (propId: string, optionId: string, color: DbOptionColor) => void;
  onOpenRow: (rowId: string) => void;
  onDuplicateRow?: (rowId: string) => void;
  onDeleteRow?: (rowId: string) => void;
  onAddSubitem?: (parentRowId: string) => void;
  onOpenVaultNote: (target: string) => void;
  onExecuteButton?: (rowId: string, prop: DbProperty) => void;
  onUpdatePeople?: (people: DbPerson[], defaultPersonId?: string) => void;
  onCreateLinkedRow?: (targetDbPath: string, title: string) => DbRow | null;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: props.dragId,
    disabled: props.readOnlyMode,
  });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        opacity: isDragging ? 0.35 : 1,
      }}
      onPointerDown={
        !props.readOnlyMode
          ? (listeners?.onPointerDown as React.PointerEventHandler<HTMLDivElement> | undefined)
          : undefined
      }
      className="group cursor-grab rounded-lg border border-border/80 bg-card p-3 shadow-xs transition-[border-color,box-shadow] hover:border-brand-purple/45 hover:shadow-sm active:cursor-grabbing"
    >
      <BoardCardContent
        {...props}
        dragHandleProps={{
          ...attributes,
          onKeyDown: listeners?.onKeyDown as
            | React.KeyboardEventHandler<HTMLButtonElement>
            | undefined,
        }}
      />
    </div>
  );
}
