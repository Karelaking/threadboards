"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { InformationCircleIcon } from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/** Quick keyboard-shortcut and editor help popover in the sidebar footer. */
export const SidebarHelpPopover = React.memo(function SidebarHelpPopover() {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Help and keyboard shortcuts"
            title="Help and keyboard shortcuts"
            className="size-7 text-muted-foreground hover:text-foreground pointer-coarse:size-10"
          />
        }
      >
        <PikaIcon
          data-icon="inline-start"
          icon={InformationCircleIcon}
          className="size-4"
          aria-hidden="true"
        />
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="end"
        sideOffset={8}
        className="w-[min(20rem,calc(100vw-2rem))] gap-3 p-4"
      >
        <div className="space-y-1">
          <h2 className="font-heading text-sm font-semibold text-foreground">Workspace help</h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Quick ways to search, link, and edit your local notes.
          </p>
        </div>
        <div className="space-y-3 text-xs">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-medium text-foreground">Search pages</p>
              <p className="mt-0.5 text-muted-foreground">
                Find notes and canvases across this vault.
              </p>
            </div>
            <kbd className="shrink-0 rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
              Ctrl / ⌘ K
            </kbd>
          </div>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-medium text-foreground">Toggle the sidebar</p>
              <p className="mt-0.5 text-muted-foreground">Collapse it for more writing space.</p>
            </div>
            <kbd className="shrink-0 rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
              Ctrl / ⌘ B
            </kbd>
          </div>
          <div>
            <p className="font-medium text-foreground">Link related notes</p>
            <p className="mt-0.5 text-muted-foreground">
              Type <code className="rounded bg-surface px-1 font-mono">[[</code> in an editor to
              find another vault note.
            </p>
          </div>
          <div>
            <p className="font-medium text-foreground">Reorder blocks</p>
            <p className="mt-0.5 text-muted-foreground">
              Use the block handle to drag, or press Alt + ↑ / ↓ to move a block.
            </p>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
});
