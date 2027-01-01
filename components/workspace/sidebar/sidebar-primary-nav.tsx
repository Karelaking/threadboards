"use client";

import * as React from "react";
import Link from "next/link";
import { PikaIcon } from "@pikaicons/react";
import {
  DatabaseIcon,
  HomeSimpleIcon,
  LayerThreeIcon,
  LayoutGridStackLeftIcon,
  MapIcon,
  PencilEditIcon,
} from "@pikaicons/core-free";

import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

export interface SidebarPrimaryNavProps {
  routeMode: "overview" | "recent" | "canvas" | "map";
  hasActiveRouteNote: boolean;
  hasActiveFile: boolean;
  isCanvasActive: boolean;
  onNavClick: () => void;
  onCloseMobileSidebar: () => void;
  onCreateFile: (kind: "note" | "canvas" | "database") => void;
}

/** Primary route navigation (Home, Library, Canvas, Map) and quick creation actions. */
export const SidebarPrimaryNav = React.memo(function SidebarPrimaryNav({
  routeMode,
  hasActiveRouteNote,
  hasActiveFile,
  isCanvasActive,
  onNavClick,
  onCloseMobileSidebar,
  onCreateFile,
}: SidebarPrimaryNavProps) {
  const replaceNav = hasActiveRouteNote || routeMode !== "overview";

  return (
    <SidebarGroup className="py-1">
      <SidebarGroupContent>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={routeMode === "overview" && !hasActiveFile}
              aria-current={routeMode === "overview" && !hasActiveFile ? "page" : undefined}
              render={
                <Link href="/home" replace={replaceNav} onClick={onNavClick} aria-label="Home" />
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
                  replace={replaceNav}
                  onClick={onNavClick}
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
                  replace={replaceNav}
                  onClick={onNavClick}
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
                  replace={replaceNav}
                  onClick={onNavClick}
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
  );
});
