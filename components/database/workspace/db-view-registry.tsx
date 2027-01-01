"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import {
  CalendarIcon,
  ClipboardCheckIcon,
  ClockIcon,
  DatabaseIcon,
  File02Icon,
  GraphBarLineIcon,
  GridDashboard02Icon,
  LayoutGridStackLeftIcon,
} from "@pikaicons/core-free";

import {
  type DbFilterNode,
  type DbViewType,
  isFilterGroupNode,
  type ModusDatabaseDoc,
} from "@/lib/modus-db";

const viewLoadingFallback = () => (
  <div className="flex min-h-56 w-full items-center justify-center rounded-xl border border-border/60 bg-surface/35 text-xs text-muted-foreground">
    Loading view…
  </div>
);

export const DbChartView = dynamic(
  () => import("@/components/database/chart/db-chart-view").then((mod) => mod.DbChartView),
  { ssr: false, loading: viewLoadingFallback },
);
export const DbFeedView = dynamic(
  () => import("@/components/database/feed/db-feed-view").then((mod) => mod.DbFeedView),
  { ssr: false, loading: viewLoadingFallback },
);
export const DbFormView = dynamic(
  () => import("@/components/database/db-form-view").then((mod) => mod.DbFormView),
  { ssr: false, loading: viewLoadingFallback },
);
export const DbTimelineView = dynamic(
  () => import("@/components/database/timeline/db-timeline-view").then((mod) => mod.DbTimelineView),
  { ssr: false, loading: viewLoadingFallback },
);
export const DbBoardView = dynamic(
  () => import("@/components/database/db-board-view").then((mod) => mod.DbBoardView),
  { ssr: false, loading: viewLoadingFallback },
);
export const DbCalendarView = dynamic(
  () => import("@/components/database/calendar/db-calendar-view").then((mod) => mod.DbCalendarView),
  { ssr: false, loading: viewLoadingFallback },
);
export const DbGalleryView = dynamic(
  () => import("@/components/database/gallery/db-gallery-view").then((mod) => mod.DbGalleryView),
  { ssr: false, loading: viewLoadingFallback },
);
export const DbListView = dynamic(
  () => import("@/components/database/list/db-list-view").then((mod) => mod.DbListView),
  { ssr: false, loading: viewLoadingFallback },
);
export const DbAutomationsDialog = dynamic(
  () =>
    import("@/components/database/panels/db-automations-dialog").then(
      (mod) => mod.DbAutomationsDialog,
    ),
  { ssr: false },
);
export const DbCsvMergeDialog = dynamic(
  () =>
    import("@/components/database/panels/db-csv-merge-dialog").then((mod) => mod.DbCsvMergeDialog),
  { ssr: false },
);

export function getDbViewIcon(type: DbViewType) {
  switch (type) {
    case "board":
      return GridDashboard02Icon;
    case "timeline":
      return ClockIcon;
    case "chart":
      return GraphBarLineIcon;
    case "calendar":
      return CalendarIcon;
    case "gallery":
      return LayoutGridStackLeftIcon;
    case "form":
      return ClipboardCheckIcon;
    case "feed":
    case "list":
      return File02Icon;
    default:
      return DatabaseIcon;
  }
}

export function summarizeFilterNode(doc: ModusDatabaseDoc, node: DbFilterNode): string {
  if (isFilterGroupNode(node)) {
    const inner = node.items.map((n) => summarizeFilterNode(doc, n)).filter(Boolean);
    return inner.length ? `(${inner.join(` ${node.group.toUpperCase()} `)})` : "";
  }
  const p = doc.props.find((x) => x.id === node.prop);
  if (!p) return "";
  return `${p.name} ${node.op}${node.value ? ` ${node.value}` : ""}`;
}
