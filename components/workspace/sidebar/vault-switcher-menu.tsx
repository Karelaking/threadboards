"use client";

import * as React from "react";
import Link from "next/link";
import { PikaIcon } from "@pikaicons/react";
import {
  CheckTickCircleIcon,
  ChevronDownIcon,
  HomeSimpleIcon,
  PlusIcon,
} from "@pikaicons/core-free";

import { BrandLogo } from "@/components/shared/brand-logo";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { SavedVaultSummary } from "@/lib/modus-vault";
import { isStaticAppTarget } from "@/lib/platform";

export interface VaultSwitcherMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vaultId: string | undefined;
  vaultName: string;
  vaultPath: string;
  savedVaults: SavedVaultSummary[];
  busyId: string | null;
  onSwitchVault: (vaultId: string) => void;
  onAddNewVault: () => void;
}

/** Bottom-left sidebar vault switcher dropdown with saved vaults and "Add New Vault". */
export const VaultSwitcherMenu = React.memo(function VaultSwitcherMenu({
  open,
  onOpenChange,
  vaultId,
  vaultName,
  vaultPath,
  savedVaults,
  busyId,
  onSwitchVault,
  onAddNewVault,
}: VaultSwitcherMenuProps) {
  const entries =
    savedVaults.length > 0
      ? savedVaults
      : [
          {
            id: vaultId ?? "current",
            vaultName,
            vaultPath,
            lastOpenedAt: 0,
            permission: "granted" as const,
          },
        ];

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        aria-label={`Switch vault (current: ${vaultName})`}
        title="Switch vault or add a new vault"
        className="inline-flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-left font-sans text-[13px] font-medium text-sidebar-foreground transition-colors outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-brand-purple group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:flex-none group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
      >
        <BrandLogo size={18} priority className="size-4.5 shrink-0 rounded" />
        <span className="truncate group-data-[collapsible=icon]:hidden">{vaultName}</span>
        <PikaIcon
          icon={ChevronDownIcon}
          className="size-3.5 shrink-0 text-muted-foreground group-data-[collapsible=icon]:hidden"
          aria-hidden="true"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" sideOffset={8} className="w-60 p-1.5">
        <div className="px-2 py-1 text-[11px] font-medium text-muted-foreground">Vaults</div>
        {entries.map((entry) => {
          const isCurrent =
            entry.id === vaultId || (savedVaults.length === 0 && entry.vaultName === vaultName);
          const busyThis = busyId === entry.id;
          return (
            <DropdownMenuItem
              key={entry.id}
              disabled={busyId !== null}
              onClick={() => {
                if (!isCurrent) onSwitchVault(entry.id);
              }}
              className="flex cursor-pointer items-center justify-between gap-2 px-2 py-1.5"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`flex size-5 shrink-0 items-center justify-center rounded-md text-[11px] font-semibold ${
                    isCurrent
                      ? "bg-brand-purple text-brand-purple-foreground"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {(entry.vaultName.trim()[0] ?? "V").toUpperCase()}
                </span>
                <span
                  className={`truncate text-sm ${
                    isCurrent ? "font-medium text-foreground" : "text-foreground/90"
                  }`}
                >
                  {busyThis ? `Opening ${entry.vaultName}...` : entry.vaultName}
                </span>
              </div>
              {isCurrent && (
                <PikaIcon
                  icon={CheckTickCircleIcon}
                  className="size-4 shrink-0 text-brand-purple"
                  aria-hidden="true"
                />
              )}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={busyId !== null}
          onClick={onAddNewVault}
          className="flex cursor-pointer items-center gap-2 px-2 py-1.5 font-medium"
        >
          <span
            aria-hidden="true"
            className="flex size-5 shrink-0 items-center justify-center rounded-md bg-brand-purple-soft text-brand-purple"
          >
            <PikaIcon icon={PlusIcon} className="size-3.5" aria-hidden="true" />
          </span>
          <span className="truncate text-sm">
            {busyId === "__NEW__" ? "Connecting folder..." : "Add New Vault"}
          </span>
        </DropdownMenuItem>
        {!isStaticAppTarget() && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem render={<Link href="/" />}>
              <PikaIcon icon={HomeSimpleIcon} className="size-3.5" aria-hidden="true" />
              <span>Landing page</span>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
