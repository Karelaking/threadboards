"use client";

import * as React from "react";

import { useSidebar } from "@/components/ui/sidebar";

export interface MobileSidebarAutoCloseProps {
  closeRef: React.MutableRefObject<() => void>;
  routeKey: string;
}

/**
 * Closes the mobile sidebar Sheet automatically when navigating to a new route/note/settings
 * view, and registers an imperative closer so re-tapping the active item dismisses it too.
 */
export function MobileSidebarAutoClose({ closeRef, routeKey }: MobileSidebarAutoCloseProps) {
  const { isMobile, openMobile, setOpenMobile } = useSidebar();

  React.useEffect(() => {
    closeRef.current = () => {
      if (isMobile) setOpenMobile(false);
    };
  }, [closeRef, isMobile, setOpenMobile]);

  const prevKeyRef = React.useRef(routeKey);
  React.useEffect(() => {
    if (prevKeyRef.current !== routeKey) {
      prevKeyRef.current = routeKey;
      if (isMobile && openMobile) setOpenMobile(false);
    }
  }, [isMobile, openMobile, routeKey, setOpenMobile]);

  return null;
}
