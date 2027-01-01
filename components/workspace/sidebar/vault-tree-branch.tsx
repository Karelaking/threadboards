"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  DatabaseIcon,
  File02Icon,
  FolderIcon,
  LayerThreeIcon,
  StarIcon,
} from "@pikaicons/core-free";
import { cn } from "cn";

import { VaultPageGlyph } from "@/components/editor/customization/vault-page-glyph";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { SidebarFileActionsMenu } from "@/components/workspace/sidebar/sidebar-file-actions-menu";
import { SidebarFolderActionsMenu } from "@/components/workspace/sidebar/sidebar-folder-actions-menu";
import { isCanvasFilePath, stripVaultExtension } from "@/lib/modus-canvas";
import { isDatabaseFilePath } from "@/lib/modus-db";
import { getVisiblePageTitle } from "@/lib/modus-routes";
import type { VaultFileRecord, VaultTreeNode } from "@/lib/modus-vault";

export interface VaultTreeBranchProps {
  nodes: VaultTreeNode[];
  depth?: number;
  activeNotePath: string | null;
  expandedFolders: Record<string, boolean>;
  onToggleFolder: (folderPath: string) => void;
  onSelectNote: (notePath: string) => void;
  onNewNoteInFolder: (folderPath: string) => void;
  onDeleteFolder: (folderPath: string) => void;
  onTogglePin: (file: VaultFileRecord) => void;
  onRenameMove: (file: VaultFileRecord) => void;
  onExportFile: (file: VaultFileRecord) => void;
  onDeleteNote: (file: VaultFileRecord) => void;
}

/** Recursive Vault Tree branch for folders & notes inside the left sidebar. */
export const VaultTreeBranch = React.memo(function VaultTreeBranch({
  nodes,
  depth = 0,
  activeNotePath,
  expandedFolders,
  onToggleFolder,
  onSelectNote,
  onNewNoteInFolder,
  onDeleteFolder,
  onTogglePin,
  onRenameMove,
  onExportFile,
  onDeleteNote,
}: VaultTreeBranchProps) {
  return (
    <SidebarMenu>
      {nodes.map((node) => {
        if (node.kind === "folder") {
          const isOpen = expandedFolders[node.path] ?? true;
          return (
            <SidebarMenuItem key={`dir:${node.path}`}>
              <SidebarMenuButton
                type="button"
                aria-expanded={isOpen}
                onClick={() => onToggleFolder(node.path)}
                style={{ paddingLeft: `${0.5 + depth * 0.75}rem` }}
                className="text-foreground/85"
              >
                <PikaIcon
                  icon={isOpen ? ChevronDownIcon : ChevronRightIcon}
                  className="size-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <PikaIcon
                  icon={FolderIcon}
                  className="size-4 shrink-0 text-brand-purple"
                  aria-hidden="true"
                />
                <span className="truncate font-medium">{node.name}</span>
              </SidebarMenuButton>
              <SidebarFolderActionsMenu
                folderName={node.name}
                folderPath={node.path}
                onNewNoteInFolder={onNewNoteInFolder}
                onDeleteFolder={onDeleteFolder}
              />
              {isOpen && node.children && node.children.length > 0 && (
                <VaultTreeBranch
                  nodes={node.children}
                  depth={depth + 1}
                  activeNotePath={activeNotePath}
                  expandedFolders={expandedFolders}
                  onToggleFolder={onToggleFolder}
                  onSelectNote={onSelectNote}
                  onNewNoteInFolder={onNewNoteInFolder}
                  onDeleteFolder={onDeleteFolder}
                  onTogglePin={onTogglePin}
                  onRenameMove={onRenameMove}
                  onExportFile={onExportFile}
                  onDeleteNote={onDeleteNote}
                />
              )}
            </SidebarMenuItem>
          );
        }

        const isActive = activeNotePath === node.path;
        return (
          <SidebarMenuItem key={`file:${node.path}`}>
            <SidebarMenuButton
              type="button"
              isActive={isActive}
              aria-current={isActive ? "page" : undefined}
              onClick={() => onSelectNote(node.path)}
              style={{ paddingLeft: `${0.75 + depth * 0.75}rem` }}
            >
              <VaultPageGlyph
                icon={node.file?.icon}
                className="size-4 text-sm"
                fallback={
                  <PikaIcon
                    icon={
                      isCanvasFilePath(node.path)
                        ? LayerThreeIcon
                        : isDatabaseFilePath(node.path)
                          ? DatabaseIcon
                          : node.file?.pinned
                            ? StarIcon
                            : File02Icon
                    }
                    className={`size-4 shrink-0 ${
                      isActive ||
                      node.file?.pinned ||
                      isCanvasFilePath(node.path) ||
                      isDatabaseFilePath(node.path)
                        ? "text-brand-purple"
                        : "text-muted-foreground"
                    }`}
                    aria-hidden="true"
                  />
                }
              />
              <span
                className={cn(
                  "truncate",
                  node.file && !node.file.title.trim() && "text-muted-foreground",
                )}
              >
                {node.file ? getVisiblePageTitle(node.file.title) : stripVaultExtension(node.name)}
              </span>
            </SidebarMenuButton>
            {node.file && (
              <SidebarFileActionsMenu
                file={node.file}
                onTogglePin={onTogglePin}
                onRenameMove={onRenameMove}
                onExportFile={onExportFile}
                onDeleteNote={onDeleteNote}
              />
            )}
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
});
