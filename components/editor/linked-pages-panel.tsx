"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  DatabaseIcon,
  File02Icon,
  LayerThreeIcon,
  LinkChainHorizontalIcon,
  PlusIcon,
  SearchIcon,
} from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Input } from "@/components/ui/input";
import { LinkedPagePeekContent } from "@/components/editor/linked-page-peek";
import { PageIconView } from "@/components/editor/customization/vault-page-glyph";
import { isCanvasFilePath } from "@/lib/modus-canvas";
import { isDatabaseFilePath } from "@/lib/modus-db";
import { getBacklinkContext, getNoteExcerpt } from "@/lib/modus-page-excerpt";
import { getVisiblePageTitle } from "@/lib/modus-routes";
import type { VaultFileRecord } from "@/lib/modus-vault";
import { cn } from "cn";

interface LinkedPagesPanelProps {
  outgoingLinks: readonly VaultFileRecord[];
  backlinks: readonly VaultFileRecord[];
  currentTitle?: string;
  currentPath?: string;
  unresolvedTargets?: readonly string[];
  locked?: boolean;
  onOpenPage: (path: string) => void;
  onOpenLinkDialog?: () => void;
}

type LinkedTab = "all" | "out" | "in";

function LinkedPageCard({
  file,
  direction,
  context,
  onOpen,
}: {
  file: VaultFileRecord;
  direction: "out" | "in";
  context: string;
  onOpen: (path: string) => void;
}) {
  const isCanvas = isCanvasFilePath(file.path);
  const isDb = isDatabaseFilePath(file.path);
  const title = getVisiblePageTitle(file.title) || "Untitled";
  const metaParts: string[] = [file.folder || "Vault root"];
  if (isCanvas) {
    metaParts.push("Canvas");
  } else if (isDb) {
    metaParts.push("Database");
  } else if (file.wordCount > 0) {
    metaParts.push(`${file.wordCount} ${file.wordCount === 1 ? "word" : "words"}`);
  }

  const excerpt = React.useMemo(
    () => (!isCanvas && !isDb ? getNoteExcerpt(file.content) : ""),
    [file.content, isCanvas, isDb],
  );
  const description = context || excerpt;

  return (
    <li>
      <HoverCard>
        <HoverCardTrigger delay={120} closeDelay={100} render={<div />}>
          <button
            type="button"
            onClick={() => onOpen(file.path)}
            title={file.path}
            className={cn(
              "group/link flex min-h-14 w-full cursor-pointer items-start justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple focus-visible:outline-offset-2 motion-reduce:transition-none [@media(pointer:coarse)]:min-h-15",
              direction === "out"
                ? "border-border/85 bg-card hover:border-brand-purple/45 hover:bg-surface/60"
                : "border-border/70 bg-surface/35 hover:border-brand-purple/40 hover:bg-card",
            )}
          >
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              <span
                className={cn(
                  "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border",
                  isCanvas
                    ? "border-brand-purple/25 bg-brand-purple-soft text-brand-purple"
                    : direction === "out"
                      ? "border-border/80 bg-surface/70 text-brand-purple"
                      : "border-border/70 bg-card text-muted-foreground",
                )}
              >
                {file.icon ? (
                  <PageIconView
                    icon={file.icon}
                    className="text-[15px] leading-none"
                    imageClassName="size-4.5 rounded-sm object-cover"
                  />
                ) : (
                  <PikaIcon
                    icon={isCanvas ? LayerThreeIcon : isDb ? DatabaseIcon : File02Icon}
                    className="size-4"
                    aria-hidden="true"
                  />
                )}
              </span>

              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-[13px] font-medium text-foreground transition-colors group-hover/link:text-brand-purple motion-reduce:transition-none">
                  {title}
                </span>
                {description && (
                  <span
                    className={cn(
                      "line-clamp-2 text-xs text-muted-foreground text-pretty",
                      context && direction === "in" && "border-l-2 border-brand-purple/30 pl-2",
                    )}
                  >
                    {description}
                  </span>
                )}
                <span className="truncate font-mono text-[11px] text-muted-foreground/80">
                  {metaParts.join(" · ")}
                </span>
              </div>
            </div>

            <PikaIcon
              icon={ArrowRightIcon}
              className="mt-1 size-3.5 shrink-0 text-muted-foreground/55 transition-[translate,color] duration-200 group-hover/link:translate-x-0.5 group-hover/link:text-brand-purple motion-reduce:transition-none"
              aria-hidden="true"
            />
          </button>
        </HoverCardTrigger>
        <HoverCardContent
          side="top"
          align="start"
          sideOffset={8}
          className="z-50 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-border/80 bg-popover p-0 shadow-xl ring-0"
        >
          <LinkedPagePeekContent file={file} onOpen={() => onOpen(file.path)} />
        </HoverCardContent>
      </HoverCard>
    </li>
  );
}

/**
 * Notion-style Linked Pages & Backlinks footer rendered below note blocks.
 * Shows outgoing links, backlinks with context lines, and unresolved links you can create.
 */
