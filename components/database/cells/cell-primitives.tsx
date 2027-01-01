"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  CalendarIcon,
  CheckTickCircleIcon,
  ClockIcon,
  CodeIcon,
  DatabaseIcon,
  EnvelopeIcon,
  File02Icon,
  FilterHorizontalIcon,
  LightningThunderElectricOnIcon,
  LinkChainHorizontalIcon,
  PhoneIcon,
  PhotoImageIcon,
  PlusIcon,
  SearchIcon,
  TagIcon,
  UserCircleIcon,
  UserIcon,
} from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DB_COLOR_LABELS,
  DB_OPTION_COLORS,
  type DbOptionColor,
  type DbPropType,
  type DbSelectOption,
} from "@/lib/modus-db";

export const QUICK_ROW_EMOJIS = [
  "🚀",
  "🎨",
  "✅",
  "🔥",
  "📌",
  "💡",
  "📊",
  "📝",
  "⚡",
  "🎯",
  "📅",
  "🧩",
  "📚",
  "🛠️",
  "🌿",
  "⭐",
] as const;

export function getNotionColorVars(color: DbOptionColor = "default"): {
  bg: string;
  fg: string;
} {
  return {
    bg: `var(--notion-b-${color})`,
    fg: `var(--notion-t-${color})`,
  };
}

export function DbPropTypeIcon({
  type,
  className = "size-3.5",
}: {
  type: DbPropType;
  className?: string;
}) {
  switch (type) {
    case "title":
    case "text":
      return <PikaIcon icon={File02Icon} className={className} aria-hidden="true" />;
    case "date":
      return <PikaIcon icon={CalendarIcon} className={className} aria-hidden="true" />;
    case "created_time":
    case "last_edited_time":
      return <PikaIcon icon={ClockIcon} className={className} aria-hidden="true" />;
    case "checkbox":
      return <PikaIcon icon={CheckTickCircleIcon} className={className} aria-hidden="true" />;
    case "url":
    case "relation":
      return <PikaIcon icon={LinkChainHorizontalIcon} className={className} aria-hidden="true" />;
    case "email":
      return <PikaIcon icon={EnvelopeIcon} className={className} aria-hidden="true" />;
    case "phone":
      return <PikaIcon icon={PhoneIcon} className={className} aria-hidden="true" />;
    case "person":
      return <PikaIcon icon={UserIcon} className={className} aria-hidden="true" />;
    case "created_by":
    case "last_edited_by":
      return <PikaIcon icon={UserCircleIcon} className={className} aria-hidden="true" />;
    case "formula":
      return <PikaIcon icon={CodeIcon} className={className} aria-hidden="true" />;
    case "rollup":
      return <PikaIcon icon={SearchIcon} className={className} aria-hidden="true" />;
    case "files":
      return <PikaIcon icon={PhotoImageIcon} className={className} aria-hidden="true" />;
    case "button":
      return (
        <PikaIcon icon={LightningThunderElectricOnIcon} className={className} aria-hidden="true" />
      );
    case "select":
    case "multi_select":
    case "status":
      return <PikaIcon icon={TagIcon} className={className} aria-hidden="true" />;
    default:
      return <PikaIcon icon={FilterHorizontalIcon} className={className} aria-hidden="true" />;
  }
}

export function CheckGlyph({ className = "size-3 shrink-0" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
    </svg>
  );
}

function optColorEquals(current: DbOptionColor | undefined, target: DbOptionColor): boolean {
  return (current ?? "default") === target;
}

export function OptionColorSwatches({
  option,
  propId,
  onChangeOptionColor,
}: {
  option: DbSelectOption;
  propId: string;
  onChangeOptionColor: (propId: string, optionId: string, color: DbOptionColor) => void;
}) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-0.5">
      {DB_OPTION_COLORS.slice(1).map((c) => {
        const active = optColorEquals(option.color, c);
        return (
          <button
            key={c}
            type="button"
            title={DB_COLOR_LABELS[c]}
            aria-label={`Set ${option.name} color to ${DB_COLOR_LABELS[c]}`}
            aria-pressed={active}
            onClick={() => onChangeOptionColor(propId, option.id, c)}
            className="inline-flex size-4 cursor-pointer items-center justify-center rounded-sm hover:bg-surface focus-visible:outline-2 focus-visible:outline-brand-purple"
          >
            <span
              style={{ backgroundColor: getNotionColorVars(c).fg }}
              className={`size-2.5 rounded-full transition-transform ${
                active
                  ? "scale-110 ring-1 ring-foreground ring-offset-1 ring-offset-popover"
                  : "opacity-70"
              }`}
            />
          </button>
        );
      })}
    </div>
  );
}

