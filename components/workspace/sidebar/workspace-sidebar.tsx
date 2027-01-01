"use client";

import * as React from "react";
import Link from "next/link";
import { PikaIcon } from "@pikaicons/react";
import {
  DatabaseIcon,
  FolderIcon,
  HomeSimpleIcon,
  LayerThreeIcon,
  LayoutGridStackLeftIcon,
  MapIcon,
  PencilEditIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  Settings01Icon,
  StarIcon,
  ThreeDotsMenuHorizontalIcon,
  UploadBarUpIcon,
} from "@pikaicons/core-free";
import { cn } from "cn";

import { VaultPageGlyph } from "@/components/editor/page-customization";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { SidebarFileActionsMenu } from "@/components/workspace/sidebar/sidebar-file-actions-menu";
import { SidebarHelpPopover } from "@/components/workspace/sidebar/sidebar-help-popover";
import { VaultSwitcherMenu } from "@/components/workspace/sidebar/vault-switcher-menu";
import { VaultTreeBranch } from "@/components/workspace/sidebar/vault-tree-branch";
import type { UpdateStatus } from "@/lib/auto-updater";
import { isCanvasFilePath } from "@/lib/modus-canvas";
import { isDatabaseFilePath } from "@/lib/modus-db";
import { getVisiblePageTitle } from "@/lib/modus-routes";
import type { SavedVaultSummary, VaultFileRecord, VaultTreeNode } from "@/lib/modus-vault";

export interface WorkspaceSidebarProps {
  routeMode: "overview" | "recent" | "canvas" | "map";
  hasActiveRouteNote: boolean;
  hasActiveFile: boolean;
  isCanvasActive: boolean;
  activeNotePath: string | null;
  vaultId: string | undefined;
  vaultName: string;
  vaultPath: string;
  syncSource: "disk" | "browser-cache" | undefined;
  pendingDiskSync: boolean | undefined;
  settingsOpen: boolean;
  updateStatus: UpdateStatus;
  favoriteFiles: VaultFileRecord[];
  vaultTree: VaultTreeNode[];
  expandedFolders: Record<string, boolean>;
  vaultSwitcherOpen: boolean;
  savedVaults: SavedVaultSummary[];
  vaultSwitcherBusyId: string | null;
  importInputRef: React.RefObject<HTMLInputElement | null>;
  onRefreshVault: () => void;
  onCreateFile: (kind: "note" | "canvas" | "database", folder?: string) => void;
  onOpenSearch: () => void;
  onImportFiles: (files: FileList | null) => void;
  onCloseSettings: () => void;
  onCloseMobileSidebar: () => void;
  onToggleSettings: () => void;
  onOpenNewFolder: () => void;
  onToggleFolder: (folderPath: string) => void;
  onSelectNote: (notePath: string) => void;
  onNewNoteInFolder: (folderPath: string) => void;
  onDeleteFolder: (folderPath: string) => void;
  onTogglePin: (file: VaultFileRecord) => void;
  onRenameMove: (file: VaultFileRecord) => void;
  onExportFile: (file: VaultFileRecord) => void;
  onDeleteNote: (file: VaultFileRecord) => void;
  onSyncDiskPermission: () => void;
  onVaultSwitcherOpenChange: (open: boolean) => void;
  onSwitchVault: (vaultId: string) => void;
  onAddNewVault: () => void;
  onThemeChange: (nextTheme: "light" | "dark" | "system") => void;
}

