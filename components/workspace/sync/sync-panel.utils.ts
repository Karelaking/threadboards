"use client";

import * as React from "react";

export function useRemainingSeconds(expiresAtMs: number | null): number {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!expiresAtMs) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [expiresAtMs]);
  if (!expiresAtMs) return 0;
  return Math.max(0, Math.ceil((expiresAtMs - now) / 1000));
}

export function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function peerBadgeVariant(state: string): "secondary" | "outline" {
  return state === "connected" || state === "syncing" ? "secondary" : "outline";
}

export function peerStateLabel(state: string): string {
  switch (state) {
    case "connected":
      return "Connected";
    case "syncing":
      return "Syncing…";
    case "offline":
      return "Offline";
    default:
      return "Paired";
  }
}

/**
 * Full Device Sync management panel (used both inside Settings → Device Sync and the quick dialog).
 * Always surfaces both the host QR code / 6-digit PIN and the Scan QR / Paste code / Join form.
 */
