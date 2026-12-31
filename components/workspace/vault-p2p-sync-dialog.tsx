"use client";

import * as React from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SettingsDeviceSyncPanel } from "@/components/workspace/settings-device-sync-panel";

interface VaultP2PSyncDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vaultId: string | null;
  vaultRoot: string | null;
}

export function VaultP2PSyncDialog({
  open,
  onOpenChange,
  vaultId,
  vaultRoot,
}: VaultP2PSyncDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-2xl flex-col gap-0 overflow-hidden p-0 sm:max-h-[88dvh] sm:w-full">
        <div className="min-w-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">
          <DialogHeader className="pr-9 text-left">
            <DialogTitle className="leading-snug">Device sync</DialogTitle>
            <DialogDescription className="text-xs leading-relaxed sm:text-sm">
              Automatic encrypted sync across devices on the same Wi-Fi using native Rust delta
              transfers. Zero cloud servers.
            </DialogDescription>
          </DialogHeader>
          <SettingsDeviceSyncPanel vaultId={vaultId} vaultRoot={vaultRoot} active={open} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
