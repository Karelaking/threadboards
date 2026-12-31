"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  ArrowRightIcon,
  DatabaseIcon,
  File02Icon,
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
import { PageIconView } from "@/components/editor/page-customization";
import { isCanvasFilePath } from "@/lib/modus-canvas";
import { isDatabaseFilePath } from "@/lib/modus-db";
import { getNotePreviewLines } from "@/lib/modus-page-excerpt";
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
  const previewLines = React.useMemo(
    () => (file && !isCanvas && !isDb ? getNotePreviewLines(file.content, 3, 240) : []),
    [file, isCanvas, isDb],
  );
  const metaParts: string[] = [];
  metaParts.push(file?.folder || (file ? "Vault root" : "Not created yet"));
  if (file && !isCanvas && !isDb && file.wordCount > 0) {
    metaParts.push(`${file.wordCount} ${file.wordCount === 1 ? "word" : "words"}`);
  }
  if (connectionCount && connectionCount > 0) {
    metaParts.push(`${connectionCount} ${connectionCount === 1 ? "link" : "links"}`);
  }
  const kindLabel = !file ? "Missing" : isCanvas ? "Canvas" : isDb ? "Database" : "Note";

  return (
    <div className={cn("flex w-full flex-col gap-2.5", className)}>
      <div className="flex items-start gap-2.5">
        <span
          className={cn(
            "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border",
            !file
              ? "border-dashed border-border/80 bg-surface/40 text-muted-foreground"
              : isCanvas
                ? "border-brand-purple/25 bg-brand-purple-soft/70 text-brand-purple"
                : "border-border/80 bg-surface/80 text-muted-foreground",
          )}
        >
          {file?.icon ? (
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

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p
              className="truncate text-[13px] leading-tight font-semibold text-foreground"
              title={file?.path ?? title}
            >
              {title}
            </p>
            <span
              className={cn(
                "shrink-0 rounded px-1.5 py-0.5 text-[11px] leading-none font-medium",
                isCanvas
                  ? "bg-brand-purple-soft/70 text-brand-purple"
                  : "bg-surface text-muted-foreground",
              )}
            >
              {kindLabel}
            </span>
          </div>
          <p className="mt-1 truncate text-[11px] text-muted-foreground">
            {metaParts.join(" · ")}
          </p>
        </div>
      </div>

      {file ? (
        previewLines.length > 0 ? (
          <div className="flex flex-col gap-1 border-t border-border/60 pt-2 text-xs leading-relaxed text-muted-foreground">
            {previewLines.map((line, idx) => (
              <p key={idx} className="line-clamp-2 text-pretty">
                {line}
              </p>
            ))}
          </div>
        ) : (
          <p className="border-t border-border/60 pt-2 text-xs text-muted-foreground/80">
            {isCanvas ? "Interactive infinite canvas" : isDb ? "Structured database view" : "Empty note"}
          </p>
        )
      ) : (
        <p className="border-t border-border/60 pt-2 text-xs leading-relaxed text-muted-foreground">
          This page doesn&apos;t exist yet. Create it to start writing.
        </p>
      )}

      {(onOpen || onCreate) && (
        <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2">
          <span className="truncate font-mono text-[11px] text-muted-foreground/75">
            {file ? file.name : "New page"}
          </span>
          {file && onOpen && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={onOpen}
              className="h-6 shrink-0 gap-1 px-2 text-[11px] font-medium text-brand-purple hover:bg-brand-purple-soft/50 hover:text-brand-purple"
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
              className="h-6 shrink-0 gap-1 bg-brand-purple px-2.5 text-[11px] font-medium text-brand-purple-foreground hover:bg-brand-purple/90"
            >
              <PikaIcon icon={PlusIcon} className="size-3" aria-hidden="true" />
              <span>Create</span>
            </Button>
          )}
        </div>
      )}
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
      <DialogContent className="max-w-md p-4">
        <DialogHeader className="sr-only">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Linked page preview</DialogDescription>
        </DialogHeader>
        <LinkedPagePeekContent
          {...contentProps}
          className="w-full p-1"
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
