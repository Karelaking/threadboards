"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { ArrowRightIcon } from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { DB_READONLY_PROPS, type DbProperty, type ModusDatabaseDoc } from "@/lib/modus-db";
import { applyCsvMergePlan, buildCsvMergePlan, type CsvMergePlan } from "@/lib/modus-db-features";

export function DbCsvMergeDialog({
  open,
  csvText,
  doc,
  onOpenChange,
  onApply,
}: {
  open: boolean;
  csvText: string | null;
  doc: ModusDatabaseDoc;
  onOpenChange: (open: boolean) => void;
  onApply: (nextDoc: ModusDatabaseDoc, summary: string) => void;
}) {
  const seed = `${open ? "1" : "0"}:${csvText ?? ""}`;
  const [mergeState, setMergeState] = React.useState<{
    seed: string;
    mappings: string[] | undefined;
    mode: "append" | "upsert";
    keyPropId: string;
  }>(() => ({
    seed,
    mappings: undefined,
    mode: "upsert",
    keyPropId: "title",
  }));
  const curMerge =
    mergeState.seed === seed
      ? mergeState
      : { seed, mappings: undefined, mode: "upsert" as const, keyPropId: "title" };
  const { mappings, mode, keyPropId } = curMerge;
  const setMappings = (nextMappings: string[] | undefined) =>
    setMergeState({ ...curMerge, mappings: nextMappings });
  const setMode = (nextMode: "append" | "upsert") => setMergeState({ ...curMerge, mode: nextMode });
  const setKeyPropId = (nextKeyPropId: string) =>
    setMergeState({ ...curMerge, keyPropId: nextKeyPropId });

  const plan: CsvMergePlan | null = React.useMemo(() => {
    if (!csvText) return null;
    return buildCsvMergePlan(doc, csvText, mappings, mode, keyPropId);
  }, [csvText, doc, keyPropId, mappings, mode]);

  const editableTargets = React.useMemo(
    () => doc.props.filter((p) => p.type === "title" || !DB_READONLY_PROPS.has(p.type)),
    [doc.props],
  );

  const keyOptions = React.useMemo(() => {
    if (!plan) return [];
    return Array.from(
      new Set(plan.colMappings.map((c) => c.targetPropId).filter((id) => id && id !== "+")),
    )
      .map((id) => doc.props.find((p) => p.id === id))
      .filter((p): p is DbProperty => Boolean(p));
  }, [doc.props, plan]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[min(44rem,calc(100dvh-2rem))] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base">Merge CSV into {doc.title}</DialogTitle>
          <DialogDescription className="text-xs">
            Map CSV columns to existing or new properties, then append or update rows by key.
          </DialogDescription>
        </DialogHeader>

        {!plan ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            CSV must have a header row and at least one data row.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="max-h-60 space-y-1.5 overflow-y-auto pr-0.5">
              {plan.colMappings.map((col) => (
                <div
                  key={col.colIndex}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-surface/40 px-2.5 py-1.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-foreground">{col.header}</div>
                    {col.sample && (
                      <div className="truncate text-[11px] text-muted-foreground">{col.sample}</div>
                    )}
                  </div>
                  <PikaIcon
                    icon={ArrowRightIcon}
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                  <NativeSelect
                    size="sm"
                    value={col.targetPropId}
                    onChange={(e) => {
                      const nextMap = plan.colMappings.map((c) =>
                        c.colIndex === col.colIndex ? e.target.value : c.targetPropId,
                      );
                      setMappings(nextMap);
                    }}
                    className="h-7 w-44 text-xs"
                  >
                    <NativeSelectOption value="">— Skip column —</NativeSelectOption>
                    <NativeSelectOption value="+">+ Create new property</NativeSelectOption>
                    {editableTargets.map((p) => (
                      <NativeSelectOption key={p.id} value={p.id}>
                        {p.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>
              ))}
            </div>

            <div className="space-y-2 rounded-xl border border-border/75 bg-surface/40 p-3 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="radio"
                    name="csv-merge-mode"
                    checked={mode === "append"}
                    onChange={() => setMode("append")}
                    className="accent-brand-purple"
                  />
                  <span>Append all as new rows</span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="radio"
                    name="csv-merge-mode"
                    checked={mode === "upsert"}
                    onChange={() => setMode("upsert")}
                    className="accent-brand-purple"
                  />
                  <span>Upsert matching rows by:</span>
                </label>
                {mode === "upsert" && keyOptions.length > 0 && (
                  <NativeSelect
                    size="sm"
                    value={plan.keyPropId}
                    onChange={(e) => setKeyPropId(e.target.value)}
                    className="h-7 text-xs"
                  >
                    {keyOptions.map((p) => (
                      <NativeSelectOption key={p.id} value={p.id}>
                        {p.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                )}
              </div>

              <p className="text-[11px] font-medium text-brand-purple">
                Plan: Add {plan.addCount} · Update {plan.updateCount}
                {plan.newPropsCount > 0 ? ` · Create ${plan.newPropsCount} properties` : ""}
                {plan.skippedCount > 0 ? ` · Skip ${plan.skippedCount}` : ""}
              </p>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!plan}
            onClick={() => {
              if (!plan) return;
              const { nextDoc, added, updated } = applyCsvMergePlan(doc, plan);
              onApply(nextDoc, `Merged CSV: ${added} added, ${updated} updated.`);
              onOpenChange(false);
            }}
            className="bg-brand-purple text-xs text-brand-purple-foreground hover:bg-brand-purple/90"
          >
            Apply merge
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
