"use client";

import * as React from "react";
import {
  CalendarIcon,
  FolderIcon,
  LaptopIcon,
  PinIcon,
  PencilEditIcon,
  RefreshIcon,
  Settings01Icon,
} from "@pikaicons/core-free";

import { Label } from "@/components/ui/label";
import { cn } from "cn";

export type SettingsSectionId =
  | "vault"
  | "editor"
  | "calendars"
  | "sync"
  | "forms"
  | "general"
  | "updates";

export const SETTINGS_SECTIONS: ReadonlyArray<{
  id: SettingsSectionId;
  label: string;
  description: string;
  icon: typeof FolderIcon;
}> = [
  {
    id: "vault",
    label: "Vault",
    description: "Identity, theme, page width, and saved defaults for this vault.",
    icon: FolderIcon,
  },
  {
    id: "editor",
    label: "Editor",
    description: "Line numbers, typography, auto-save timing, and writing rails.",
    icon: PencilEditIcon,
  },
  {
    id: "calendars",
    label: "Calendars",
    description: "Read-only Google Calendar, Apple iCloud, and .ics feed sync.",
    icon: CalendarIcon,
  },
  {
    id: "sync",
    label: "Device Sync",
    description:
      "Pair phones and computers over Wi-Fi with QR codes, PINs, and encrypted LAN sync.",
    icon: LaptopIcon,
  },
  {
    id: "forms",
    label: "Forms",
    description: "Connect Tally and publish local form databases without API keys.",
    icon: PinIcon,
  },
  {
    id: "general",
    label: "General",
    description: "Local cache, safety prompts, onboarding, and disk access.",
    icon: Settings01Icon,
  },
  {
    id: "updates",
    label: "Updates & Version",
    description: "Installed version, release notes, and signed desktop updates.",
    icon: RefreshIcon,
  },
];

export function SettingRow({
  label,
  htmlFor,
  description,
  control,
}: {
  label: string;
  htmlFor?: string;
  description: React.ReactNode;
  control: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {htmlFor ? (
          <Label
            htmlFor={htmlFor}
            className="cursor-pointer text-[13px] font-medium text-foreground"
          >
            {label}
          </Label>
        ) : (
          <span className="text-[13px] font-medium text-foreground">{label}</span>
        )}
        <p className="max-w-[54ch] text-xs leading-relaxed text-muted-foreground text-pretty">
          {description}
        </p>
      </div>
      <div className="w-full shrink-0 sm:w-auto">{control}</div>
    </div>
  );
}

export function SegmentedControl<T extends string | number>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <fieldset className="flex w-full items-center gap-0 sm:w-auto">
      <legend className="sr-only">{legend}</legend>
      <div className="flex w-full items-center gap-0.5 rounded-lg bg-surface p-1 sm:inline-flex sm:w-auto">
        {options.map((opt) => {
          const active = value === opt.value;
          return (
            <button
              key={String(opt.value)}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(opt.value)}
              className={cn(
                "flex min-h-9 flex-1 cursor-pointer items-center justify-center rounded-md px-3 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple motion-reduce:transition-none sm:min-h-7 sm:flex-none pointer-coarse:min-h-10",
                active
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/**
 * Full-page categorized Settings workspace view.
 * Built as a calm Operate surface: open hairline rows, restrained brand accent,
 * visible labels, consistent spacing, and clear light/dark parity.
 */
