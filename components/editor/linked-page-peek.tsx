"use client";

import * as React from "react";
import { formatDistanceToNowStrict, isValid, parseISO } from "date-fns";
import { PikaIcon } from "@pikaicons/react";
import {
  ArrowRightIcon,
  DatabaseIcon,
  File02Icon,
  FolderIcon,
  LayerThreeIcon,
  PlusIcon,
} from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageIconView } from "@/components/editor/customization/vault-page-glyph";
import { isCanvasFilePath } from "@/lib/modus-canvas";
import { isDatabaseFilePath } from "@/lib/modus-db";
import { resolveBannerAssetUrl } from "@/lib/local-asset-url";
import { getCoverDisplay, parsePageStyle, splitMarkdownFrontmatter } from "@/lib/modus-page-style";
import { getVisiblePageTitle } from "@/lib/modus-routes";
import type { VaultFileRecord } from "@/lib/modus-vault";
import { cn } from "cn";

interface LinkedPagePeekContentProps {
  file?: VaultFileRecord | null;
  missingTarget?: string;
  connectionCount?: number;
  onOpen?: () => void;
  onCreate?: () => void;
  className?: string;
}

type MiniBlock =
  | { kind: "heading"; text: string }
  | { kind: "task"; done: boolean; text: string }
  | { kind: "bullet"; text: string }
  | { kind: "paragraph"; text: string };

