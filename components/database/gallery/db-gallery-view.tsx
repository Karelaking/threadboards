"use client";

import * as React from "react";
import { VirtuosoGrid } from "react-virtuoso";
import { PikaIcon } from "@pikaicons/react";
import { ChevronDownIcon, ChevronRightIcon, File02Icon, PlusIcon } from "@pikaicons/core-free";

import {
  DbCellValue,
  DbEmptyState,
  DbOptionPill,
  getNotionColorVars,
} from "@/components/database/db-cell-renderer";
import { DbRowActionsMenu } from "@/components/database/row-peek/db-row-actions-menu";
import {
  extractFirstImageFromMarkdown,
  LazyGalleryImage,
  type SharedExtraViewProps,
  stripMarkdownPreview,
} from "@/components/database/extra-views/shared";
import {
  type DbRow,
  getFileItems,
  getRowAccentColor,
  getVisibleProps,
  isRowDone,
} from "@/lib/modus-db";
import { buildDbGroups, buildSubitemTree, getGroupPresetForNewRow } from "@/lib/modus-db-features";

export function DbGalleryView({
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
  onAddSubitem,
  onMakeTopLevel,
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
  const doneProp = React.useMemo(
    () =>
      doc.props.find((p) => p.type === "status") ?? doc.props.find((p) => p.type === "checkbox"),
    [doc.props],
  );
  const groupProp = React.useMemo(
    () => (view.group ? (doc.props.find((p) => p.id === view.group) ?? null) : null),
    [doc.props, view.group],
  );
  const groups = React.useMemo(() => {
    if (!groupProp) return [];
    const cfg = view.groupCfg ?? (view.groupByStatusGroup ? { by: "group" as const } : {});
    return buildDbGroups(doc, groupProp, cfg, rows, { formulaCache, externalDbs });
  }, [doc, externalDbs, formulaCache, groupProp, rows, view.groupByStatusGroup, view.groupCfg]);

  const gridColsClass =
    view.cardSize === "small"
      ? "grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]"
      : view.cardSize === "large"
        ? "grid-cols-[repeat(auto-fill,minmax(20rem,1fr))]"
        : "grid-cols-[repeat(auto-fill,minmax(16rem,1fr))]";

  const coverSourceProp = React.useMemo(() => {
    if (!view.coverProp || view.coverProp === "none" || view.coverProp === "body") return null;
    return doc.props.find((p) => p.id === view.coverProp && p.type === "files") ?? null;
  }, [doc.props, view.coverProp]);

  const renderGalleryCard = (row: DbRow) => {
    const showCover = view.coverProp !== "none";
    const fileCoverImg = coverSourceProp
      ? (getFileItems(row.props[coverSourceProp.id]).find(
          (f) =>
            /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)(?:[?#].*)?$/i.test(f.src) ||
            /^image\//i.test(f.type ?? "") ||
            /^data:image\//i.test(f.src),
        )?.src ?? null)
      : null;
    const isGradientCover = Boolean(row.cover && row.cover.startsWith("linear-gradient"));
    const imgSrc = showCover
      ? (fileCoverImg ??
        (!isGradientCover ? row.cover : null) ??
        extractFirstImageFromMarkdown(row.body))
      : null;
    const excerpt = stripMarkdownPreview(row.body);
    const accent = getRowAccentColor(doc, row);
    const vars = getNotionColorVars(accent);
    const kids = subTree?.kids.get(row.id) ?? [];
    const doneCount = doneProp ? kids.filter((k) => isRowDone(doc, k, doneProp)).length : 0;

    return (
      <article
        key={row.id}
        className="group relative flex h-full flex-col overflow-hidden rounded-xl border border-border/80 bg-card shadow-xs transition-[border-color,box-shadow] hover:border-brand-purple/45 hover:shadow-sm"
      >
        {showCover && (
          <button
            type="button"
            onClick={() => onOpenRow(row.id)}
            aria-label={`Open ${row.title || "Untitled"}`}
            style={
              imgSrc
                ? undefined
                : {
                    background: isGradientCover
                      ? row.cover
                      : `linear-gradient(135deg, ${vars.bg} 0%, var(--surface) 100%)`,
                  }
            }
            className="h-32 w-full cursor-pointer overflow-hidden border-b border-border/60 bg-surface/65 text-left focus-visible:outline-2 focus-visible:outline-brand-purple"
          >
            {imgSrc ? (
              <LazyGalleryImage src={imgSrc} pos={row.coverPos ?? 50} />
            ) : (
              <div className="flex h-full flex-col justify-between p-3">
                {row.icon ? (
                  <span className="text-lg leading-none">{row.icon}</span>
                ) : (
                  <PikaIcon
                    icon={File02Icon}
                    className="size-4 text-foreground/65"
                    aria-hidden="true"
                  />
                )}
                <p className="line-clamp-3 text-xs leading-relaxed text-foreground/75">
                  {excerpt || "No notes yet."}
                </p>
              </div>
            )}
          </button>
        )}

        <div className="flex flex-1 flex-col gap-2 p-3">
          <div className="flex items-start justify-between gap-1">
            <button
              type="button"
              onClick={() => onOpenRow(row.id)}
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 truncate rounded text-left text-sm font-medium text-foreground group-hover:text-brand-purple focus-visible:outline-2 focus-visible:outline-brand-purple"
            >
              {row.icon && <span className="shrink-0 text-sm">{row.icon}</span>}
              <span className="truncate">
                {row.title || <span className="text-muted-foreground">Untitled</span>}
              </span>
            </button>
            <div className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100">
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

          {kids.length > 0 && (
            <div className="flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
              <span>↳ {doneProp ? `${doneCount}/${kids.length}` : kids.length}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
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
                <DbCellValue
                  key={prop.id}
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
              );
            })}
          </div>
        </div>
      </article>
    );
  };

  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border/80 bg-surface/35">
        <DbEmptyState
          hasActiveFilter={hasActiveFilter}
          itemLabel="card"
          onAddRow={readOnlyMode ? undefined : () => onAddRow()}
          onClearFilters={onClearFilters}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {groupProp ? (
        <div className="space-y-4">
          {groups.map((g) => {
            const folded = (view.groupCfg?.collapsed ?? []).includes(g.key);
            return (
              <div key={g.key || "__empty__"} className="space-y-2">
                <div className="flex items-center justify-between gap-2 px-1 text-xs">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (!onUpdateView) return;
                        const cur = new Set(view.groupCfg?.collapsed ?? []);
                        if (cur.has(g.key)) cur.delete(g.key);
                        else cur.add(g.key);
                        onUpdateView({
                          groupCfg: { ...view.groupCfg, collapsed: Array.from(cur) },
                        });
                      }}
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
                {!folded && (
                  <div className={`grid gap-3.5 ${gridColsClass}`}>
                    {g.rows.map(renderGalleryCard)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : rows.length > 24 ? (
        <VirtuosoGrid
          data={rows}
          computeItemKey={(_, row) => row.id}
          style={{ height: "min(68vh, 660px)" }}
          listClassName={`grid gap-3.5 pr-1 ${gridColsClass}`}
          itemClassName="min-w-0"
          itemContent={(_, row) => renderGalleryCard(row)}
        />
      ) : (
        <div className={`grid gap-3.5 ${gridColsClass}`}>{rows.map(renderGalleryCard)}</div>
      )}

      {!readOnlyMode && (
        <button
          type="button"
          onClick={() => onAddRow()}
          className="flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-border/80 bg-surface/35 text-xs font-medium text-muted-foreground transition-colors hover:border-brand-purple/50 hover:bg-surface/75 hover:text-brand-purple focus-visible:outline-2 focus-visible:outline-brand-purple"
        >
          <PikaIcon icon={PlusIcon} className="size-4" aria-hidden="true" />
          <span>New card</span>
        </button>
      )}
    </div>
  );
}
