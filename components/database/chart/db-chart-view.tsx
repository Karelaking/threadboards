"use client";

import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { DbEmptyState, getNotionColorVars } from "@/components/database/db-cell-renderer";
import {
  DB_STATUS_GROUP_LABELS,
  type DbChartConfig,
  type DbExternalDbMap,
  type DbOptionColor,
  type DbProperty,
  type DbRow,
  type DbStatusGroup,
  type DbView,
  effectivePropType,
  formatYmd,
  getFileItems,
  getPersonName,
  getPropDisplayText,
  getPropOption,
  getRelationRows,
  getRowPropValue,
  isOptionProp,
  type ModusDatabaseDoc,
  parseDateRangeValue,
} from "@/lib/modus-db";
import type { FxValue } from "@/lib/modus-db-formula";

const CHART_PALETTES: Record<NonNullable<DbChartConfig["palette"]>, readonly string[]> = {
  auto: [
    "var(--notion-t-purple)",
    "var(--notion-t-blue)",
    "var(--notion-t-green)",
    "var(--notion-t-orange)",
    "var(--notion-t-pink)",
    "var(--notion-t-red)",
    "var(--notion-t-yellow)",
    "var(--notion-t-gray)",
  ],
  mono: [
    "var(--foreground)",
    "oklch(0.45 0.01 280)",
    "oklch(0.58 0.01 280)",
    "oklch(0.7 0.01 280)",
    "oklch(0.8 0.01 280)",
  ],
  vivid: ["#7c3aed", "#2563eb", "#059669", "#d97706", "#db2777", "#dc2626", "#0891b2", "#4f46e5"],
  warm: ["#dc2626", "#ea580c", "#d97706", "#ca8a04", "#db2777", "#be123c"],
  cool: ["#2563eb", "#0891b2", "#0d9488", "#059669", "#4f46e5", "#7c3aed"],
};

const CHART_MAX_SERIES = 8;

function formatDateBucket(
  ymd: string,
  unit: NonNullable<DbChartConfig["xUnit"]>,
): { key: string; label: string; ord: string } {
  const [y, m] = [ymd.slice(0, 4), Number(ymd.slice(5, 7))];
  if (unit === "year") return { key: y, label: y, ord: y };
  if (unit === "month") {
    const dt = new Date(Number(y), (m || 1) - 1, 1);
    return {
      key: ymd.slice(0, 7),
      label: dt.toLocaleDateString(undefined, { month: "short", year: "numeric" }),
      ord: ymd.slice(0, 7),
    };
  }
  if (unit === "week") {
    const dt = new Date(Number(y), (m || 1) - 1, Number(ymd.slice(8, 10)) || 1);
    dt.setDate(dt.getDate() - dt.getDay());
    const start = formatYmd(dt);
    return { key: start, label: `Wk ${start.slice(5)}`, ord: start };
  }
  return { key: ymd, label: ymd, ord: ymd };
}

