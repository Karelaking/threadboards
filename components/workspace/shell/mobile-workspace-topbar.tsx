"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { LaptopIcon, PlusIcon, SearchIcon } from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import { SidebarTrigger } from "@/components/ui/sidebar";

export interface MobileWorkspaceTopbarProps {
  routeMode: "overview" | "recent" | "canvas" | "map";
  vaultName: string;
  p2pConnectedCount: number;
  onOpenDeviceSync: () => void;
  onOpenSearch: () => void;
  onCreateNew: () => void;
}

/** Mobile-only sticky top navigation bar shown outside the notes editor. */
export const MobileWorkspaceTopbar = React.memo(function MobileWorkspaceTopbar({
  routeMode,
  vaultName,
  p2pConnectedCount,
  onOpenDeviceSync,
  onOpenSearch,
  onCreateNew,
}: MobileWorkspaceTopbarProps) {
  const title =
    routeMode === "map"
      ? "Map"
      : routeMode === "canvas"
        ? "Canvas"
        : routeMode === "recent"
          ? "Library"
          : "Home";

  return (
    <header
      aria-label="Mobile navigation"
      className="sticky top-0 z-30 shrink-0 border-b border-border/80 bg-background/95 pt-[env(safe-area-inset-top)] md:hidden"
    >
      <div className="flex h-14 items-center gap-2 px-2 sm:px-3">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <SidebarTrigger className="size-10 shrink-0 rounded-lg text-muted-foreground hover:bg-surface hover:text-foreground" />
          <div className="min-w-0 flex-1 px-1">
            <p className="truncate text-[15px] font-semibold tracking-tight text-foreground">
              {title}
            </p>
            <p className="truncate text-[11px] text-muted-foreground">{vaultName || "Vault"}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={
              p2pConnectedCount > 0 ? `Device sync (${p2pConnectedCount} connected)` : "Device sync"
            }
            title={
              p2pConnectedCount > 0
                ? `Device sync (${p2pConnectedCount} connected)`
                : "Device-to-device sync (Beta)"
            }
            onClick={onOpenDeviceSync}
            className="relative size-10 rounded-lg text-muted-foreground hover:bg-surface hover:text-foreground"
          >
            <PikaIcon icon={LaptopIcon} className="size-4 shrink-0" aria-hidden="true" />
            {p2pConnectedCount > 0 && (
              <span
                aria-hidden="true"
                className="absolute top-2 right-2 size-1.5 rounded-full bg-brand-purple"
              />
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Search pages"
            title="Search pages (Ctrl+K)"
            onClick={onOpenSearch}
            className="h-10 gap-2 rounded-lg px-2.5 text-muted-foreground hover:bg-surface hover:text-foreground sm:px-3"
          >
            <PikaIcon icon={SearchIcon} className="size-4 shrink-0" aria-hidden="true" />
            <span className="hidden text-[13px] sm:inline">Search</span>
          </Button>
          <Button
            type="button"
            size="sm"
            aria-label="New file"
            title="New file"
            onClick={onCreateNew}
            className="h-10 gap-1.5 rounded-lg bg-brand-purple px-3 text-[13px] font-medium text-brand-purple-foreground hover:bg-brand-purple/90"
          >
            <PikaIcon icon={PlusIcon} className="size-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">New</span>
          </Button>
        </div>
      </div>
    </header>
  );
});
