"use client";

import * as React from "react";

import { loadExternalCalendarSettings, syncAllExternalCalendars } from "@/lib/external-calendars";

/**
 * Automatic background sync for connected Google/iCloud/Outlook .ics calendars.
 * Skips ticks while the document is hidden to avoid background wakeups on mobile.
 */
export function useCalendarAutoSync(): void {
  React.useEffect(() => {
    let lastFocusSync = 0;
    const runIfDue = (force = false) => {
      if (typeof document !== "undefined" && document.hidden) return;
      const cfg = loadExternalCalendarSettings();
      if (!cfg.autoSync) return;
      const intervalMs = Math.max(5, cfg.intervalMinutes) * 60 * 1000;
      const now = Date.now();
      const anyDue = cfg.subscriptions.some((sub) => {
        if (!sub.enabled) return false;
        if (force || !sub.lastSyncedAt) return true;
        const lastMs = Date.parse(sub.lastSyncedAt);
        return !Number.isFinite(lastMs) || now - lastMs >= intervalMs;
      });
      if (anyDue) {
        void syncAllExternalCalendars(true);
      }
    };

    const startupTimer = window.setTimeout(() => runIfDue(true), 6_000);
    // Heartbeat every minute so changing intervalMinutes in Settings takes effect immediately.
    const intervalId = window.setInterval(() => runIfDue(false), 60_000);
    const onFocus = () => {
      const now = Date.now();
      if (now - lastFocusSync < 2 * 60 * 1000) return;
      lastFocusSync = now;
      runIfDue(false);
    };
    const onVisibilityChange = () => {
      if (!document.hidden) onFocus();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.clearTimeout(startupTimer);
      window.clearInterval(intervalId);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);
}