export function DbChartView({
  doc,
  view,
  rows,
  hasActiveFilter = false,
  formulaCache,
  externalDbs,
  onUpdateView,
  onOpenRow,
  onClearFilters,
}: {
  doc: ModusDatabaseDoc;
  view: DbView;
  rows: DbRow[];
  hasActiveFilter?: boolean;
  formulaCache: Map<string, FxValue>;
  externalDbs?: DbExternalDbMap;
  onUpdateView: (patch: Partial<DbView>) => void;
  onOpenRow?: (rowId: string) => void;
  onClearFilters?: () => void;
}) {
  const [drilldown, setDrilldown] = React.useState<{ label: string; rows: DbRow[] } | null>(null);

  const cfg: DbChartConfig = React.useMemo(
    () => ({
      kind: view.chart?.kind ?? "bar",
      xProp:
        view.chart?.xProp ??
        doc.props.find((p) => p.type === "status" || p.type === "select")?.id ??
        doc.props[0]?.id,
      yProp: view.chart?.yProp ?? "count",
      agg: view.chart?.agg ?? "count",
      groupProp: view.chart?.groupProp,
      xUnit: view.chart?.xUnit ?? "month",
      byGroup: view.chart?.byGroup,
      sort: view.chart?.sort ?? "default",
      omitEmpty: view.chart?.omitEmpty,
      palette: view.chart?.palette ?? "auto",
      height: view.chart?.height ?? "medium",
      showLegend: view.chart?.showLegend !== false,
      showValues: view.chart?.showValues !== false,
      showGrid: view.chart?.showGrid !== false,
    }),
    [doc.props, view.chart],
  );

  const xProp = doc.props.find((p) => p.id === cfg.xProp) ?? doc.props[0];
  const numericProps = React.useMemo(
    () =>
      doc.props.filter((p) => {
        const eff = effectivePropType(doc, p, formulaCache, externalDbs);
        return eff === "number" || eff === "unique_id";
      }),
    [doc, externalDbs, formulaCache],
  );
  const yProp = numericProps.find((p) => p.id === cfg.yProp) ?? null;
  const seriesProp =
    cfg.kind !== "donut" && cfg.groupProp && cfg.groupProp !== xProp?.id
      ? (doc.props.find((p) => p.id === cfg.groupProp) ?? null)
      : null;

  const isXDate = xProp && effectivePropType(doc, xProp, formulaCache, externalDbs) === "date";
  const paletteColors = CHART_PALETTES[cfg.palette ?? "auto"];

  const { chartRows, seriesList } = React.useMemo(() => {
    if (!xProp)
      return {
        chartRows: [],
        seriesList: [] as Array<{ key: string; label: string; color: string }>,
      };

    const extractKeys = (
      row: DbRow,
      prop: DbProperty,
    ): Array<{ key: string; label: string; color?: string; ord?: string | number }> => {
      const val = getRowPropValue(doc, row, prop, formulaCache, undefined, externalDbs);
      if (cfg.byGroup && prop.type === "status") {
        const opt = getPropOption(prop, val);
        if (!opt) return [];
        const g = opt.group ?? "todo";
        const colMap: Record<DbStatusGroup, DbOptionColor> = {
          todo: "default",
          doing: "blue",
          done: "green",
        };
        return [
          {
            key: `g:${g}`,
            label: DB_STATUS_GROUP_LABELS[g],
            color: getNotionColorVars(colMap[g]).fg,
            ord: ["todo", "doing", "done"].indexOf(g),
          },
        ];
      }
      if (isOptionProp(prop.type)) {
        const ids = Array.isArray(val) ? val.map(String) : val ? [String(val)] : [];
        return ids
          .map((id) => {
            const idx = (prop.options ?? []).findIndex((o) => o.id === id);
            const opt = prop.options?.[idx];
            return opt
              ? {
                  key: `o:${id}`,
                  label: opt.name,
                  color: getNotionColorVars(opt.color).fg,
                  ord: idx,
                }
              : null;
          })
          .filter((x): x is { key: string; label: string; color: string; ord: number } =>
            Boolean(x),
          );
      }
      if (prop.type === "relation") {
        const rels = getRelationRows(doc, row, prop, externalDbs);
        return rels.map((r) => ({ key: `r:${r.id}`, label: r.title || "Untitled" }));
      }
      if (prop.type === "files") {
        return getFileItems(val).map((f) => ({ key: `f:${f.name}`, label: f.name }));
      }
      if (prop.type === "person" || prop.type === "created_by" || prop.type === "last_edited_by") {
        const ids = Array.isArray(val) ? val.map(String) : [];
        return ids.map((id) => ({ key: `u:${id}`, label: getPersonName(doc, id) }));
      }
      const eff = effectivePropType(doc, prop, formulaCache, externalDbs);
      if (eff === "date") {
        const r = parseDateRangeValue(val);
        const ymd =
          r?.start.slice(0, 10) ??
          (typeof val === "string" && /^\d{4}-\d{2}-\d{2}/.test(val) ? val.slice(0, 10) : "");
        return ymd ? [formatDateBucket(ymd, cfg.xUnit ?? "month")] : [];
      }
      if (eff === "checkbox") {
        return [
          { key: val ? "b:1" : "b:0", label: val ? "Checked" : "Unchecked", ord: val ? 0 : 1 },
        ];
      }
      const text = getPropDisplayText(doc, row, prop, formulaCache, externalDbs).trim();
      return text ? [{ key: `t:${text}`, label: text }] : [];
    };

    const aggVal = (nums: number[], count: number) => {
      if (!yProp || cfg.agg === "count") return count;
      if (nums.length === 0) return 0;
      if (cfg.agg === "avg")
        return Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2));
      if (cfg.agg === "min") return Math.min(...nums);
      if (cfg.agg === "max") return Math.max(...nums);
      return Number(nums.reduce((a, b) => a + b, 0).toFixed(2));
    };

    const cats = new Map<
      string,
      {
        key: string;
        label: string;
        color: string;
        ord?: string | number;
        empty?: boolean;
        rows: DbRow[];
        nums: number[];
        bySer: Map<string, { nums: number[]; count: number }>;
      }
    >();
    const seriesMap = new Map<
      string,
      { key: string; label: string; color: string; ord?: string | number; count: number }
    >();

    for (const row of rows) {
      const numRaw =
        yProp && cfg.agg !== "count"
          ? getRowPropValue(doc, row, yProp, formulaCache, undefined, externalDbs)
          : 1;
      const num =
        yProp && cfg.agg !== "count"
          ? typeof numRaw === "number"
            ? numRaw
            : Number(String(numRaw ?? "").replace(/[,₹$₩%\s]/g, ""))
          : 1;
      if (
        yProp &&
        cfg.agg !== "count" &&
        (numRaw == null || numRaw === "" || !Number.isFinite(num))
      ) {
        continue;
      }

      let xs = extractKeys(row, xProp);
      if (xs.length === 0) {
        if (cfg.omitEmpty) continue;
        xs = [{ key: "__empty__", label: `No ${xProp.name}` }];
      }

      const ss = seriesProp
        ? extractKeys(row, seriesProp)
        : [{ key: "value", label: yProp ? `${yProp.name}` : "Count" }];
      const serItems =
        ss.length > 0 ? ss : [{ key: "__ser_empty__", label: `No ${seriesProp?.name ?? ""}` }];

      for (const x of xs) {
        let cat = cats.get(x.key);
        if (!cat) {
          cat = {
            key: x.key,
            label: x.label,
            color: x.color ?? paletteColors[cats.size % paletteColors.length],
            ord: x.ord,
            empty: x.key === "__empty__",
            rows: [],
            nums: [],
            bySer: new Map(),
          };
          cats.set(x.key, cat);
        }
        cat.rows.push(row);
        cat.nums.push(num);
        for (const s of serItems) {
          if (!seriesMap.has(s.key)) {
            seriesMap.set(s.key, {
              key: s.key,
              label: s.label,
              color: s.color ?? paletteColors[seriesMap.size % paletteColors.length],
              ord: s.ord,
              count: 0,
            });
          }
          seriesMap.get(s.key)!.count++;
          const cell = cat.bySer.get(s.key) ?? { nums: [], count: 0 };
          cell.nums.push(num);
          cell.count++;
          cat.bySer.set(s.key, cell);
        }
      }
    }

    // Fold >8 series into Other
    let finalSeries = Array.from(seriesMap.values());
    let foldedKeys = new Set<string>();
    if (finalSeries.length > CHART_MAX_SERIES) {
      const sortedByCount = finalSeries.toSorted((a, b) => b.count - a.count);
      const keepSet = new Set(sortedByCount.slice(0, CHART_MAX_SERIES - 1).map((s) => s.key));
      foldedKeys = new Set(finalSeries.filter((s) => !keepSet.has(s.key)).map((s) => s.key));
      finalSeries = [
        ...finalSeries.filter((s) => keepSet.has(s.key)),
        { key: "__other__", label: "Other", color: "var(--muted-foreground)", count: 0 },
      ];
    }

    const built = Array.from(cats.values()).map((cat) => {
      const total = aggVal(cat.nums, cat.rows.length);
      const entry: Record<string, string | number | DbRow[] | undefined> & {
        name: string;
        value: number;
        fill: string;
        __rows: DbRow[];
        __ord?: string | number;
      } = {
        name: cat.label,
        value: total,
        fill: cfg.palette && cfg.palette !== "auto" ? paletteColors[0] : cat.color,
        __rows: Array.from(new Set(cat.rows)),
        __ord: cat.ord,
      };
      if (seriesProp) {
        const otherNums: number[] = [];
        let otherCount = 0;
        for (const [sk, cell] of cat.bySer.entries()) {
          if (foldedKeys.has(sk)) {
            otherNums.push(...cell.nums);
            otherCount += cell.count;
          } else {
            entry[sk] = aggVal(cell.nums, cell.count);
          }
        }
        if (foldedKeys.size > 0) entry.__other__ = aggVal(otherNums, otherCount);
      }
      return entry;
    });

    if (cfg.sort === "val_desc") built.sort((a, b) => b.value - a.value);
    else if (cfg.sort === "val_asc") built.sort((a, b) => a.value - b.value);
    else if (cfg.sort === "label_asc") built.sort((a, b) => a.name.localeCompare(b.name));
    else if (cfg.sort === "label_desc") built.sort((a, b) => b.name.localeCompare(a.name));
    else {
      built.sort((a, b) => {
        if (a.__ord != null && b.__ord != null) {
          return a.__ord < b.__ord ? -1 : a.__ord > b.__ord ? 1 : 0;
        }
        return 0;
      });
    }

    return { chartRows: built, seriesList: finalSeries };
  }, [
    cfg.agg,
    cfg.byGroup,
    cfg.omitEmpty,
    cfg.palette,
    cfg.sort,
    cfg.xUnit,
    doc,
    externalDbs,
    formulaCache,
    paletteColors,
    rows,
    seriesProp,
    xProp,
    yProp,
  ]);

  const heightClass = cfg.height === "compact" ? "h-56" : cfg.height === "tall" ? "h-96" : "h-72";

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border/80 bg-card p-4">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border/60 pb-2.5 text-xs">
        <NativeSelect
          size="sm"
          aria-label="Chart type"
          value={cfg.kind}
          onChange={(e) =>
            onUpdateView({ chart: { ...cfg, kind: e.target.value as DbChartConfig["kind"] } })
          }
          className="h-7 text-xs"
        >
          <NativeSelectOption value="bar">Bar</NativeSelectOption>
          <NativeSelectOption value="hbar">H-Bar</NativeSelectOption>
          <NativeSelectOption value="line">Line</NativeSelectOption>
          <NativeSelectOption value="donut">Donut</NativeSelectOption>
        </NativeSelect>

        <div className="flex items-center gap-1">
          <span className="text-muted-foreground">Group:</span>
          <NativeSelect
            size="sm"
            aria-label="X-axis property"
            value={xProp?.id ?? ""}
            onChange={(e) => onUpdateView({ chart: { ...cfg, xProp: e.target.value } })}
            className="h-7 text-xs"
          >
            {doc.props.map((p) => (
              <NativeSelectOption key={p.id} value={p.id}>
                {p.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>

        {isXDate && (
          <NativeSelect
            size="sm"
            aria-label="Date unit"
            value={cfg.xUnit ?? "month"}
            onChange={(e) =>
              onUpdateView({
                chart: { ...cfg, xUnit: e.target.value as DbChartConfig["xUnit"] },
              })
            }
            className="h-7 text-xs"
          >
            <NativeSelectOption value="day">Day</NativeSelectOption>
            <NativeSelectOption value="week">Week</NativeSelectOption>
            <NativeSelectOption value="month">Month</NativeSelectOption>
            <NativeSelectOption value="year">Year</NativeSelectOption>
          </NativeSelect>
        )}

        {cfg.kind !== "donut" && (
          <div className="flex items-center gap-1">
            <span className="text-muted-foreground">Stack:</span>
            <NativeSelect
              size="sm"
              aria-label="Stack series property"
              value={cfg.groupProp ?? ""}
              onChange={(e) =>
                onUpdateView({ chart: { ...cfg, groupProp: e.target.value || undefined } })
              }
              className="h-7 text-xs"
            >
              <NativeSelectOption value="">None</NativeSelectOption>
              {doc.props
                .filter((p) => p.id !== xProp?.id)
                .map((p) => (
                  <NativeSelectOption key={p.id} value={p.id}>
                    {p.name}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          </div>
        )}

        <div className="flex items-center gap-1">
          <span className="text-muted-foreground">Metric:</span>
          <NativeSelect
            size="sm"
            aria-label="Aggregation metric"
            value={cfg.agg}
            onChange={(e) =>
              onUpdateView({ chart: { ...cfg, agg: e.target.value as DbChartConfig["agg"] } })
            }
            className="h-7 text-xs"
          >
            <NativeSelectOption value="count">Count</NativeSelectOption>
            <NativeSelectOption value="sum">Sum</NativeSelectOption>
            <NativeSelectOption value="avg">Average</NativeSelectOption>
            <NativeSelectOption value="min">Min</NativeSelectOption>
            <NativeSelectOption value="max">Max</NativeSelectOption>
          </NativeSelect>
          {cfg.agg !== "count" && numericProps.length > 0 && (
            <NativeSelect
              size="sm"
              aria-label="Y-axis numeric property"
              value={yProp?.id ?? numericProps[0]?.id ?? ""}
              onChange={(e) => onUpdateView({ chart: { ...cfg, yProp: e.target.value } })}
              className="h-7 text-xs"
            >
              {numericProps.map((p) => (
                <NativeSelectOption key={p.id} value={p.id}>
                  {p.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          )}
        </div>

        <NativeSelect
          size="sm"
          aria-label="Chart sort"
          value={cfg.sort ?? "default"}
          onChange={(e) =>
            onUpdateView({ chart: { ...cfg, sort: e.target.value as DbChartConfig["sort"] } })
          }
          className="h-7 text-xs"
        >
          <NativeSelectOption value="default">Sort: Default</NativeSelectOption>
          <NativeSelectOption value="val_desc">Value (High → Low)</NativeSelectOption>
          <NativeSelectOption value="val_asc">Value (Low → High)</NativeSelectOption>
          <NativeSelectOption value="label_asc">Label (A → Z)</NativeSelectOption>
          <NativeSelectOption value="label_desc">Label (Z → A)</NativeSelectOption>
        </NativeSelect>

        <NativeSelect
          size="sm"
          aria-label="Chart palette"
          value={cfg.palette ?? "auto"}
          onChange={(e) =>
            onUpdateView({
              chart: { ...cfg, palette: e.target.value as DbChartConfig["palette"] },
            })
          }
          className="h-7 text-xs"
        >
          <NativeSelectOption value="auto">Palette: Auto</NativeSelectOption>
          <NativeSelectOption value="vivid">Palette: Vivid</NativeSelectOption>
          <NativeSelectOption value="cool">Palette: Cool</NativeSelectOption>
          <NativeSelectOption value="warm">Palette: Warm</NativeSelectOption>
          <NativeSelectOption value="mono">Palette: Monochrome</NativeSelectOption>
        </NativeSelect>

        <label className="flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-surface/60">
          <Checkbox
            checked={Boolean(cfg.omitEmpty)}
            onCheckedChange={(checked) =>
              onUpdateView({ chart: { ...cfg, omitEmpty: Boolean(checked) } })
            }
          />
          <span>Omit empty</span>
        </label>
      </div>

      {rows.length === 0 ? (
        <DbEmptyState
          hasActiveFilter={hasActiveFilter}
          itemLabel="data point"
          onClearFilters={onClearFilters}
          className="py-8"
        />
      ) : chartRows.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
          <p className="text-xs font-medium text-foreground">No chart data to plot</p>
          <p className="max-w-xs text-[11px] leading-relaxed text-muted-foreground">
            The current rows don&apos;t have values for this chart configuration yet. Try a
            different X-axis, date unit, or add values to the plotted property.
          </p>
        </div>
      ) : (
        <ChartContainer config={{}} className={`${heightClass} w-full`}>
          {cfg.kind === "bar" ? (
            <BarChart data={chartRows} margin={{ top: 14, right: 16, left: 4, bottom: 4 }}>
              {cfg.showGrid !== false && <CartesianGrid strokeDasharray="3 3" vertical={false} />}
              <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={11} />
              <YAxis tickLine={false} axisLine={false} fontSize={11} />
              <ChartTooltip content={<ChartTooltipContent />} />
              {seriesProp && cfg.showLegend !== false && <Legend />}
              {seriesProp ? (
                seriesList.map((s) => (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    name={s.label}
                    stackId="stack"
                    fill={s.color}
                    radius={[3, 3, 0, 0]}
                    onClick={(item) => {
                      const matchedRows = (item?.payload as { __rows?: DbRow[] } | undefined)
                        ?.__rows;
                      if (matchedRows)
                        setDrilldown({
                          label: String(item.payload?.name ?? s.label),
                          rows: matchedRows,
                        });
                    }}
                  />
                ))
              ) : (
                <Bar
                  dataKey="value"
                  radius={[6, 6, 0, 0]}
                  onClick={(item) => {
                    const matchedRows = (item?.payload as { __rows?: DbRow[] } | undefined)?.__rows;
                    if (matchedRows)
                      setDrilldown({ label: String(item.payload?.name ?? ""), rows: matchedRows });
                  }}
                >
                  {cfg.showValues !== false && (
                    <LabelList dataKey="value" position="top" fontSize={10} />
                  )}
                  {chartRows.map((entry, idx) => (
                    <Cell key={entry.name} fill={paletteColors[idx % paletteColors.length]} />
                  ))}
                </Bar>
              )}
            </BarChart>
          ) : cfg.kind === "hbar" ? (
            <BarChart
              data={chartRows}
              layout="vertical"
              margin={{ top: 10, right: 20, left: 20, bottom: 4 }}
            >
              {cfg.showGrid !== false && <CartesianGrid strokeDasharray="3 3" horizontal={false} />}
              <XAxis type="number" tickLine={false} axisLine={false} fontSize={11} />
              <YAxis
                dataKey="name"
                type="category"
                tickLine={false}
                axisLine={false}
                fontSize={11}
                width={100}
              />
              <ChartTooltip content={<ChartTooltipContent />} />
              {seriesProp && cfg.showLegend !== false && <Legend />}
              {seriesProp ? (
                seriesList.map((s) => (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    name={s.label}
                    stackId="stack"
                    fill={s.color}
                    radius={[0, 3, 3, 0]}
                  />
                ))
              ) : (
                <Bar
                  dataKey="value"
                  radius={[0, 6, 6, 0]}
                  onClick={(item) => {
                    const matchedRows = (item?.payload as { __rows?: DbRow[] } | undefined)?.__rows;
                    if (matchedRows)
                      setDrilldown({ label: String(item.payload?.name ?? ""), rows: matchedRows });
                  }}
                >
                  {chartRows.map((entry, idx) => (
                    <Cell key={entry.name} fill={paletteColors[idx % paletteColors.length]} />
                  ))}
                </Bar>
              )}
            </BarChart>
          ) : cfg.kind === "line" ? (
            <LineChart data={chartRows} margin={{ top: 14, right: 16, left: 4, bottom: 4 }}>
              {cfg.showGrid !== false && <CartesianGrid strokeDasharray="3 3" vertical={false} />}
              <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={11} />
              <YAxis tickLine={false} axisLine={false} fontSize={11} />
              <ChartTooltip content={<ChartTooltipContent />} />
              {seriesProp ? (
                seriesList.map((s) => (
                  <Line
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={s.color}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                ))
              ) : (
                <Line
                  type="monotone"
                  dataKey="value"
                  stroke={paletteColors[0]}
                  strokeWidth={2.5}
                  dot={{ r: 4 }}
                />
              )}
            </LineChart>
          ) : (
            <PieChart>
              <ChartTooltip content={<ChartTooltipContent />} />
              {cfg.showLegend !== false && <Legend />}
              <Pie
                data={chartRows}
                dataKey="value"
                nameKey="name"
                innerRadius={52}
                outerRadius={96}
                paddingAngle={2}
                onClick={(entry) => {
                  const matchedRows = (entry as { __rows?: DbRow[] } | undefined)?.__rows;
                  if (matchedRows)
                    setDrilldown({ label: String(entry?.name ?? ""), rows: matchedRows });
                }}
              >
                {chartRows.map((entry, idx) => (
                  <Cell key={entry.name} fill={paletteColors[idx % paletteColors.length]} />
                ))}
              </Pie>
            </PieChart>
          )}
        </ChartContainer>
      )}

      {/* Drilldown Modal */}
      <Dialog open={Boolean(drilldown)} onOpenChange={(o) => !o && setDrilldown(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm">
              {drilldown?.label} ({drilldown?.rows.length ?? 0} rows)
            </DialogTitle>
          </DialogHeader>
          <div className="max-h-72 space-y-1 overflow-y-auto">
            {(drilldown?.rows ?? []).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  setDrilldown(null);
                  onOpenRow?.(r.id);
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-border/60 bg-surface/40 px-3 py-2 text-left text-xs hover:border-brand-purple/40 hover:text-brand-purple"
              >
                <span>{r.icon || "📄"}</span>
                <span className="truncate font-medium">{r.title || "Untitled"}</span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
