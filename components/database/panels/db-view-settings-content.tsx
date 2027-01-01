"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { CopyIcon, GitBranchIcon, LockCloseIcon, LockOpenIcon } from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import {
  DB_VIEW_LABELS,
  type DbGroupConfig,
  type DbView,
  type DbViewType,
  getOrderedProps,
  type ModusDatabaseDoc,
} from "@/lib/modus-db";
import {
  disableDatabaseHierarchyFeature,
  enableDatabaseHierarchyFeature,
} from "@/lib/modus-db-features";

export function DbViewSettingsContent({
  doc,
  view,
  onUpdateView,
  onSwitchLayout,
  onDuplicateView,
  onDeleteView,
  onUpdateDoc,
  onClose,
}: {
  doc: ModusDatabaseDoc;
  view: DbView;
  onUpdateView: (patch: Partial<DbView>) => void;
  onSwitchLayout: (nextType: DbViewType) => void;
  onDuplicateView: () => void;
  onDeleteView?: () => void;
  onUpdateDoc: (nextDoc: ModusDatabaseDoc) => void;
  onClose: () => void;
}) {
  const orderedProps = React.useMemo(() => getOrderedProps(doc, view), [doc, view]);
  const isLocked = Boolean(doc.locked || view.locked);
  const groupProp = view.group ? doc.props.find((p) => p.id === view.group) : undefined;
  const subEligible =
    view.type === "table" ||
    view.type === "list" ||
    view.type === "gallery" ||
    view.type === "board";

  return (
    <div className="max-h-[75vh] space-y-3 overflow-y-auto p-0.5 text-xs">
      {/* Name & Layout Switcher */}
      <div className="space-y-1.5 border-b border-border/60 pb-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-foreground">View settings</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={isLocked}
              onClick={() => {
                onDuplicateView();
                onClose();
              }}
              title="Duplicate view"
              className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-foreground disabled:opacity-40"
            >
              <PikaIcon icon={CopyIcon} className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onUpdateView({ locked: !view.locked })}
              title={view.locked ? "Unlock view" : "Lock view"}
              className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-foreground"
            >
              <PikaIcon
                icon={view.locked ? LockCloseIcon : LockOpenIcon}
                className="size-3.5"
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <Input
            disabled={isLocked}
            value={view.name}
            onChange={(e) => onUpdateView({ name: e.target.value })}
            aria-label="View name"
            className="h-7 text-xs"
          />
          <NativeSelect
            size="sm"
            disabled={isLocked}
            value={view.type}
            onChange={(e) => onSwitchLayout(e.target.value as DbViewType)}
            aria-label="View layout"
            className="h-7 text-xs"
          >
            {(Object.keys(DB_VIEW_LABELS) as DbViewType[]).map((vt) => (
              <NativeSelectOption key={vt} value={vt}>
                {DB_VIEW_LABELS[vt]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      </div>

      {/* Locks & Open Mode */}
      <div className="space-y-1.5 border-b border-border/60 pb-2.5">
        <label className="flex cursor-pointer items-center justify-between">
          <span className="text-muted-foreground">Lock entire database</span>
          <Checkbox
            checked={Boolean(doc.locked)}
            onCheckedChange={(c) => onUpdateDoc({ ...doc, locked: Boolean(c) })}
          />
        </label>

        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Open pages in</span>
          <NativeSelect
            size="sm"
            disabled={isLocked}
            value={view.openMode ?? "side"}
            onChange={(e) =>
              onUpdateView({ openMode: e.target.value as "side" | "center" | "full" })
            }
            className="h-7 text-xs"
          >
            <NativeSelectOption value="side">Side peek</NativeSelectOption>
            <NativeSelectOption value="center">Center peek</NativeSelectOption>
            <NativeSelectOption value="full">Full page overlay</NativeSelectOption>
          </NativeSelect>
        </div>
      </div>

      {/* Grouping & Sub-grouping */}
      {subEligible && (
        <div className="space-y-1.5 border-b border-border/60 pb-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Group by</span>
            <NativeSelect
              size="sm"
              disabled={isLocked}
              value={view.group ?? ""}
              onChange={(e) =>
                onUpdateView({
                  group: e.target.value || undefined,
                  groupCfg: undefined,
                })
              }
              className="h-7 w-36 text-xs"
            >
              {view.type !== "board" && <NativeSelectOption value="">None</NativeSelectOption>}
              {doc.props.map((p) => (
                <NativeSelectOption key={p.id} value={p.id}>
                  {p.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>

          {groupProp && groupProp.type === "status" && (
            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-muted-foreground">Group by Status group</span>
              <Checkbox
                disabled={isLocked}
                checked={view.groupCfg?.by === "group" || Boolean(view.groupByStatusGroup)}
                onCheckedChange={(c) =>
                  onUpdateView({
                    groupByStatusGroup: Boolean(c),
                    groupCfg: { ...view.groupCfg, by: c ? "group" : "exact" },
                  })
                }
              />
            </label>
          )}

          {groupProp && groupProp.type === "date" && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Date grouping</span>
              <NativeSelect
                size="sm"
                disabled={isLocked}
                value={view.groupCfg?.by ?? "relative"}
                onChange={(e) =>
                  onUpdateView({
                    groupCfg: { ...view.groupCfg, by: e.target.value as DbGroupConfig["by"] },
                  })
                }
                className="h-7 w-36 text-xs"
              >
                <NativeSelectOption value="relative">Relative</NativeSelectOption>
                <NativeSelectOption value="day">Day</NativeSelectOption>
                <NativeSelectOption value="week">Week</NativeSelectOption>
                <NativeSelectOption value="month">Month</NativeSelectOption>
                <NativeSelectOption value="year">Year</NativeSelectOption>
              </NativeSelect>
            </div>
          )}

          {groupProp && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Sub-group by</span>
              <NativeSelect
                size="sm"
                disabled={isLocked}
                value={view.subGroup ?? ""}
                onChange={(e) =>
                  onUpdateView({ subGroup: e.target.value || undefined, subGroupCfg: undefined })
                }
                className="h-7 w-36 text-xs"
              >
                <NativeSelectOption value="">None</NativeSelectOption>
                {doc.props
                  .filter((p) => p.id !== groupProp.id)
                  .map((p) => (
                    <NativeSelectOption key={p.id} value={p.id}>
                      {p.name}
                    </NativeSelectOption>
                  ))}
              </NativeSelect>
            </div>
          )}
        </div>
      )}

      {/* Layout Specifics */}
      {(view.type === "calendar" || view.type === "timeline") && (
        <div className="space-y-1.5 border-b border-border/60 pb-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Date property</span>
            <NativeSelect
              size="sm"
              disabled={isLocked}
              value={view.dateProp ?? ""}
              onChange={(e) => onUpdateView({ dateProp: e.target.value || undefined })}
              className="h-7 w-36 text-xs"
            >
              {doc.props
                .filter(
                  (p) =>
                    p.type === "date" ||
                    p.type === "created_time" ||
                    p.type === "last_edited_time" ||
                    p.type === "formula" ||
                    p.type === "rollup",
                )
                .map((p) => (
                  <NativeSelectOption key={p.id} value={p.id}>
                    {p.name}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          </div>
          {view.type === "timeline" && doc.deps && (
            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-muted-foreground">Show dependency arrows</span>
              <Checkbox
                disabled={isLocked}
                checked={view.timeline?.showDeps !== false}
                onCheckedChange={(c) =>
                  onUpdateView({
                    timeline: {
                      unit: view.timeline?.unit ?? "month",
                      ...view.timeline,
                      showDeps: Boolean(c),
                    },
                  })
                }
              />
            </label>
          )}
        </div>
      )}

      {view.type === "gallery" && (
        <div className="space-y-1.5 border-b border-border/60 pb-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Card size</span>
            <NativeSelect
              size="sm"
              disabled={isLocked}
              value={view.cardSize ?? "medium"}
              onChange={(e) =>
                onUpdateView({ cardSize: e.target.value as "small" | "medium" | "large" })
              }
              className="h-7 w-32 text-xs"
            >
              <NativeSelectOption value="small">Small</NativeSelectOption>
              <NativeSelectOption value="medium">Medium</NativeSelectOption>
              <NativeSelectOption value="large">Large</NativeSelectOption>
            </NativeSelect>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Card preview</span>
            <NativeSelect
              size="sm"
              disabled={isLocked}
              value={view.coverProp ?? "body"}
              onChange={(e) => onUpdateView({ coverProp: e.target.value })}
              className="h-7 w-36 text-xs"
            >
              <NativeSelectOption value="body">Page cover & content</NativeSelectOption>
              <NativeSelectOption value="none">None</NativeSelectOption>
              {doc.props
                .filter((p) => p.type === "files")
                .map((fp) => (
                  <NativeSelectOption key={fp.id} value={fp.id}>
                    Files: {fp.name}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          </div>
        </div>
      )}

      {view.type === "feed" && (
        <label className="flex cursor-pointer items-center justify-between border-b border-border/60 pb-2.5">
          <span className="text-muted-foreground">Show page body preview</span>
          <Checkbox
            disabled={isLocked}
            checked={view.feed?.showBody !== false}
            onCheckedChange={(c) => onUpdateView({ feed: { showBody: Boolean(c) } })}
          />
        </label>
      )}

      {/* Sub-items & Dependencies */}
      <div className="space-y-2 border-b border-border/60 pb-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1 text-muted-foreground">
            <PikaIcon icon={GitBranchIcon} className="size-3" />
            <span>Sub-items</span>
          </span>
          {doc.subitems ? (
            <div className="flex items-center gap-1">
              <NativeSelect
                size="sm"
                disabled={isLocked}
                value={view.subMode ?? "nested"}
                onChange={(e) =>
                  onUpdateView({ subMode: e.target.value as "nested" | "parents" | "flat" })
                }
                className="h-7 text-xs"
              >
                <NativeSelectOption value="nested">Nested tree</NativeSelectOption>
                <NativeSelectOption value="parents">Parents only</NativeSelectOption>
                <NativeSelectOption value="flat">Flat</NativeSelectOption>
              </NativeSelect>
              {!isLocked && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateDoc(disableDatabaseHierarchyFeature(doc, "subitems", false))
                  }
                  className="cursor-pointer rounded px-1.5 py-0.5 text-[10px] text-destructive hover:bg-destructive/10"
                >
                  Off
                </button>
              )}
            </div>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isLocked}
              onClick={() => onUpdateDoc(enableDatabaseHierarchyFeature(doc, "subitems"))}
              className="h-6 px-2 text-[11px]"
            >
              Turn on
            </Button>
          )}
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Dependencies</span>
          {doc.deps ? (
            <div className="flex items-center gap-1">
              <NativeSelect
                size="sm"
                disabled={isLocked}
                value={doc.deps.shift}
                onChange={(e) =>
                  onUpdateDoc({
                    ...doc,
                    deps: { ...doc.deps!, shift: e.target.value as "overlap" | "gap" | "none" },
                  })
                }
                className="h-7 text-xs"
              >
                <NativeSelectOption value="overlap">Shift overlapping</NativeSelectOption>
                <NativeSelectOption value="gap">Preserve gap</NativeSelectOption>
                <NativeSelectOption value="none">Manual dates</NativeSelectOption>
              </NativeSelect>
              {!isLocked && (
                <button
                  type="button"
                  onClick={() => onUpdateDoc(disableDatabaseHierarchyFeature(doc, "deps", false))}
                  className="cursor-pointer rounded px-1.5 py-0.5 text-[10px] text-destructive hover:bg-destructive/10"
                >
                  Off
                </button>
              )}
            </div>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isLocked}
              onClick={() => onUpdateDoc(enableDatabaseHierarchyFeature(doc, "deps"))}
              className="h-6 px-2 text-[11px]"
            >
              Turn on
            </Button>
          )}
        </div>
      </div>

      {/* Visible Fields Checklist */}
      <div className="space-y-1">
        <span className="block text-[11px] font-medium text-muted-foreground">
          Visible properties
        </span>
        <div className="max-h-36 space-y-1 overflow-y-auto">
          {orderedProps
            .filter((p) => p.type !== "title")
            .map((p) => {
              const hidden = view.hidden.includes(p.id);
              return (
                <label
                  key={p.id}
                  className="flex cursor-pointer items-center justify-between rounded px-1.5 py-1 hover:bg-surface"
                >
                  <span className="truncate">{p.name}</span>
                  <Checkbox
                    disabled={isLocked}
                    checked={!hidden}
                    onCheckedChange={(checked) => {
                      const nextHidden = checked
                        ? view.hidden.filter((id) => id !== p.id)
                        : [...view.hidden, p.id];
                      onUpdateView({ hidden: nextHidden });
                    }}
                  />
                </label>
              );
            })}
        </div>
      </div>

      {onDeleteView && doc.views.length > 1 && !isLocked && (
        <div className="border-t border-border/60 pt-2">
          <button
            type="button"
            onClick={() => {
              onDeleteView();
              onClose();
            }}
            className="w-full cursor-pointer rounded-md border border-destructive/30 py-1 text-[11px] font-medium text-destructive hover:bg-destructive/10"
          >
            Delete view
          </button>
        </div>
      )}
    </div>
  );
}
