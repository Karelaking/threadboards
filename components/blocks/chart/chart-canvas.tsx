"use client";

import * as React from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Label,
  LabelList,
  Line,
  LineChart,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  XAxis,
  YAxis,
} from "recharts";

import { PikaIcon } from "@pikaicons/react";
import { GraphBarLineIcon } from "@pikaicons/core-free";

import {
  type ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import {
  CHART_HEIGHT_CLASS,
  isPieLikeChart,
  MODUS_CHART_PALETTES,
  MODUS_CHART_TYPE_OPTIONS,
  type ModusChartDoc,
  type ModusChartType,
} from "@/lib/modus-chart";
import { cn } from "@/lib/utils";

export function getTypeLabel(type: ModusChartType): string {
  return MODUS_CHART_TYPE_OPTIONS.find((opt) => opt.value === type)?.label ?? "Chart";
}

export const ChartCanvas = React.memo(function ChartCanvas({ doc }: { doc: ModusChartDoc }) {
  const gradPrefix = React.useId().replace(/:/g, "");
  const paletteColors = MODUS_CHART_PALETTES[doc.palette];
  const heightClass = CHART_HEIGHT_CLASS[doc.height];
  const primarySeries = doc.series[0] ?? { key: "value", label: "Value" };

  const seriesConfig = React.useMemo<ChartConfig>(() => {
    const cfg: ChartConfig = {};
    doc.series.forEach((s, idx) => {
      cfg[s.key] = {
        label: s.label,
        color: paletteColors[idx % paletteColors.length],
      };
    });
    return cfg;
  }, [doc.series, paletteColors]);

  const { pieData, pieConfig, pieTotal } = React.useMemo(() => {
    const cfg: ChartConfig = {
      [primarySeries.key]: { label: primarySeries.label },
    };
    let total = 0;
    const rows = doc.data.map((row, idx) => {
      const sliceKey = `slice_${idx}`;
      const rawVal = Number(row[primarySeries.key] ?? 0);
      const val = Number.isFinite(rawVal) ? Math.max(0, rawVal) : 0;
      total += val;
      cfg[sliceKey] = {
        label: row.label,
        color: paletteColors[idx % paletteColors.length],
      };
      return {
        sliceKey,
        label: row.label,
        value: val,
        fill: `var(--color-${sliceKey})`,
      };
    });
    return { pieData: rows, pieConfig: cfg, pieTotal: total };
  }, [doc.data, paletteColors, primarySeries.key, primarySeries.label]);

  if (doc.data.length === 0) {
    return (
      <div
        className={cn(
          heightClass,
          "flex w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border/80 bg-muted/20 px-4 text-center",
        )}
      >
        <PikaIcon icon={GraphBarLineIcon} className="size-5 text-muted-foreground/70" />
        <p className="text-xs font-medium text-foreground">No data points yet</p>
        <p className="text-[11px] text-muted-foreground">
          Open Edit to add rows or paste JSON data.
        </p>
      </div>
    );
  }

  if (isPieLikeChart(doc.type)) {
    const isDonut = doc.type === "donut";
    return (
      <ChartContainer config={pieConfig} className={cn(heightClass, "aspect-auto w-full min-w-0")}>
        <PieChart>
          <ChartTooltip content={<ChartTooltipContent nameKey="sliceKey" hideLabel />} />
          {doc.showLegend && (
            <ChartLegend
              content={<ChartLegendContent nameKey="sliceKey" />}
              className="flex-wrap gap-x-4 gap-y-1.5 text-[11px]"
            />
          )}
          <Pie
            isAnimationActive={false}
            data={pieData}
            dataKey="value"
            nameKey="sliceKey"
            innerRadius={isDonut ? "56%" : 0}
            outerRadius="82%"
            strokeWidth={2}
            stroke="var(--card)"
            paddingAngle={isDonut ? 2 : 0}
          >
            {doc.showLabels && (
              <LabelList
                dataKey="label"
                className="fill-foreground text-[11px]"
                stroke="none"
                fontSize={11}
              />
            )}
            {isDonut && (
              <Label
                content={({ viewBox }) => {
                  if (viewBox && "cx" in viewBox && "cy" in viewBox) {
                    return (
                      <text
                        x={viewBox.cx}
                        y={viewBox.cy}
                        textAnchor="middle"
                        dominantBaseline="middle"
                      >
                        <tspan
                          x={viewBox.cx}
                          y={viewBox.cy}
                          className="fill-foreground text-xl font-semibold tabular-nums"
                        >
                          {pieTotal.toLocaleString()}
                        </tspan>
                        <tspan
                          x={viewBox.cx}
                          y={(viewBox.cy ?? 0) + 19}
                          className="fill-muted-foreground text-[11px]"
                        >
                          {primarySeries.label}
                        </tspan>
                      </text>
                    );
                  }
                  return null;
                }}
              />
            )}
          </Pie>
        </PieChart>
      </ChartContainer>
    );
  }

  if (doc.type === "radar") {
    return (
      <ChartContainer
        config={seriesConfig}
        className={cn(heightClass, "aspect-auto w-full min-w-0")}
      >
        <RadarChart data={doc.data} outerRadius="72%">
          <ChartTooltip content={<ChartTooltipContent />} />
          {doc.showGrid && <PolarGrid />}
          <PolarAngleAxis dataKey="label" tick={{ fontSize: 11 }} />
          <PolarRadiusAxis tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
          {doc.showLegend && (
            <ChartLegend content={<ChartLegendContent />} className="flex-wrap text-[11px]" />
          )}
          {doc.series.map((s) => (
            <Radar
              isAnimationActive={false}
              key={s.key}
              dataKey={s.key}
              name={s.key}
              stroke={`var(--color-${s.key})`}
              fill={`var(--color-${s.key})`}
              fillOpacity={0.22}
              strokeWidth={2}
            />
          ))}
        </RadarChart>
      </ChartContainer>
    );
  }

  if (doc.type === "horizontalBar") {
    return (
      <ChartContainer
        config={seriesConfig}
        className={cn(heightClass, "aspect-auto w-full min-w-0")}
      >
        <BarChart
          accessibilityLayer
          data={doc.data}
          layout="vertical"
          margin={{ top: 8, right: doc.showLabels ? 36 : 14, left: 8, bottom: 4 }}
        >
          {doc.showGrid && <CartesianGrid horizontal={false} />}
          <XAxis type="number" tickLine={false} axisLine={false} fontSize={11} />
          <YAxis
            dataKey="label"
            type="category"
            tickLine={false}
            axisLine={false}
            fontSize={11}
            width={88}
          />
          <ChartTooltip content={<ChartTooltipContent indicator="dot" />} />
          {doc.showLegend && doc.series.length > 1 && (
            <ChartLegend content={<ChartLegendContent />} className="flex-wrap text-[11px]" />
          )}
          {doc.series.map((s, idx) => {
            const isLast = idx === doc.series.length - 1;
            const radius: [number, number, number, number] = doc.stacked
              ? isLast
                ? [0, 5, 5, 0]
                : [0, 0, 0, 0]
              : [0, 5, 5, 0];
            return (
              <Bar
                isAnimationActive={false}
                key={s.key}
                dataKey={s.key}
                name={s.key}
                stackId={doc.stacked ? "stack" : undefined}
                fill={`var(--color-${s.key})`}
                radius={radius}
              >
                {doc.showLabels && (!doc.stacked || isLast) && (
                  <LabelList
                    dataKey={s.key}
                    position="right"
                    className="fill-foreground text-[10px]"
                    offset={6}
                  />
                )}
              </Bar>
            );
          })}
        </BarChart>
      </ChartContainer>
    );
  }

  if (doc.type === "line") {
    return (
      <ChartContainer
        config={seriesConfig}
        className={cn(heightClass, "aspect-auto w-full min-w-0")}
      >
        <LineChart
          accessibilityLayer
          data={doc.data}
          margin={{ top: doc.showLabels ? 20 : 10, right: 14, left: 2, bottom: 4 }}
        >
          {doc.showGrid && <CartesianGrid vertical={false} />}
          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} fontSize={11} />
          <YAxis tickLine={false} axisLine={false} tickMargin={6} fontSize={11} width={38} />
          <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
          {doc.showLegend && doc.series.length > 1 && (
            <ChartLegend content={<ChartLegendContent />} className="flex-wrap text-[11px]" />
          )}
          {doc.series.map((s) => (
            <Line
              isAnimationActive={false}
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.key}
              stroke={`var(--color-${s.key})`}
              strokeWidth={2}
              dot={{ r: 3, fill: `var(--color-${s.key})`, strokeWidth: 0 }}
              activeDot={{ r: 5 }}
            >
              {doc.showLabels && (
                <LabelList
                  dataKey={s.key}
                  position="top"
                  className="fill-foreground text-[10px]"
                  offset={8}
                />
              )}
            </Line>
          ))}
        </LineChart>
      </ChartContainer>
    );
  }

  if (doc.type === "area") {
    return (
      <ChartContainer
        config={seriesConfig}
        className={cn(heightClass, "aspect-auto w-full min-w-0")}
      >
        <AreaChart
          accessibilityLayer
          data={doc.data}
          margin={{ top: doc.showLabels ? 20 : 10, right: 14, left: 2, bottom: 4 }}
        >
          <defs>
            {doc.series.map((s) => (
              <linearGradient key={s.key} id={`${gradPrefix}-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={`var(--color-${s.key})`} stopOpacity={0.36} />
                <stop offset="95%" stopColor={`var(--color-${s.key})`} stopOpacity={0.03} />
              </linearGradient>
            ))}
          </defs>
          {doc.showGrid && <CartesianGrid vertical={false} />}
          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} fontSize={11} />
          <YAxis tickLine={false} axisLine={false} tickMargin={6} fontSize={11} width={38} />
          <ChartTooltip content={<ChartTooltipContent indicator="dot" />} />
          {doc.showLegend && doc.series.length > 1 && (
            <ChartLegend content={<ChartLegendContent />} className="flex-wrap text-[11px]" />
          )}
          {doc.series.map((s) => (
            <Area
              isAnimationActive={false}
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.key}
              stackId={doc.stacked ? "stack" : undefined}
              stroke={`var(--color-${s.key})`}
              strokeWidth={2}
              fill={`url(#${gradPrefix}-${s.key})`}
            >
              {doc.showLabels && (
                <LabelList
                  dataKey={s.key}
                  position="top"
                  className="fill-foreground text-[10px]"
                  offset={8}
                />
              )}
            </Area>
          ))}
        </AreaChart>
      </ChartContainer>
    );
  }

  // Default: vertical bar chart
  return (
    <ChartContainer config={seriesConfig} className={cn(heightClass, "aspect-auto w-full min-w-0")}>
      <BarChart
        accessibilityLayer
        data={doc.data}
        margin={{ top: doc.showLabels ? 20 : 10, right: 12, left: 2, bottom: 4 }}
      >
        {doc.showGrid && <CartesianGrid vertical={false} />}
        <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} fontSize={11} />
        <YAxis tickLine={false} axisLine={false} tickMargin={6} fontSize={11} width={38} />
        <ChartTooltip content={<ChartTooltipContent indicator="dashed" />} />
        {doc.showLegend && doc.series.length > 1 && (
          <ChartLegend content={<ChartLegendContent />} className="flex-wrap text-[11px]" />
        )}
        {doc.series.map((s, idx) => {
          const isLast = idx === doc.series.length - 1;
          const radius: [number, number, number, number] = doc.stacked
            ? isLast
              ? [5, 5, 0, 0]
              : [0, 0, 0, 0]
            : [5, 5, 0, 0];
          return (
            <Bar
              isAnimationActive={false}
              key={s.key}
              dataKey={s.key}
              name={s.key}
              stackId={doc.stacked ? "stack" : undefined}
              fill={`var(--color-${s.key})`}
              radius={radius}
            >
              {doc.showLabels && (!doc.stacked || isLast) && (
                <LabelList
                  dataKey={s.key}
                  position="top"
                  className="fill-foreground text-[10px]"
                  offset={6}
                />
              )}
            </Bar>
          );
        })}
      </BarChart>
    </ChartContainer>
  );
});
