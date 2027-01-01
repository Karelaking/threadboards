"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  ArrowLeftIcon,
  CodeIcon,
  DatabaseIcon,
  DownloadBarDownIcon,
  EyeOnIcon,
  File02Icon,
  LayerThreeIcon,
  LinkChainHorizontalIcon,
  PlusIcon,
  ThreeDotsMenuHorizontalIcon,
  UploadBarUpIcon,
} from "@pikaicons/core-free";

import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { DB_VIEW_LABELS, type DbViewType } from "@/lib/modus-db";
import type { VaultFileRecord } from "@/lib/modus-vault";

export interface EditorMoreSubmenuProps {
  file: VaultFileRecord;
  viewMode: "blocks" | "split" | "source";
  onSetViewMode: React.Dispatch<React.SetStateAction<"blocks" | "split" | "source">>;
  onCloseParentMenu: () => void;
  onUndo: () => void;
  onImportMarkdown?: () => void;
  onDownloadMarkdown: () => void;
  onOpenSlashMenu: () => void;
  onOpenMultiLink: () => void;
  onInsertInlineDb: (viewType: DbViewType) => void;
  onOpenOrCreateCanvas: (sourceFile: VaultFileRecord) => void;
}

export function EditorMoreSubmenu({
  file,
  viewMode,
  onSetViewMode,
  onCloseParentMenu,
  onUndo,
  onImportMarkdown,
  onDownloadMarkdown,
  onOpenSlashMenu,
  onOpenMultiLink,
  onInsertInlineDb,
  onOpenOrCreateCanvas,
}: EditorMoreSubmenuProps) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger className="h-8 rounded-md px-2 text-[13px]">
        <span className="flex items-center gap-2.5">
          <PikaIcon
            icon={ThreeDotsMenuHorizontalIcon}
            className="size-4 text-muted-foreground"
            aria-hidden="true"
          />
          <span>More</span>
        </span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent
        sideOffset={6}
        className="w-59 rounded-xl border border-border bg-popover p-1.5 shadow-lg"
      >
        <DropdownMenuItem
          className="h-8 justify-between rounded-md px-2 text-[13px]"
          onClick={() => {
            onCloseParentMenu();
            onUndo();
          }}
        >
          <span className="flex items-center gap-2.5">
            <PikaIcon
              icon={ArrowLeftIcon}
              className="size-4 text-muted-foreground"
              aria-hidden="true"
            />
            <span>Undo</span>
          </span>
          <span className="text-[11px] text-muted-foreground/80">Ctrl+Z</span>
        </DropdownMenuItem>

        {onImportMarkdown && (
          <DropdownMenuItem
            className="h-8 rounded-md px-2 text-[13px]"
            onClick={() => {
              onCloseParentMenu();
              onImportMarkdown();
            }}
          >
            <PikaIcon
              icon={DownloadBarDownIcon}
              className="size-4 text-muted-foreground"
              aria-hidden="true"
            />
            <span>Import</span>
          </DropdownMenuItem>
        )}

        <DropdownMenuItem
          className="h-8 rounded-md px-2 text-[13px]"
          onClick={() => {
            onCloseParentMenu();
            onDownloadMarkdown();
          }}
        >
          <PikaIcon
            icon={UploadBarUpIcon}
            className="size-4 text-muted-foreground"
            aria-hidden="true"
          />
          <span>Export</span>
        </DropdownMenuItem>

        <DropdownMenuSeparator className="my-1" />

        <DropdownMenuGroup>
          <DropdownMenuLabel className="px-2 py-1 text-[11px] text-muted-foreground">
            View mode
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuRadioGroup
          value={viewMode}
          onValueChange={(value) => onSetViewMode(value as "blocks" | "split" | "source")}
        >
          <DropdownMenuRadioItem value="blocks" className="h-8 text-[13px]">
            <PikaIcon icon={EyeOnIcon} className="size-3.5" aria-hidden="true" />
            <span>Blocks</span>
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="split" className="h-8 text-[13px]">
            <PikaIcon icon={File02Icon} className="size-3.5" aria-hidden="true" />
            <span>Split Markdown</span>
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="source" className="h-8 text-[13px]">
            <PikaIcon icon={CodeIcon} className="size-3.5" aria-hidden="true" />
            <span>Raw .md source</span>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>

        <DropdownMenuSeparator className="my-1" />

        {viewMode !== "source" && (
          <DropdownMenuItem
            className="h-8 rounded-md px-2 text-[13px]"
            onClick={() => {
              onCloseParentMenu();
              onOpenSlashMenu();
            }}
          >
            <PikaIcon icon={PlusIcon} className="size-4 text-muted-foreground" aria-hidden="true" />
            <span>Insert block (/)</span>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          className="h-8 rounded-md px-2 text-[13px]"
          onClick={() => {
            onCloseParentMenu();
            onOpenMultiLink();
          }}
        >
          <PikaIcon
            icon={LinkChainHorizontalIcon}
            className="size-4 text-muted-foreground"
            aria-hidden="true"
          />
          <span>Link notes</span>
        </DropdownMenuItem>
        {viewMode !== "source" && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="h-8 rounded-md px-2 text-[13px]">
              <span className="flex items-center gap-2.5">
                <PikaIcon
                  icon={DatabaseIcon}
                  className="size-4 text-muted-foreground"
                  aria-hidden="true"
                />
                <span>Insert database</span>
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-44">
              {(Object.keys(DB_VIEW_LABELS) as DbViewType[]).map((viewType) => (
                <DropdownMenuItem
                  key={viewType}
                  onClick={() => {
                    onCloseParentMenu();
                    onInsertInlineDb(viewType);
                  }}
                >
                  {DB_VIEW_LABELS[viewType]} view
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        <DropdownMenuItem
          className="h-8 rounded-md px-2 text-[13px]"
          onClick={() => {
            onCloseParentMenu();
            onOpenOrCreateCanvas(file);
          }}
        >
          <PikaIcon
            icon={LayerThreeIcon}
            className="size-4 text-muted-foreground"
            aria-hidden="true"
          />
          <span>Open / create canvas</span>
        </DropdownMenuItem>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
