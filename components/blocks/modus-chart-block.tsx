"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  CheckTickCircleIcon,
  DeleteDustbin01Icon,
  MultipleCrossCancelIcon,
  PencilEditIcon,
  PlusIcon,
} from "@pikaicons/core-free";

import { ChartCanvas, getTypeLabel } from "@/components/blocks/chart/chart-canvas";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  isPieLikeChart,
  makeUniqueSeriesKey,
  MODUS_CHART_HEIGHT_OPTIONS,
  MODUS_CHART_PALETTE_OPTIONS,
  MODUS_CHART_TYPE_OPTIONS,
  type ModusChartDatum,
  type ModusChartDoc,
  type ModusChartHeight,
  type ModusChartPalette,
  type ModusChartSeries,
  type ModusChartType,
  normalizeChartDoc,
  parseChartJson,
  serializeChartJson,
  supportsStacking,
} from "@/lib/modus-chart";
import { cn } from "@/lib/utils";

type EditorTab = "data" | "style" | "json";

export interface ModusChartBlockViewProps {
  chartJson: string;
  editable: boolean;
  onChange: (nextChartJson: string) => void;
  onRemove?: () => void;
}

const CHART_SYNC_DEBOUNCE_MS = 120;

export const ModusChartBlockView = React.memo(function ModusChartBlockView({
  chartJson,
  editable,
  onChange,
  onRemove,
}: ModusChartBlockViewProps) {
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  const [editing, setEditing] = React.useState(false);
  const [tab, setTab] = React.useState<EditorTab>("data");
  const [jsonDraft, setJsonDraft] = React.useState("");
  const [jsonError, setJsonError] = React.useState<string | null>(null);

  const initialDoc = React.useMemo(() => parseChartJson(chartJson), [chartJson]);
  const [doc, setDoc] = React.useState<ModusChartDoc>(initialDoc);

  const latestDocRef = React.useRef<ModusChartDoc>(doc);
  const lastCommittedJsonRef = React.useRef<string>(chartJson);
  const pendingJsonRef = React.useRef<string | null>(null);
  const syncTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const onChangeRef = React.useRef(onChange);

  React.useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Sync external updates (e.g. Raw Markdown / Split edits) without clobbering active typing
  React.useEffect(() => {
    if (chartJson === lastCommittedJsonRef.current) return;
    if (pendingJsonRef.current !== null) return;
    const parsed = parseChartJson(chartJson);
    lastCommittedJsonRef.current = chartJson;
    latestDocRef.current = parsed;
    setDoc(parsed);
  }, [chartJson]);

  const flushPendingCommit = React.useCallback(() => {
    if (syncTimerRef.current !== null) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    const nextJson = pendingJsonRef.current;
    if (nextJson === null) return;
    pendingJsonRef.current = null;
    if (nextJson === lastCommittedJsonRef.current) return;
    lastCommittedJsonRef.current = nextJson;
    onChangeRef.current(nextJson);
  }, []);

  // Flush any pending chart edits on unmount (e.g. page switch / close)
  React.useEffect(() => {
    return () => {
      flushPendingCommit();
    };
  }, [flushPendingCommit]);

  React.useEffect(() => {
    if (editing && tab === "json") {
      setJsonDraft(serializeChartJson(latestDocRef.current));
      setJsonError(null);
    }
  }, [editing, tab]);

  // Prevent ProseMirror from intercepting keystrokes inside chart block inputs, selects, or JSON editor
  React.useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const stopKey = (ev: Event) => {
      ev.stopPropagation();
    };
    el.addEventListener("keydown", stopKey);
    el.addEventListener("keyup", stopKey);
    el.addEventListener("keypress", stopKey);
    return () => {
      el.removeEventListener("keydown", stopKey);
      el.removeEventListener("keyup", stopKey);
      el.removeEventListener("keypress", stopKey);
    };
  }, []);

  const commitDoc = React.useCallback(
    (updater: (prev: ModusChartDoc) => ModusChartDoc, immediate = false) => {
      const next = updater(latestDocRef.current);
      latestDocRef.current = next;
      setDoc(next);
      const nextJson = serializeChartJson(next);
      pendingJsonRef.current = nextJson;
      if (immediate) {
        flushPendingCommit();
        return;
      }
      if (syncTimerRef.current !== null) {
        clearTimeout(syncTimerRef.current);
      }
      syncTimerRef.current = setTimeout(() => {
        flushPendingCommit();
      }, CHART_SYNC_DEBOUNCE_MS);
    },
    [flushPendingCommit],
  );

  const handleUpdateSeriesLabel = (seriesIndex: number, nextLabel: string) => {
    commitDoc((prev) => ({
      ...prev,
      series: prev.series.map((s, idx) => (idx === seriesIndex ? { ...s, label: nextLabel } : s)),
    }));
  };

  const handleAddSeries = () => {
    commitDoc((prev) => {
      const usedKeys = new Set(prev.series.map((s) => s.key));
      const label = `Series ${String.fromCharCode(65 + (prev.series.length % 26))}`;
      const key = makeUniqueSeriesKey(label, usedKeys);
      const nextSeries: ModusChartSeries[] = [...prev.series, { key, label }];
      const nextData: ModusChartDatum[] = prev.data.map((row) => ({ ...row, [key]: 0 }));
      return { ...prev, series: nextSeries, data: nextData };
    }, true);
  };

  const handleRemoveSeries = (seriesKey: string) => {
    commitDoc((prev) => {
      if (prev.series.length <= 1) return prev;
      const nextSeries = prev.series.filter((s) => s.key !== seriesKey);
      const nextData = prev.data.map((row) => {
        const clone: ModusChartDatum = { label: row.label };
        for (const s of nextSeries) {
          clone[s.key] = row[s.key] ?? 0;
        }
        return clone;
      });
      return { ...prev, series: nextSeries, data: nextData };
    }, true);
  };

  const handleUpdateCell = (rowIndex: number, fieldKey: string, rawVal: string) => {
    commitDoc((prev) => ({
      ...prev,
      data: prev.data.map((row, idx) => {
        if (idx !== rowIndex) return row;
        if (fieldKey === "label") {
          return { ...row, label: rawVal };
        }
        const num = Number(rawVal);
        return { ...row, [fieldKey]: Number.isFinite(num) ? num : 0 };
      }),
    }));
  };

  const handleAddRow = () => {
    commitDoc((prev) => {
      const newRow: ModusChartDatum = { label: `Item ${prev.data.length + 1}` };
      for (const s of prev.series) {
        newRow[s.key] = 0;
      }
      return { ...prev, data: [...prev.data, newRow] };
    }, true);
  };

  const handleRemoveRow = (rowIndex: number) => {
    commitDoc(
      (prev) => ({
        ...prev,
        data: prev.data.filter((_, idx) => idx !== rowIndex),
      }),
      true,
    );
  };

  const handleApplyJson = () => {
    try {
      const parsed = JSON.parse(jsonDraft);
      const normalized = normalizeChartDoc(parsed, doc.type);
      commitDoc(() => normalized, true);
      setJsonError(null);
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : "Invalid JSON");
    }
  };

  const canStack = supportsStacking(doc.type) && doc.series.length > 1;
  const visibleSeries = isPieLikeChart(doc.type) ? doc.series.slice(0, 1) : doc.series;

  return (
    <div ref={hostRef} contentEditable={false} className="my-2.5 w-full">
      <Card
        data-slot="chart-card"
        size="sm"
        className="w-full rounded-xl border border-border bg-surface text-surface-foreground shadow-none"
      >
        <CardHeader className="gap-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="truncate">{doc.title || "Untitled Chart"}</CardTitle>
            <span className="font-mono text-[11px] text-muted-foreground">
              {getTypeLabel(doc.type)}
            </span>
          </div>
          {doc.description && (
            <CardDescription className="text-xs">{doc.description}</CardDescription>
          )}
          {editable && (
            <CardAction className="flex items-center gap-1">
              <NativeSelect
                size="sm"
                aria-label="Chart type"
                value={doc.type}
                onChange={(e) =>
                  commitDoc(
                    (prev) => ({
                      ...prev,
                      type: e.target.value as ModusChartType,
                    }),
                    true,
                  )
                }
                className="w-32"
              >
                {MODUS_CHART_TYPE_OPTIONS.map((opt) => (
                  <NativeSelectOption key={opt.value} value={opt.value}>
                    {opt.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <Button
                type="button"
                variant={editing ? "secondary" : "ghost"}
                size="xs"
                aria-pressed={editing}
                onClick={() => setEditing((v) => !v)}
                className="h-7 gap-1 px-2 text-xs"
              >
                <PikaIcon icon={editing ? CheckTickCircleIcon : PencilEditIcon} />
                {editing ? "Done" : "Edit"}
              </Button>
              {onRemove && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Remove chart block"
                  onClick={onRemove}
                  className="size-7 text-muted-foreground hover:text-destructive"
                >
                  <PikaIcon icon={DeleteDustbin01Icon} />
                </Button>
              )}
            </CardAction>
          )}
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          <ChartCanvas doc={doc} />

          {editing && editable && (
            <>
              <Separator />
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1 rounded-lg bg-muted/60 p-0.5">
                    {(
                      [
                        { id: "data", label: "Data" },
                        { id: "style", label: "Style" },
                        { id: "json", label: "JSON" },
                      ] as const
                    ).map((item) => (
                      <Button
                        key={item.id}
                        type="button"
                        variant={tab === item.id ? "secondary" : "ghost"}
                        size="xs"
                        aria-pressed={tab === item.id}
                        onClick={() => setTab(item.id)}
                        className={cn(
                          "h-6 px-2.5 text-[11px]",
                          tab === item.id
                            ? "bg-background text-foreground shadow-xs"
                            : "text-muted-foreground",
                        )}
                      >
                        {item.label}
                      </Button>
                    ))}
                  </div>

                  {tab === "data" && (
                    <div className="flex items-center gap-1.5">
                      {!isPieLikeChart(doc.type) && doc.series.length < 6 && (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={handleAddSeries}
                          className="h-6 gap-1 px-2 text-[11px]"
                        >
                          <PikaIcon icon={PlusIcon} />
                          Add series
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={handleAddRow}
                        className="h-6 gap-1 px-2 text-[11px]"
                      >
                        <PikaIcon icon={PlusIcon} />
                        Add row
                      </Button>
                    </div>
                  )}
                </div>

                {tab === "data" && (
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full min-w-96 border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-border bg-muted/40">
                          <th className="min-w-32 px-2 py-1.5 text-left font-medium text-muted-foreground">
                            Label
                          </th>
                          {visibleSeries.map((s) => {
                            const origIdx = doc.series.findIndex((item) => item.key === s.key);
                            return (
                              <th key={s.key} className="min-w-28 px-1.5 py-1 text-left">
                                <div className="flex items-center gap-1">
                                  <Input
                                    value={s.label}
                                    aria-label={`Series name for ${s.key}`}
                                    onChange={(e) =>
                                      handleUpdateSeriesLabel(origIdx, e.target.value)
                                    }
                                    className="h-6 border-transparent bg-transparent px-1.5 text-xs font-medium shadow-none focus-visible:border-input focus-visible:bg-background"
                                  />
                                  {!isPieLikeChart(doc.type) && doc.series.length > 1 && (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon-xs"
                                      aria-label={`Remove ${s.label} series`}
                                      onClick={() => handleRemoveSeries(s.key)}
                                      className="size-5 shrink-0 text-muted-foreground hover:text-destructive"
                                    >
                                      <PikaIcon icon={MultipleCrossCancelIcon} />
                                    </Button>
                                  )}
                                </div>
                              </th>
                            );
                          })}
                          <th className="w-8 px-1" aria-label="Row actions" />
                        </tr>
                      </thead>
                      <tbody>
                        {doc.data.map((row, rowIdx) => (
                          <tr
                            key={rowIdx}
                            className="border-b border-border/60 last:border-b-0 hover:bg-muted/20"
                          >
                            <td className="px-1.5 py-1">
                              <Input
                                value={row.label}
                                aria-label={`Row ${rowIdx + 1} label`}
                                onChange={(e) => handleUpdateCell(rowIdx, "label", e.target.value)}
                                className="h-7 px-2 text-xs"
                              />
                            </td>
                            {visibleSeries.map((s) => (
                              <td key={s.key} className="px-1.5 py-1">
                                <Input
                                  type="number"
                                  step="any"
                                  value={String(row[s.key] ?? 0)}
                                  aria-label={`${row.label || `Row ${rowIdx + 1}`} ${s.label}`}
                                  onChange={(e) => handleUpdateCell(rowIdx, s.key, e.target.value)}
                                  className="h-7 px-2 font-mono text-xs tabular-nums"
                                />
                              </td>
                            ))}
                            <td className="px-1 py-1 text-center">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                aria-label={`Delete row ${row.label || rowIdx + 1}`}
                                onClick={() => handleRemoveRow(rowIdx)}
                                className="size-6 text-muted-foreground hover:text-destructive"
                              >
                                <PikaIcon icon={DeleteDustbin01Icon} />
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {tab === "style" && (
                  <div className="flex flex-col gap-3">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <label className="flex flex-col gap-1 text-xs">
                        <span className="font-medium text-muted-foreground">Title</span>
                        <Input
                          value={doc.title}
                          placeholder="Chart title"
                          onChange={(e) =>
                            commitDoc((prev) => ({ ...prev, title: e.target.value }))
                          }
                          className="h-8 text-xs"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-xs">
                        <span className="font-medium text-muted-foreground">Description</span>
                        <Input
                          value={doc.description}
                          placeholder="Optional subtitle"
                          onChange={(e) =>
                            commitDoc((prev) => ({ ...prev, description: e.target.value }))
                          }
                          className="h-8 text-xs"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-xs">
                        <span className="font-medium text-muted-foreground">Palette</span>
                        <NativeSelect
                          value={doc.palette}
                          aria-label="Color palette"
                          onChange={(e) =>
                            commitDoc(
                              (prev) => ({
                                ...prev,
                                palette: e.target.value as ModusChartPalette,
                              }),
                              true,
                            )
                          }
                          className="w-full"
                        >
                          {MODUS_CHART_PALETTE_OPTIONS.map((opt) => (
                            <NativeSelectOption key={opt.value} value={opt.value}>
                              {opt.label}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                      </label>
                      <label className="flex flex-col gap-1 text-xs">
                        <span className="font-medium text-muted-foreground">Height</span>
                        <NativeSelect
                          value={doc.height}
                          aria-label="Chart height"
                          onChange={(e) =>
                            commitDoc(
                              (prev) => ({
                                ...prev,
                                height: e.target.value as ModusChartHeight,
                              }),
                              true,
                            )
                          }
                          className="w-full"
                        >
                          {MODUS_CHART_HEIGHT_OPTIONS.map((opt) => (
                            <NativeSelectOption key={opt.value} value={opt.value}>
                              {opt.label}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-0.5 text-xs">
                      <label className="flex cursor-pointer items-center gap-2">
                        <Switch
                          size="sm"
                          checked={doc.showLegend}
                          onCheckedChange={(checked) =>
                            commitDoc((prev) => ({ ...prev, showLegend: checked }), true)
                          }
                        />
                        <span className="text-muted-foreground">Legend</span>
                      </label>
                      {!isPieLikeChart(doc.type) && (
                        <label className="flex cursor-pointer items-center gap-2">
                          <Switch
                            size="sm"
                            checked={doc.showGrid}
                            onCheckedChange={(checked) =>
                              commitDoc((prev) => ({ ...prev, showGrid: checked }), true)
                            }
                          />
                          <span className="text-muted-foreground">Grid</span>
                        </label>
                      )}
                      <label className="flex cursor-pointer items-center gap-2">
                        <Switch
                          size="sm"
                          checked={doc.showLabels}
                          onCheckedChange={(checked) =>
                            commitDoc((prev) => ({ ...prev, showLabels: checked }), true)
                          }
                        />
                        <span className="text-muted-foreground">Labels</span>
                      </label>
                      {canStack && (
                        <label className="flex cursor-pointer items-center gap-2">
                          <Switch
                            size="sm"
                            checked={doc.stacked}
                            onCheckedChange={(checked) =>
                              commitDoc((prev) => ({ ...prev, stacked: checked }), true)
                            }
                          />
                          <span className="text-muted-foreground">Stacked</span>
                        </label>
                      )}
                    </div>
                  </div>
                )}

                {tab === "json" && (
                  <div className="flex flex-col gap-2">
                    <Textarea
                      value={jsonDraft}
                      spellCheck={false}
                      aria-label="Chart JSON configuration"
                      onChange={(e) => {
                        setJsonDraft(e.target.value);
                        if (jsonError) setJsonError(null);
                      }}
                      className="min-h-44 font-mono text-xs leading-relaxed"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-destructive">{jsonError ?? ""}</span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => {
                            setJsonDraft(serializeChartJson(doc));
                            setJsonError(null);
                          }}
                          className="h-7 px-2.5 text-xs"
                        >
                          Reset
                        </Button>
                        <Button
                          type="button"
                          variant="default"
                          size="xs"
                          onClick={handleApplyJson}
                          className="h-7 px-3 text-xs"
                        >
                          Apply JSON
                        </Button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
});
