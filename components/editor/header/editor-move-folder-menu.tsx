"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { CheckTickCircleIcon, ChevronDownIcon, FolderIcon, PlusIcon } from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { VaultFileRecord } from "@/lib/modus-vault";

export interface EditorMoveFolderMenuProps {
  file: VaultFileRecord;
  availableFolders: string[];
  currentFolderLabel: string;
  isPageLocked: boolean;
  movingFolder: boolean;
  open: boolean;
  onOpenChange: (open: boolean, details?: { reason?: string }) => void;
  onSelectFolder: (targetFolder: string) => Promise<void>;
  onRenameMovePage?: (file: VaultFileRecord) => void;
}

export const EditorMoveFolderMenu = React.memo(function EditorMoveFolderMenu({
  file,
  availableFolders,
  currentFolderLabel,
  isPageLocked,
  movingFolder,
  open,
  onOpenChange,
  onSelectFolder,
  onRenameMovePage,
}: EditorMoveFolderMenuProps) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isPageLocked || movingFolder}
            aria-label={`${currentFolderLabel} — Move to folder`}
            title={
              file.folder
                ? `Current folder: ${file.folder} (click to move)`
                : "Move to folder (currently in Vault root)"
            }
            className="h-7 max-w-44 gap-1.5 rounded-md px-2 text-[12px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground pointer-coarse:min-h-10"
          />
        }
      >
        <PikaIcon icon={FolderIcon} className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="hidden truncate sm:inline">{currentFolderLabel}</span>
        <PikaIcon
          icon={ChevronDownIcon}
          className="hidden size-3 shrink-0 opacity-70 sm:inline"
          aria-hidden="true"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={6}
        className="max-h-72 w-60 overflow-y-auto rounded-xl border border-border bg-popover p-1.5 shadow-lg"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
            Move to folder
          </DropdownMenuLabel>
          <DropdownMenuItem
            className="h-8 justify-between rounded-md px-2 text-[13px]"
            onClick={() => void onSelectFolder("")}
          >
            <span className="flex min-w-0 items-center gap-2">
              <PikaIcon
                icon={FolderIcon}
                className="size-3.5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="truncate">Vault root</span>
            </span>
            {file.folder === "" && (
              <PikaIcon
                icon={CheckTickCircleIcon}
                className="size-3.5 shrink-0 text-brand-purple"
                aria-hidden="true"
              />
            )}
          </DropdownMenuItem>
          {availableFolders.length > 0 && (
            <>
              <DropdownMenuSeparator className="my-1" />
              {availableFolders.map((folderPath) => {
                const segments = folderPath.split("/");
                const depth = Math.max(0, segments.length - 1);
                const isCurrent = file.folder === folderPath;
                return (
                  <DropdownMenuItem
                    key={folderPath}
                    className="h-8 justify-between rounded-md px-2 text-[13px]"
                    title={folderPath}
                    onClick={() => void onSelectFolder(folderPath)}
                  >
                    <span
                      className="flex min-w-0 items-center gap-2"
                      style={{ paddingLeft: `${Math.min(depth, 4) * 10}px` }}
                    >
                      <PikaIcon
                        icon={FolderIcon}
                        className="size-3.5 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span className="truncate">{segments[segments.length - 1]}</span>
                    </span>
                    {isCurrent && (
                      <PikaIcon
                        icon={CheckTickCircleIcon}
                        className="size-3.5 shrink-0 text-brand-purple"
                        aria-hidden="true"
                      />
                    )}
                  </DropdownMenuItem>
                );
              })}
            </>
          )}
        </DropdownMenuGroup>
        {onRenameMovePage && (
          <>
            <DropdownMenuSeparator className="my-1" />
            <DropdownMenuItem
              className="h-8 gap-2 rounded-md px-2 text-[13px]"
              onClick={() => onRenameMovePage(file)}
            >
              <PikaIcon
                icon={PlusIcon}
                className="size-3.5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span>New folder / rename…</span>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
