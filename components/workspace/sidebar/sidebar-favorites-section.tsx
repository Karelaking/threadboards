"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { DatabaseIcon, LayerThreeIcon, StarIcon } from "@pikaicons/core-free";
import { cn } from "cn";

import { VaultPageGlyph } from "@/components/editor/customization/vault-page-glyph";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { SidebarFileActionsMenu } from "@/components/workspace/sidebar/sidebar-file-actions-menu";
import { isCanvasFilePath } from "@/lib/modus-canvas";
import { isDatabaseFilePath } from "@/lib/modus-db";
import { getVisiblePageTitle } from "@/lib/modus-routes";
import type { VaultFileRecord } from "@/lib/modus-vault";

export interface SidebarFavoritesSectionProps {
  favoriteFiles: VaultFileRecord[];
  activeNotePath: string | null;
  onSelectNote: (notePath: string) => void;
  onTogglePin: (file: VaultFileRecord) => void;
  onRenameMove: (file: VaultFileRecord) => void;
  onExportFile: (file: VaultFileRecord) => void;
  onDeleteNote: (file: VaultFileRecord) => void;
}

/** Pinned/Favorite pages group inside the left sidebar. */
export const SidebarFavoritesSection = React.memo(function SidebarFavoritesSection({
  favoriteFiles,
  activeNotePath,
  onSelectNote,
  onTogglePin,
  onRenameMove,
  onExportFile,
  onDeleteNote,
}: SidebarFavoritesSectionProps) {
  if (favoriteFiles.length === 0) return null;

  return (
    <SidebarGroup className="py-1.5">
      <SidebarGroupLabel className="text-[11px] font-medium text-muted-foreground">
        Favorites
      </SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {favoriteFiles.map((file) => (
            <SidebarMenuItem key={`fav:${file.path}`}>
              <SidebarMenuButton
                type="button"
                isActive={activeNotePath === file.path}
                aria-current={activeNotePath === file.path ? "page" : undefined}
                onClick={() => onSelectNote(file.path)}
              >
                <VaultPageGlyph
                  icon={file.icon}
                  className="size-3.5 text-xs"
                  fallback={
                    <PikaIcon
                      icon={
                        isCanvasFilePath(file.path)
                          ? LayerThreeIcon
                          : isDatabaseFilePath(file.path)
                            ? DatabaseIcon
                            : StarIcon
                      }
                      className="size-3.5 shrink-0 text-brand-purple"
                      aria-hidden="true"
                    />
                  }
                />
                <span className={cn("truncate", !file.title.trim() && "text-muted-foreground")}>
                  {getVisiblePageTitle(file.title)}
                </span>
              </SidebarMenuButton>
              <SidebarFileActionsMenu
                file={file}
                onTogglePin={onTogglePin}
                onRenameMove={onRenameMove}
                onExportFile={onExportFile}
                onDeleteNote={onDeleteNote}
              />
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
});