export function LinkedPagesPanel({
  outgoingLinks,
  backlinks,
  currentTitle = "",
  currentPath = "",
  unresolvedTargets = [],
  locked = false,
  onOpenPage,
  onOpenLinkDialog,
}: LinkedPagesPanelProps) {
  const [tab, setTab] = React.useState<LinkedTab>("all");
  const [query, setQuery] = React.useState("");

  const totalCount = outgoingLinks.length + backlinks.length + unresolvedTargets.length;
  const summaryParts: string[] = [];
  if (outgoingLinks.length > 0) summaryParts.push(`${outgoingLinks.length} outgoing`);
  if (backlinks.length > 0) {
    summaryParts.push(`${backlinks.length} ${backlinks.length === 1 ? "backlink" : "backlinks"}`);
  }
  if (unresolvedTargets.length > 0) {
    summaryParts.push(`${unresolvedTargets.length} not created`);
  }

  const normalizedQuery = query.trim().toLowerCase();

  const shownOutgoing = React.useMemo(
    () =>
      normalizedQuery
        ? outgoingLinks.filter((f) =>
            `${f.title} ${f.folder} ${f.content}`.toLowerCase().includes(normalizedQuery),
          )
        : outgoingLinks,
    [outgoingLinks, normalizedQuery],
  );
  const shownBacklinks = React.useMemo(
    () =>
      normalizedQuery
        ? backlinks.filter((f) =>
            `${f.title} ${f.folder} ${f.content}`.toLowerCase().includes(normalizedQuery),
          )
        : backlinks,
    [backlinks, normalizedQuery],
  );
  const shownMissing = React.useMemo(
    () =>
      unresolvedTargets.filter(
        (target) => !normalizedQuery || target.toLowerCase().includes(normalizedQuery),
      ),
    [unresolvedTargets, normalizedQuery],
  );

  const showOutgoing = (tab === "all" || tab === "out") && shownOutgoing.length > 0;
  const showBacklinks = (tab === "all" || tab === "in") && shownBacklinks.length > 0;
  const showMissing = (tab === "all" || tab === "out") && shownMissing.length > 0;
  const hasVisible = showOutgoing || showBacklinks || showMissing;

  return (
    <section
      aria-labelledby="linked-pages-heading"
      className="mt-10 border-t border-border/70 px-3 pt-6 pb-10 sm:px-4"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <PikaIcon
            icon={LinkChainHorizontalIcon}
            className="size-3.5 text-brand-purple"
            aria-hidden="true"
          />
          <h2 id="linked-pages-heading" className="text-xs font-semibold text-foreground">
            Linked pages
          </h2>
          {summaryParts.length > 0 && (
            <span className="font-mono text-[11px] text-muted-foreground">
              {summaryParts.join(" · ")}
            </span>
          )}
        </div>

        {!locked && onOpenLinkDialog && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={onOpenLinkDialog}
            className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
          >
            <PikaIcon icon={PlusIcon} className="size-3.5" aria-hidden="true" />
            <span>Link page</span>
          </Button>
        )}
      </div>

      {totalCount === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border/80 bg-surface/30 px-4 py-3 text-xs text-muted-foreground">
          <span className="text-pretty">
            No linked pages yet. Type <code className="font-mono text-foreground">[[</code> inside
            the note or link an existing page.
          </span>
        </div>
      ) : (
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg bg-muted p-[3px] text-[11px] text-muted-foreground">
              {(
                [
                  { id: "all", label: "All", count: totalCount },
                  {
                    id: "out",
                    label: "Links to",
                    count: outgoingLinks.length + unresolvedTargets.length,
                  },
                  { id: "in", label: "Referenced by", count: backlinks.length },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={cn(
                    "min-h-6 cursor-pointer rounded-md px-2 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple",
                    tab === item.id
                      ? "bg-background text-foreground shadow-xs"
                      : "hover:text-foreground",
                  )}
                >
                  {item.label}
                  <span className="ms-1 font-mono text-[11px] opacity-70">{item.count}</span>
                </button>
              ))}
            </div>

            {totalCount > 5 && (
              <div className="relative w-44 max-w-full">
                <PikaIcon
                  icon={SearchIcon}
                  className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter pages"
                  aria-label="Filter linked pages"
                  className="h-7 pl-7 text-xs"
                />
              </div>
            )}
          </div>

          {!hasVisible && (
            <p className="px-1 py-2 text-xs text-muted-foreground">
              No linked pages match “{query}”.
            </p>
          )}

          <div className="flex flex-col gap-5">
            {showOutgoing && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                  <PikaIcon icon={ArrowRightIcon} className="size-3" aria-hidden="true" />
                  <span>Links to</span>
                  <span>({shownOutgoing.length})</span>
                </div>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {shownOutgoing.map((target) => (
                    <LinkedPageCard
                      key={target.path}
                      file={target}
                      direction="out"
                      context=""
                      onOpen={onOpenPage}
                    />
                  ))}
                </ul>
              </div>
            )}

            {showMissing && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                  <PikaIcon icon={PlusIcon} className="size-3" aria-hidden="true" />
                  <span>Not created yet</span>
                  <span>({shownMissing.length})</span>
                </div>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {shownMissing.map((target) => (
                    <li key={target}>
                      <button
                        type="button"
                        onClick={() => onOpenPage(target)}
                        className="flex min-h-12 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-dashed border-border/80 bg-surface/25 px-3.5 py-2 text-left transition-colors hover:border-brand-purple/45 hover:bg-surface/60 focus-visible:outline-2 focus-visible:outline-brand-purple motion-reduce:transition-none"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <PikaIcon
                            icon={File02Icon}
                            className="size-4 shrink-0 text-muted-foreground/70"
                            aria-hidden="true"
                          />
                          <span className="truncate text-[13px] text-muted-foreground">
                            {getVisiblePageTitle(target)}
                          </span>
                        </span>
                        <span className="shrink-0 text-[11px] font-medium text-brand-purple">
                          Create
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {showBacklinks && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                  <PikaIcon icon={ArrowLeftIcon} className="size-3" aria-hidden="true" />
                  <span>Referenced by</span>
                  <span>({shownBacklinks.length})</span>
                </div>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {shownBacklinks.map((source) => (
                    <LinkedPageCard
                      key={source.path}
                      file={source}
                      direction="in"
                      context={getBacklinkContext(source.content, currentTitle, currentPath)}
                      onOpen={onOpenPage}
                    />
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
