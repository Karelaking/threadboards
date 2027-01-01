"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  DeleteDustbin01Icon,
  DownloadBarDownIcon,
  PencilEditIcon,
  StarIcon,
  ThreeDotsMenuHorizontalIcon,
} from "@pikaicons/core-free";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getVisiblePageTitle } from "@/lib/modus-routes";
import type { VaultFileRecord } from "@/lib/modus-vault";

export interface SidebarFileActionsMenuProps {
  file: VaultFileRecord;
  onTogglePin: (file: VaultFileRecord) => void;
  onRenameMove: (file: VaultFileRecord) => void;
  onExportFile: (file: VaultFileRecord) => void;
  onDeleteNote: (file: VaultFileRecord) => void;
}

/** DropdownMenu for managing any Markdown file directly from the left sidebar. */
export const SidebarFileActionsMenu = React.memo(function SidebarFileActionsMenu({
  file,
  onTogglePin,
  onRenameMove,
  onExportFile,
  onDeleteNote,
}: SidebarFileActionsMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Manage ${getVisiblePageTitle(file.title)}`}
        className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground peer-hover/menu-button:opacity-100 group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 aria-expanded:opacity-100 data-popup-open:opacity-100 absolute top-0.5 right-0.5 flex min-h-7 min-w-7 cursor-pointer items-center justify-center rounded-md p-0 outline-hidden transition-opacity focus-visible:outline-2 focus-visible:outline-brand-purple [@media(hover:hover)]:opacity-0 pointer-coarse:min-h-10 pointer-coarse:min-w-10"
      >
        <PikaIcon icon={ThreeDotsMenuHorizontalIcon} className="size-3.5" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem onClick={() => onTogglePin(file)}>
          <PikaIcon icon={StarIcon} className="size-3.5" aria-hidden="true" />
          <span>{file.pinned ? "Remove from Favorites" : "Add to Favorites"}</span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onRenameMove(file)}>
          <PikaIcon icon={PencilEditIcon} className="size-3.5" aria-hidden="true" />
          <span>Rename / Move</span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onExportFile(file)}>
          <PikaIcon icon={DownloadBarDownIcon} className="size-3.5" aria-hidden="true" />
          <span>Export Markdown</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={() => onDeleteNote(file)}>
          <PikaIcon icon={DeleteDustbin01Icon} className="size-3.5" aria-hidden="true" />
          <span>Delete page</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