/** Primary collapsible sidebar containing vault nav, Favorites, folder tree, and footer actions. */
export const WorkspaceSidebar = React.memo(function WorkspaceSidebar({
  routeMode,
  hasActiveRouteNote,
  hasActiveFile,
  isCanvasActive,
  activeNotePath,
  vaultId,
  vaultName,
  vaultPath,
  syncSource,
  pendingDiskSync,
  settingsOpen,
  updateStatus,
  favoriteFiles,
  vaultTree,
  expandedFolders,
  vaultSwitcherOpen,
  savedVaults,
  vaultSwitcherBusyId,
  importInputRef,
  onRefreshVault,
  onCreateFile,
  onOpenSearch,
  onImportFiles,
  onCloseSettings,
  onCloseMobileSidebar,
  onToggleSettings,
  onOpenNewFolder,
  onToggleFolder,
  onSelectNote,
  onNewNoteInFolder,
  onDeleteFolder,
  onTogglePin,
  onRenameMove,
  onExportFile,
  onDeleteNote,
  onSyncDiskPermission,
  onVaultSwitcherOpenChange,
  onSwitchVault,
  onAddNewVault,
  onThemeChange,
}: WorkspaceSidebarProps) {
  const handleNavClick = () => {
    onCloseSettings();
    onCloseMobileSidebar();
  };

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="gap-2 p-2.5 pb-1.5">
        <div className="flex items-center justify-between gap-1 group-data-[collapsible=icon]:flex-col">
          <SidebarTrigger className="size-7 shrink-0 text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" />
          <div className="flex items-center gap-0.5 group-data-[collapsible=icon]:flex-col">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Sync vault from disk"
              title="Sync vault from disk"
              onClick={onRefreshVault}
              className="size-7 text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground group-data-[collapsible=icon]:hidden"
            >
              <PikaIcon icon={RefreshIcon} className="size-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="New page"
              title="New page"
              onClick={() => onCreateFile("note")}
              className="size-7 shrink-0 text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            >
              <PikaIcon icon={PencilEditIcon} className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenSearch}
          className="flex h-8 w-full cursor-pointer items-center justify-between rounded-md border border-sidebar-border bg-background/55 px-2.5 text-[12.5px] text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground group-data-[collapsible=icon]:hidden"
        >
          <span className="flex min-w-0 items-center gap-2">
            <PikaIcon icon={SearchIcon} className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">Search pages</span>
          </span>
          <kbd className="rounded bg-sidebar-accent px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
            Ctrl+K
          </kbd>
        </button>

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Search pages"
          title="Search pages (Ctrl+K)"
          onClick={onOpenSearch}
          className="hidden size-8 self-center text-muted-foreground hover:text-foreground group-data-[collapsible=icon]:flex"
        >
          <PikaIcon
            data-icon="inline-start"
            icon={SearchIcon}
            className="size-4"
            aria-hidden="true"
          />
        </Button>

        <label htmlFor="import-markdown-files" className="sr-only">
          Import Markdown files
        </label>
        <input
          ref={importInputRef}
          id="import-markdown-files"
          type="file"
          accept=".md,text/markdown"
          multiple
          tabIndex={-1}
          className="hidden"
          onChange={(e) => {
            onImportFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup className="py-1">
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={routeMode === "overview" && !hasActiveFile}
                  aria-current={routeMode === "overview" && !hasActiveFile ? "page" : undefined}
                  render={
                    <Link
                      href="/home"
                      replace={hasActiveRouteNote || routeMode !== "overview"}
                      onClick={handleNavClick}
                      aria-label="Home"
                    />
                  }
                >
                  <PikaIcon icon={HomeSimpleIcon} className="size-4" aria-hidden="true" />
                  <span>Home</span>
                </SidebarMenuButton>
              </SidebarMenuItem>

              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={routeMode === "recent" && !hasActiveFile}
                  aria-current={routeMode === "recent" && !hasActiveFile ? "page" : undefined}
                  render={
                    <Link
                      href="/library"
                      replace={hasActiveRouteNote || routeMode !== "overview"}
                      onClick={handleNavClick}
                      aria-label="Library"
                    />
                  }
                >
                  <PikaIcon icon={LayoutGridStackLeftIcon} className="size-4" aria-hidden="true" />
                  <span>Library</span>
                </SidebarMenuButton>
              </SidebarMenuItem>

              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={routeMode === "canvas" || isCanvasActive}
                  aria-current={routeMode === "canvas" && !hasActiveFile ? "page" : undefined}
                  render={
                    <Link
                      href="/canvas"
                      replace={hasActiveRouteNote || routeMode !== "overview"}
                      onClick={handleNavClick}
                      aria-label="Canvas"
                    />
                  }
                >
                  <PikaIcon icon={LayerThreeIcon} className="size-4" aria-hidden="true" />
                  <span>Canvas</span>
                </SidebarMenuButton>
              </SidebarMenuItem>

              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={routeMode === "map" && !hasActiveFile}
                  aria-current={routeMode === "map" && !hasActiveFile ? "page" : undefined}
                  render={
                    <Link
                      href="/map"
                      replace={hasActiveRouteNote || routeMode !== "overview"}
                      onClick={handleNavClick}
                      aria-label="Vault Map"
                    />
                  }
                >
                  <PikaIcon icon={MapIcon} className="size-4" aria-hidden="true" />
                  <span>Map</span>
                </SidebarMenuButton>
              </SidebarMenuItem>

              <SidebarMenuItem className="group-data-[collapsible=icon]:hidden">
                <SidebarMenuButton
                  type="button"
                  onClick={() => {
                    onCloseMobileSidebar();
                    onCreateFile(routeMode === "canvas" ? "canvas" : "note");
                  }}
                >
                  <PikaIcon icon={PencilEditIcon} className="size-4" aria-hidden="true" />
                  <span>New page</span>
                </SidebarMenuButton>
              </SidebarMenuItem>

              <SidebarMenuItem className="group-data-[collapsible=icon]:hidden">
                <SidebarMenuButton
                  type="button"
                  onClick={() => {
                    onCloseMobileSidebar();
                    onCreateFile("database");
                  }}
                >
                  <PikaIcon icon={DatabaseIcon} className="size-4" aria-hidden="true" />
                  <span>New database</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {favoriteFiles.length > 0 && (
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
                      <span
                        className={cn("truncate", !file.title.trim() && "text-muted-foreground")}
                      >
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
        )}

        <SidebarGroup className="py-1.5 group-data-[collapsible=icon]:hidden">
          <SidebarGroupLabel className="text-[11px] font-medium text-muted-foreground">
            Vault root
          </SidebarGroupLabel>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Vault root folder options"
              title="Create folder or import notes"
              className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground absolute top-2.5 right-8 flex size-7 cursor-pointer items-center justify-center rounded-md p-0 outline-hidden focus-visible:ring-2 group-data-[collapsible=icon]:hidden"
            >
              <PikaIcon
                icon={ThreeDotsMenuHorizontalIcon}
                className="size-3.5"
                aria-hidden="true"
              />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onClick={onOpenNewFolder}>
                <PikaIcon icon={FolderIcon} className="size-3.5" aria-hidden="true" />
                <span>New folder</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => importInputRef.current?.click()}>
                <PikaIcon icon={UploadBarUpIcon} className="size-3.5" aria-hidden="true" />
                <span>Import Markdown</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <SidebarGroupAction
            title="New file"
            aria-label="New file in vault root"
            onClick={() => onCreateFile("note")}
          >
            <PikaIcon icon={PlusIcon} className="size-3.5" aria-hidden="true" />
          </SidebarGroupAction>
          <SidebarGroupContent>
            {vaultTree.length === 0 ? (
              <p className="px-2 py-2 text-xs text-muted-foreground">
                No pages yet. Click + to create one.
              </p>
            ) : (
              <VaultTreeBranch
                nodes={vaultTree}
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
            <button
              type="button"
              onClick={() => {
                onCloseMobileSidebar();
                onCreateFile("note");
              }}
              className="mt-0.5 flex h-7 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-[12.5px] text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-2 focus-visible:outline-brand-purple"
            >
              <PikaIcon icon={PlusIcon} className="size-3.5 shrink-0" aria-hidden="true" />
              <span>Add new</span>
            </button>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="gap-1.5 border-t border-sidebar-border p-2 group-data-[collapsible=icon]:p-1.5">
        {(syncSource === "browser-cache" || pendingDiskSync) && (
          <button
            type="button"
            onClick={onSyncDiskPermission}
            title="Loaded from browser storage cache. Click to sync edits with your local disk folder."
            className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-brand-purple/25 bg-brand-purple-soft/65 px-2.5 py-1.5 text-left text-[11px] font-medium text-foreground transition-colors hover:bg-brand-purple-soft group-data-[collapsible=icon]:hidden"
          >
            <span className="truncate">
              {pendingDiskSync ? "Pending disk sync" : "Cached in browser"}
            </span>
            <span className="shrink-0 font-semibold text-brand-purple">Sync</span>
          </button>
        )}

        <div className="flex flex-col gap-0.5 group-data-[collapsible=icon]:hidden">
          <button
            type="button"
            aria-current={settingsOpen ? "page" : undefined}
            onClick={() => {
              onToggleSettings();
              onCloseMobileSidebar();
            }}
            className={cn(
              "flex h-7 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-[12.5px] transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple",
              settingsOpen
                ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
            )}
          >
            <PikaIcon icon={Settings01Icon} className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="flex-1 text-left">Settings</span>
            {(updateStatus.phase === "ready" || updateStatus.phase === "available") && (
              <span
                className="size-1.5 shrink-0 rounded-full bg-brand-purple"
                aria-label="Update available"
              />
            )}
          </button>
        </div>

        <div className="flex items-center justify-between gap-1 border-t border-sidebar-border/70 pt-1.5 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:border-t-0 group-data-[collapsible=icon]:pt-0">
          <VaultSwitcherMenu
            open={vaultSwitcherOpen}
            onOpenChange={onVaultSwitcherOpenChange}
            vaultId={vaultId}
            vaultName={vaultName}
            vaultPath={vaultPath}
            savedVaults={savedVaults}
            busyId={vaultSwitcherBusyId}
            onSwitchVault={onSwitchVault}
            onAddNewVault={onAddNewVault}
          />

          <div className="flex shrink-0 items-center gap-0.5 group-data-[collapsible=icon]:flex-col">
            <ThemeToggle onThemeChange={onThemeChange} />
            <SidebarHelpPopover />
          </div>
        </div>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
});
