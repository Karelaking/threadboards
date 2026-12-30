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
  if (file?.folder) metaParts.push(file.folder);
  if (isCanvas) metaParts.push("Canvas");
  else if (isDb) metaParts.push("Database");
  else if (file && file.wordCount > 0) {
    metaParts.push(`${file.wordCount} ${file.wordCount === 1 ? "word" : "words"}`);
  }
  if (connectionCount && connectionCount > 0) {
    metaParts.push(`${connectionCount} ${connectionCount === 1 ? "link" : "links"}`);
  }

  return (
    <div className={cn("flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2.5", className)}>
      <div className="flex items-start gap-2.5">
        <span
          className={cn(
            "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border",
            isCanvas
              ? "border-brand-purple/25 bg-brand-purple-soft text-brand-purple"
              : "border-border/80 bg-surface/70 text-brand-purple",
          )}
        >
          {file?.icon ? (
            <PageIconView
              icon={file.icon}
              className="text-[16px] leading-none"
              imageClassName="size-5 rounded-sm object-cover"
            />
          ) : (
            <PikaIcon
              icon={isCanvas ? LayerThreeIcon : isDb ? DatabaseIcon : File02Icon}
              className="size-4.5"
              aria-hidden="true"
            />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground" title={file?.path ?? title}>
            {title}
          </p>
          {metaParts.length > 0 && (
            <p className="truncate font-mono text-[10.5px] text-muted-foreground">
              {metaParts.join(" · ")}
            </p>
          )}
        </div>
      </div>

      {file ? (
        previewLines.length > 0 ? (
          <div className="flex flex-col gap-1 border-l-2 border-brand-purple/30 pl-2.5 text-xs leading-relaxed text-muted-foreground">
            {previewLines.map((line, idx) => (
              <p key={idx} className="line-clamp-2 text-pretty">
                {line}
              </p>
            ))}
          </div>
        ) : (
          <p className="text-xs italic text-muted-foreground/70">
            {isCanvas ? "Interactive canvas" : isDb ? "Database view" : "Empty page"}
          </p>
        )
      ) : (
        <p className="text-xs leading-relaxed text-muted-foreground">
          This page does not exist yet. Create it to start writing.
        </p>
      )}

      {(onOpen || onCreate) && (
        <div className="flex items-center justify-end gap-1.5 border-t border-border/70 pt-2">
          {file && onOpen && (
            <Button type="button" size="xs" variant="ghost" onClick={onOpen} className="gap-1">
              <span>Open page</span>
              <PikaIcon icon={ArrowRightIcon} className="size-3.5" aria-hidden="true" />
            </Button>
          )}
          {!file && missingTarget && onCreate && (
            <Button type="button" size="xs" onClick={onCreate} className="gap-1">
              <PikaIcon icon={PlusIcon} className="size-3.5" aria-hidden="true" />
              <span>Create page</span>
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
