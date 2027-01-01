"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { DeleteDustbin01Icon, PlusIcon, ThreeDotsMenuHorizontalIcon } from "@pikaicons/core-free";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface SidebarFolderActionsMenuProps {
  folderName: string;
  folderPath: string;
  onNewNoteInFolder: (folderPath: string) => void;
  onDeleteFolder: (folderPath: string) => void;
}

/** DropdownMenu for managing any folder directly from the left sidebar. */
export const SidebarFolderActionsMenu = React.memo(function SidebarFolderActionsMenu({
  folderName,
  folderPath,
  onNewNoteInFolder,
  onDeleteFolder,
}: SidebarFolderActionsMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Manage folder ${folderName}`}
        className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground peer-hover/menu-button:opacity-100 group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 aria-expanded:opacity-100 data-popup-open:opacity-100 absolute top-0.5 right-0.5 flex min-h-7 min-w-7 cursor-pointer items-center justify-center rounded-md p-0 outline-hidden transition-opacity focus-visible:outline-2 focus-visible:outline-brand-purple [@media(hover:hover)]:opacity-0 pointer-coarse:min-h-10 pointer-coarse:min-w-10"
      >
        <PikaIcon icon={ThreeDotsMenuHorizontalIcon} className="size-3.5" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem onClick={() => onNewNoteInFolder(folderPath)}>
          <PikaIcon icon={PlusIcon} className="size-3.5" aria-hidden="true" />
          <span>New note in folder</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={() => onDeleteFolder(folderPath)}>
          <PikaIcon icon={DeleteDustbin01Icon} className="size-3.5" aria-hidden="true" />
          <span>Delete folder</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
