"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { PencilEditIcon, RefreshIcon, SearchIcon } from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import { SidebarHeader, SidebarTrigger } from "@/components/ui/sidebar";

export interface SidebarHeaderBarProps {
  importInputRef: React.RefObject<HTMLInputElement | null>;
  onRefreshVault: () => void;
  onNewPage: () => void;
  onOpenSearch: () => void;
  onImportFiles: (files: FileList | null) => void;
}

/** Top toolbar, search button, and hidden Markdown import input inside the left sidebar. */
export const SidebarHeaderBar = React.memo(function SidebarHeaderBar({
  importInputRef,
  onRefreshVault,
  onNewPage,
  onOpenSearch,
  onImportFiles,
}: SidebarHeaderBarProps) {
  return (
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
            onClick={onNewPage}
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
  );
});