function stripInlineSyntax(raw: string): string {
  return raw
    .replace(
      /\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]/g,
      (_, target: string, alias?: string) => (alias ?? target).trim(),
    )
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/(\*\*|__|~~|`|\*)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractMiniBlocks(markdown: string, maxItems = 4): MiniBlock[] {
  if (!markdown) return [];
  const { body } = splitMarkdownFrontmatter(markdown);
  const blocks: MiniBlock[] = [];
  let inFence = false;
  let skippedTitleHeading = false;

  for (const rawLine of body.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
      inFence = !inFence;
      continue;
    }
    if (inFence || !trimmed || /^(---|\*\*\*|___)\s*$/.test(trimmed)) continue;

    const hMatch = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (hMatch) {
      if (!skippedTitleHeading && hMatch[1].length === 1) {
        skippedTitleHeading = true;
        continue;
      }
      const text = stripInlineSyntax(hMatch[2]);
      if (text) blocks.push({ kind: "heading", text });
    } else if (/^[-*+]\s+\[[ xX]\]\s+/.test(trimmed)) {
      const m = trimmed.match(/^[-*+]\s+\[([ xX])\]\s+(.*)$/);
      if (m) {
        const text = stripInlineSyntax(m[2]);
        if (text) blocks.push({ kind: "task", done: m[1].toLowerCase() === "x", text });
      }
    } else if (/^[-*+]\s+/.test(trimmed)) {
      const text = stripInlineSyntax(trimmed.replace(/^[-*+]\s+/, ""));
      if (text) blocks.push({ kind: "bullet", text });
    } else if (/^>\s*/.test(trimmed)) {
      const text = stripInlineSyntax(trimmed.replace(/^>\s*(\[![A-Z]+\]\s*)?/i, ""));
      if (text) blocks.push({ kind: "paragraph", text });
    } else {
      const text = stripInlineSyntax(trimmed);
      if (text) blocks.push({ kind: "paragraph", text });
    }

    if (blocks.length >= maxItems) break;
  }

  return blocks;
}

function extractCanvasPreviewStats(markdown: string): number {
  const match = markdown.match(/```(?:json|excalidraw-json|excalidraw)\s*([\s\S]*?)```/i);
  if (!match) return 0;
  try {
    const parsed = JSON.parse(match[1]) as { elements?: Array<{ isDeleted?: boolean }> };
    if (!Array.isArray(parsed.elements)) return 0;
    return parsed.elements.filter((el) => el && !el.isDeleted).length;
  } catch {
    return 0;
  }
}

function formatEditedLabel(iso: string | undefined): string | null {
  if (!iso) return null;
  const date = parseISO(iso);
  if (!isValid(date)) return null;
  try {
    return formatDistanceToNowStrict(date, { addSuffix: true });
  } catch {
    return null;
  }
}

function isDirectRenderableImageUrl(src: string): boolean {
  return /^(https?:\/\/|data:image\/)/i.test(src);
}

/**
 * Editorial, calm-matte preview card for linked pages, canvases, and databases.
 * Reused inside inline `[[page]]` hover chips, linked-page lists, and mobile peek dialogs.
 */
export function LinkedPagePeekContent({
  file,
  missingTarget,
  connectionCount,
  onOpen,
  onCreate,
  className,
}: LinkedPagePeekContentProps) {
  const isCanvas = file ? isCanvasFilePath(file.path) : false;
  const isDb = file ? isDatabaseFilePath(file.path) : false;
  const title = file ? getVisiblePageTitle(file.title) || "Untitled" : missingTarget || "Untitled";

  const coverDisplay = React.useMemo(() => {
    if (!file || isCanvas || isDb) return null;
    const { frontmatter } = splitMarkdownFrontmatter(file.content);
    const style = parsePageStyle(frontmatter);
    return getCoverDisplay(style.cover);
  }, [file, isCanvas, isDb]);

  const hasCoverBanner = Boolean(
    coverDisplay &&
    (coverDisplay.kind === "image" ? isDirectRenderableImageUrl(coverDisplay.source) : true),
  );

  const miniBlocks = React.useMemo(
    () => (file && !isCanvas && !isDb ? extractMiniBlocks(file.content, 4) : []),
    [file, isCanvas, isDb],
  );
  const canvasItemCount = React.useMemo(
    () => (file && isCanvas ? extractCanvasPreviewStats(file.content) : 0),
    [file, isCanvas],
  );
  const editedLabel = React.useMemo(() => formatEditedLabel(file?.updatedAt), [file?.updatedAt]);

  const kindLabel = !file ? "New page" : isCanvas ? "Canvas" : isDb ? "Database" : "Note";
  const folderLabel = file?.folder ? file.folder.split("/").pop() || file.folder : "Vault root";

  const metaParts: string[] = [];
  if (file) {
    if (!isCanvas && !isDb && file.wordCount > 0) {
      metaParts.push(`${file.wordCount} ${file.wordCount === 1 ? "word" : "words"}`);
    }
    if (isCanvas && canvasItemCount > 0) {
      metaParts.push(`${canvasItemCount} ${canvasItemCount === 1 ? "item" : "items"}`);
    }
    if (connectionCount && connectionCount > 0) {
      metaParts.push(`${connectionCount} ${connectionCount === 1 ? "link" : "links"}`);
    }
    if (editedLabel) metaParts.push(`Edited ${editedLabel}`);
  }

  return (
    <div className={cn("flex w-full flex-col overflow-hidden", className)}>
      {/* Optional edge-to-edge cover strip for styled notes, subtle dot-grid for canvases */}
      {hasCoverBanner && coverDisplay ? (
        <div
          className="relative h-14 w-full overflow-hidden border-b border-border/60"
          style={
            coverDisplay.kind === "gradient" || coverDisplay.kind === "solid"
              ? { background: coverDisplay.css }
              : undefined
          }
        >
          {coverDisplay.kind === "image" && (
            <img
              src={resolveBannerAssetUrl(coverDisplay.source, true)}
              alt=""
              className="h-full w-full object-cover"
              loading="lazy"
            />
          )}
          <div className="absolute inset-0 bg-linear-to-t from-black/15 to-transparent" />
        </div>
      ) : isCanvas ? (
        <div
          className="flex h-12 w-full items-center justify-end border-b border-border/60 bg-brand-purple-soft/35 px-3"
          style={{
            backgroundImage:
              "radial-gradient(color-mix(in oklab, var(--brand-purple) 26%, transparent) 1px, transparent 1px)",
            backgroundSize: "12px 12px",
          }}
        >
          <span className="rounded-md border border-brand-purple/25 bg-popover/90 px-1.5 py-0.5 text-[11px] font-medium text-brand-purple backdrop-blur-xs">
            Canvas
          </span>
        </div>
      ) : null}

      <div className="flex flex-col gap-3 p-3.5">
        {/* Header with overlapping icon tile when cover is shown */}
        <div className={cn("flex items-start gap-2.5", hasCoverBanner && "-mt-7 relative z-10")}>
          <span
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-xl border shadow-xs",
              hasCoverBanner
                ? "border-border bg-popover text-foreground"
                : !file
                  ? "border-dashed border-border/90 bg-surface/50 text-muted-foreground"
                  : isCanvas
                    ? "border-brand-purple/25 bg-brand-purple-soft/75 text-brand-purple"
                    : "border-border/80 bg-surface text-foreground/80",
            )}
          >
            {file?.icon ? (
              <PageIconView
                icon={file.icon}
                className="text-[17px] leading-none"
                imageClassName="size-5 rounded-md object-cover"
              />
            ) : (
              <PikaIcon
                icon={isCanvas ? LayerThreeIcon : isDb ? DatabaseIcon : File02Icon}
                className="size-4"
                aria-hidden="true"
              />
            )}
          </span>

          <div className={cn("min-w-0 flex-1", hasCoverBanner && "pt-4")}>
            <div className="flex items-start justify-between gap-2">
              <p
                className="line-clamp-1 text-[13.5px] leading-snug font-semibold tracking-[-0.01em] text-foreground"
                title={file?.path ?? title}
              >
                {title}
              </p>
              {!isCanvas && (
                <span className="mt-0.5 shrink-0 rounded-md bg-surface px-1.5 py-0.5 text-[11px] leading-none font-medium text-muted-foreground">
                  {kindLabel}
                </span>
              )}
            </div>
            {metaParts.length > 0 && (
              <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                {metaParts.join(" · ")}
              </p>
            )}
          </div>
        </div>

        {/* Rich mini-preview body */}
        {file ? (
          isDb ? (
            <div className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-surface/45 p-2.5">
              <div className="grid grid-cols-3 gap-1.5">
                <div className="h-2 rounded-sm bg-muted-foreground/25" />
                <div className="h-2 rounded-sm bg-muted-foreground/15" />
                <div className="h-2 rounded-sm bg-muted-foreground/15" />
              </div>
              <div className="h-px bg-border/60" />
              <div className="grid grid-cols-3 gap-1.5">
                <div className="h-2 w-4/5 rounded-sm bg-muted-foreground/15" />
                <div className="h-2 w-3/5 rounded-sm bg-brand-purple/25" />
                <div className="h-2 w-2/3 rounded-sm bg-muted-foreground/10" />
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <div className="h-2 w-3/4 rounded-sm bg-muted-foreground/15" />
                <div className="h-2 w-1/2 rounded-sm bg-muted-foreground/15" />
                <div className="h-2 w-3/5 rounded-sm bg-muted-foreground/10" />
              </div>
            </div>
          ) : isCanvas ? (
            <p className="text-xs leading-relaxed text-muted-foreground">
              {canvasItemCount > 0
                ? `Infinite canvas containing ${canvasItemCount} ${canvasItemCount === 1 ? "element" : "elements"}.`
                : "Empty infinite canvas ready for sketches and diagrams."}
            </p>
          ) : miniBlocks.length > 0 ? (
            <div className="flex flex-col gap-1.5 rounded-lg border border-border/60 bg-surface/35 px-3 py-2.5">
              {miniBlocks.map((block, idx) => {
                if (block.kind === "heading") {
                  return (
                    <p
                      key={idx}
                      className="line-clamp-1 text-xs font-semibold tracking-[-0.005em] text-foreground"
                    >
                      {block.text}
                    </p>
                  );
                }
                if (block.kind === "task") {
                  return (
                    <div key={idx} className="flex items-start gap-2 text-xs leading-snug">
                      <span
                        className={cn(
                          "mt-0.75 flex size-3 shrink-0 items-center justify-center rounded-[3px] border",
                          block.done
                            ? "border-brand-purple bg-brand-purple"
                            : "border-muted-foreground/45 bg-background",
                        )}
                        aria-hidden="true"
                      />
                      <span
                        className={cn(
                          "line-clamp-1 min-w-0 flex-1",
                          block.done
                            ? "text-muted-foreground/75 line-through"
                            : "text-muted-foreground",
                        )}
                      >
                        {block.text}
                      </span>
                    </div>
                  );
                }
                if (block.kind === "bullet") {
                  return (
                    <div
                      key={idx}
                      className="flex items-start gap-2 text-xs leading-snug text-muted-foreground"
                    >
                      <span
                        className="mt-1.5 size-1 shrink-0 rounded-full bg-muted-foreground/55"
                        aria-hidden="true"
                      />
                      <span className="line-clamp-1 min-w-0 flex-1">{block.text}</span>
                    </div>
                  );
                }
                return (
                  <p
                    key={idx}
                    className="line-clamp-2 text-xs leading-relaxed text-muted-foreground text-pretty"
                  >
                    {block.text}
                  </p>
                );
              })}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-border/70 bg-surface/25 px-3 py-2 text-xs text-muted-foreground/80">
              Empty note — open to start writing.
            </p>
          )
        ) : (
          <p className="rounded-lg border border-dashed border-border/75 bg-surface/30 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
            This page doesn&apos;t exist in your vault yet. Create it to start writing.
          </p>
        )}

        {/* Footer action bar */}
        {(onOpen || onCreate) && (
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
              <PikaIcon
                icon={FolderIcon}
                className="size-3 shrink-0 opacity-75"
                aria-hidden="true"
              />
              <span className="truncate">{file ? folderLabel : "Will create page"}</span>
            </span>

            {file && onOpen && (
              <Button
                type="button"
                size="xs"
                variant="secondary"
                onClick={onOpen}
                className="h-6.5 shrink-0 gap-1 rounded-md border border-border/80 bg-surface px-2.5 text-[11px] font-medium text-foreground hover:border-brand-purple/45 hover:bg-brand-purple-soft/50 hover:text-brand-purple"
              >
                <span>Open</span>
                <PikaIcon icon={ArrowRightIcon} className="size-3" aria-hidden="true" />
              </Button>
            )}
            {!file && missingTarget && onCreate && (
              <Button
                type="button"
                size="xs"
                onClick={onCreate}
                className="h-6.5 shrink-0 gap-1 rounded-md bg-brand-purple px-2.5 text-[11px] font-medium text-brand-purple-foreground hover:bg-brand-purple/90"
              >
                <PikaIcon icon={PlusIcon} className="size-3" aria-hidden="true" />
                <span>Create</span>
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

interface LinkedPagePeekDialogProps extends LinkedPagePeekContentProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function LinkedPagePeekDialog({
  open,
  onOpenChange,
  onOpen,
  onCreate,
  ...contentProps
}: LinkedPagePeekDialogProps) {
  const title = contentProps.file
    ? getVisiblePageTitle(contentProps.file.title) || "Untitled"
    : contentProps.missingTarget || "Linked page";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md overflow-hidden p-0">
        <DialogHeader className="sr-only">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Linked page preview</DialogDescription>
        </DialogHeader>
        <LinkedPagePeekContent
          {...contentProps}
          className="w-full"
          onOpen={
            onOpen
              ? () => {
                  onOpenChange(false);
                  onOpen();
                }
              : undefined
          }
          onCreate={
            onCreate
              ? () => {
                  onOpenChange(false);
                  onCreate();
                }
              : undefined
          }
        />
      </DialogContent>
    </Dialog>
  );
}
