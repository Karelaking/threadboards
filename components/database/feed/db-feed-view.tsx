"use client";

import * as React from "react";
import { Virtuoso } from "react-virtuoso";
import { PikaIcon } from "@pikaicons/react";
import { PlusIcon } from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import {
  DbCellValue,
  DbEmptyState,
  getNotionColorVars,
} from "@/components/database/db-cell-renderer";
import { DbRowActionsMenu } from "@/components/database/row-peek/db-row-actions-menu";
import {
  type DbExternalDbMap,
  type DbOptionColor,
  type DbPerson,
  type DbProperty,
  type DbPropValue,
  type DbRow,
  type DbSelectOption,
  type DbView,
  getRowAccentColor,
  getVisibleProps,
  type ModusDatabaseDoc,
} from "@/lib/modus-db";
import type { FxValue } from "@/lib/modus-db-formula";
import type { VaultFileRecord } from "@/lib/modus-vault";

export function DbFeedView({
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
  onAddRow,
  onOpenRow,
  onDuplicateRow,
  onDeleteRow,
  onOpenVaultNote,
  onExecuteButton,
  onUpdatePeople,
  onCreateLinkedRow,
  onClearFilters,
}: {
  doc: ModusDatabaseDoc;
  view: DbView;
  rows: DbRow[];
  hasActiveFilter?: boolean;
  formulaCache: Map<string, FxValue>;
  externalDbs?: DbExternalDbMap;
  vaultFiles: VaultFileRecord[];
  readOnlyMode?: boolean;
  onUpdateValue: (rowId: string, propId: string, nextVal: DbPropValue) => void;
  onAddOption: (propId: string, name: string, color?: DbOptionColor) => DbSelectOption | null;
  onChangeOptionColor: (propId: string, optionId: string, color: DbOptionColor) => void;
  onAddRow: () => void;
  onOpenRow: (rowId: string) => void;
  onDuplicateRow?: (rowId: string) => void;
  onDeleteRow?: (rowId: string) => void;
  onOpenVaultNote: (target: string) => void;
  onExecuteButton?: (rowId: string, prop: DbProperty) => void;
  onUpdatePeople?: (people: DbPerson[], defaultPersonId?: string) => void;
  onCreateLinkedRow?: (targetDbPath: string, title: string) => DbRow | null;
  onClearFilters?: () => void;
}) {
  const shownProps = React.useMemo(
    () => getVisibleProps(doc, view).filter((p) => p.type !== "title"),
    [doc, view],
  );

  const renderFeedCard = (row: DbRow) => {
    const accent = getRowAccentColor(doc, row);
    const vars = getNotionColorVars(accent);
    return (
      <article
        key={row.id}
        className="group flex flex-col gap-2.5 rounded-xl border border-border/80 bg-card p-4 shadow-2xs transition-colors hover:border-brand-purple/40"
      >
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onOpenRow(row.id)}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded text-left font-heading text-base font-semibold text-foreground hover:text-brand-purple focus-visible:outline-2 focus-visible:outline-brand-purple"
          >
            {accent !== "default" && (
              <span
                aria-hidden="true"
                style={{ backgroundColor: vars.fg }}
                className="size-2 shrink-0 rounded-full"
              />
            )}
            {row.icon && <span className="shrink-0">{row.icon}</span>}
            <span className="truncate">{row.title || "Untitled"}</span>
          </button>
          <div className="flex items-center gap-1.5">
            <time
              dateTime={row.updatedAt}
              className="shrink-0 text-[11px] tabular-nums text-muted-foreground"
            >
              {new Date(row.updatedAt).toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
              })}
            </time>
            <div className="opacity-0 transition-opacity group-hover:opacity-100">
              <DbRowActionsMenu
                row={row}
                doc={doc}
                readOnlyMode={readOnlyMode}
                onOpenRow={onOpenRow}
                onDuplicateRow={onDuplicateRow}
                onDeleteRow={onDeleteRow}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {shownProps.map((prop) => {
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
              <div key={prop.id} className="inline-flex items-center gap-1 text-xs">
                <span className="text-[11px] text-muted-foreground">{prop.name}:</span>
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
        </div>

        {view.feed?.showBody !== false && row.body.trim() && (
          <p className="line-clamp-4 whitespace-pre-line rounded-lg bg-surface/65 p-3 text-xs leading-relaxed text-muted-foreground">
            {row.body.trim()}
          </p>
        )}
      </article>
    );
  };

  if (rows.length === 0) {
    return (
      <div className="mx-auto w-full max-w-3xl rounded-xl border border-dashed border-border/80 bg-surface/35">
        <DbEmptyState
          hasActiveFilter={hasActiveFilter}
          itemLabel="update"
          onAddRow={readOnlyMode ? undefined : onAddRow}
          onClearFilters={onClearFilters}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3.5">
      {rows.length > 25 ? (
        <Virtuoso
          data={rows}
          computeItemKey={(_, row) => row.id}
          style={{ height: "min(68vh, 660px)" }}
          itemContent={(_, row) => <div className="pb-3.5 pr-1">{renderFeedCard(row)}</div>}
        />
      ) : (
        rows.map(renderFeedCard)
      )}

      {!readOnlyMode && (
        <Button
          type="button"
          variant="outline"
          onClick={onAddRow}
          className="h-9 gap-1.5 border-dashed text-xs text-muted-foreground hover:text-brand-purple"
        >
          <PikaIcon icon={PlusIcon} className="size-3.5" aria-hidden="true" />
          <span>Add update</span>
        </Button>
      )}
    </div>
  );
}
