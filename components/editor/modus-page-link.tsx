"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { DatabaseIcon, File02Icon, LayerThreeIcon } from "@pikaicons/core-free";

import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { LinkedPagePeekContent } from "@/components/editor/linked-page-peek";
import { PageIconView } from "@/components/editor/customization/vault-page-glyph";
import { isCanvasFilePath } from "@/lib/modus-canvas";
import { isDatabaseFilePath } from "@/lib/modus-db";
import { resolveVaultTarget } from "@/lib/modus-graph";
import { getVisiblePageTitle } from "@/lib/modus-routes";
import type { VaultFileRecord } from "@/lib/modus-vault";
import { cn } from "cn";

interface ModusPageLinkChipProps {
  target: string;
  label?: string;
  vaultFiles: VaultFileRecord[];
  onOpenWikiLink?: (target: string) => void;
}

/**
 * Compact inline chip for `[[Target]]` and `[[Target|Alias]]` vault links,
 * complete with a rich hover preview card (`LinkedPagePeekContent`).
 */
export function ModusPageLinkChip({
  target,
  label,
  vaultFiles,
  onOpenWikiLink,
}: ModusPageLinkChipProps) {
  const resolved = React.useMemo(
    () => (target ? resolveVaultTarget(vaultFiles, target) : null),
    [vaultFiles, target],
  );
  const isCanvas = resolved ? isCanvasFilePath(resolved.path) : false;
  const isDb = resolved ? isDatabaseFilePath(resolved.path) : false;
  const displayLabel =
    label?.trim() ||
    (resolved
      ? getVisiblePageTitle(resolved.title) || target
      : getVisiblePageTitle(target) || target);

  const handleOpen = React.useCallback(
    (e?: React.MouseEvent | React.KeyboardEvent) => {
      e?.preventDefault();
      e?.stopPropagation();
      if (!target) return;
      onOpenWikiLink?.(resolved?.path ?? target);
    },
    [onOpenWikiLink, resolved?.path, target],
  );

  return (
    <span contentEditable={false} className="inline align-baseline select-none">
      <HoverCard>
        <HoverCardTrigger
          delay={120}
          closeDelay={120}
          render={
            <button
              type="button"
              onClick={handleOpen}
              onMouseDown={(e) => {
                // Keep ProseMirror from hijacking focus/selection when clicking a chip.
                e.stopPropagation();
              }}
              title={resolved ? resolved.path : `Create "${displayLabel}"`}
              className={cn(
                "mx-[1px] inline-flex h-[1.45em] max-w-[16rem] cursor-pointer items-center gap-1 rounded-md border px-1.5 align-[-0.22em] text-[0.875em] font-medium leading-none transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple motion-reduce:transition-none",
                resolved
                  ? isCanvas
                    ? "border-brand-purple/25 bg-brand-purple-soft/50 text-brand-purple hover:border-brand-purple/50 hover:bg-brand-purple-soft/80"
                    : "border-border/80 bg-surface/85 text-foreground hover:border-brand-purple/45 hover:bg-brand-purple-soft/40 hover:text-foreground"
                  : "border-dashed border-border/80 bg-surface/35 text-muted-foreground hover:border-brand-purple/45 hover:text-foreground",
              )}
            >
              {resolved?.icon ? (
                <PageIconView
                  icon={resolved.icon}
                  className="shrink-0 text-[0.95em] leading-none"
                  imageClassName="size-3.5 shrink-0 rounded-[3px] object-cover"
                />
              ) : (
                <PikaIcon
                  icon={isCanvas ? LayerThreeIcon : isDb ? DatabaseIcon : File02Icon}
                  className={cn(
                    "size-3 shrink-0",
                    isCanvas
                      ? "text-brand-purple"
                      : resolved
                        ? "text-muted-foreground"
                        : "text-muted-foreground/70",
                  )}
                  aria-hidden="true"
                />
              )}
              <span className="truncate">{displayLabel}</span>
            </button>
          }
        />
        <HoverCardContent
          side="bottom"
          align="start"
          sideOffset={8}
          className="z-50 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-border/80 bg-popover p-0 shadow-xl ring-0"
        >
          <LinkedPagePeekContent
            file={resolved}
            missingTarget={resolved ? undefined : displayLabel}
            onOpen={resolved && onOpenWikiLink ? () => onOpenWikiLink(resolved.path) : undefined}
            onCreate={!resolved && onOpenWikiLink ? () => onOpenWikiLink(target) : undefined}
          />
        </HoverCardContent>
      </HoverCard>
    </span>
  );
}