export function RowIconPicker({
  icon,
  onSelect,
  size = "sm",
  disabled = false,
}: {
  icon?: string;
  onSelect: (nextIcon: string) => void;
  size?: "sm" | "lg";
  disabled?: boolean;
}) {
  const [open, setOpen] = React.useState(false);

  return (
    <Popover open={open} onOpenChange={(next) => !disabled && setOpen(next)}>
      <PopoverTrigger
        disabled={disabled}
        onClick={(e) => e.stopPropagation()}
        aria-label={icon ? `Change row icon (${icon})` : "Add row icon"}
        title="Pick row icon"
        className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-brand-purple disabled:cursor-default ${
          size === "lg" ? "size-9 text-2xl" : "size-5 text-xs"
        }`}
      >
        {icon || (
          <PikaIcon
            icon={File02Icon}
            className={
              size === "lg" ? "size-5 text-muted-foreground" : "size-3.5 text-muted-foreground"
            }
            aria-hidden="true"
          />
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-48 p-2" onClick={(e) => e.stopPropagation()}>
        <div className="grid grid-cols-4 gap-1">
          {QUICK_ROW_EMOJIS.map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => {
                onSelect(em);
                setOpen(false);
              }}
              className={`flex h-8 cursor-pointer items-center justify-center rounded-md text-base transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-brand-purple ${
                icon === em ? "bg-brand-purple-soft" : ""
              }`}
            >
              {em}
            </button>
          ))}
        </div>
        {icon && (
          <button
            type="button"
            onClick={() => {
              onSelect("");
              setOpen(false);
            }}
            className="mt-1.5 w-full cursor-pointer rounded-md border border-border py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple"
          >
            Remove icon
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function DbEmptyState({
  hasActiveFilter,
  itemLabel = "row",
  onAddRow,
  onClearFilters,
  className = "",
}: {
  hasActiveFilter?: boolean;
  itemLabel?: string;
  onAddRow?: () => void;
  onClearFilters?: () => void;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-2.5 px-6 py-10 text-center ${className}`}
    >
      <span className="flex size-9 items-center justify-center rounded-lg bg-surface text-muted-foreground">
        <PikaIcon
          icon={hasActiveFilter ? SearchIcon : DatabaseIcon}
          className="size-4"
          aria-hidden="true"
        />
      </span>
      <div className="space-y-1">
        <p className="text-xs font-medium text-foreground">
          {hasActiveFilter ? `No matching ${itemLabel}s` : `No ${itemLabel}s yet`}
        </p>
        <p className="max-w-xs text-[11px] leading-relaxed text-muted-foreground">
          {hasActiveFilter
            ? "Adjust your search or active filters, or add a new entry matching the current view."
            : `Create your first ${itemLabel} to start organizing structured items in this database.`}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
        {hasActiveFilter && onClearFilters && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClearFilters}
            className="h-7 text-xs"
          >
            Clear filters
          </Button>
        )}
        {onAddRow && (
          <Button
            type="button"
            size="sm"
            onClick={onAddRow}
            className="h-7 gap-1 bg-brand-purple px-2.5 text-xs text-brand-purple-foreground hover:bg-brand-purple/90"
          >
            <PikaIcon icon={PlusIcon} className="size-3" aria-hidden="true" />
            <span>New {itemLabel}</span>
          </Button>
        )}
      </div>
    </div>
  );
}

export function DbOptionPill({
  option,
  isStatus = false,
}: {
  option: DbSelectOption;
  isStatus?: boolean;
}) {
  const vars = getNotionColorVars(option.color);
  return (
    <span
      style={{
        backgroundColor: vars.bg,
        color: vars.fg,
      }}
      className="inline-flex max-w-full items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium leading-tight"
    >
      {isStatus &&
        (option.group === "done" ? (
          <CheckGlyph className="size-2.5 shrink-0" />
        ) : (
          <span
            aria-hidden="true"
            style={{ backgroundColor: vars.fg }}
            className="size-1.5 shrink-0 rounded-full opacity-85"
          />
        ))}
      <span className="truncate">{option.name || "Untitled"}</span>
    </span>
  );
}
