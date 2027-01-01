"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { SearchIcon } from "@pikaicons/core-free";

import { Input } from "@/components/ui/input";
import { DbPropTypeIcon } from "@/components/database/cells/cell-primitives";
import { DB_EDITABLE_PROP_TYPES, DB_PROP_LABELS, type DbPropType } from "@/lib/modus-db";

const PROP_TYPE_HINTS: Record<Exclude<DbPropType, "title">, string> = {
  text: "Plain text, notes, or short descriptions",
  number: "Numeric values with currency or % format",
  select: "Single choice from colored tags",
  multi_select: "Multiple colored tags per row",
  status: "To-do, In progress, and Done workflow states",
  date: "Single date, range, or time of day",
  checkbox: "True or false toggle",
  url: "Clickable web link",
  email: "Clickable email address",
  phone: "Clickable phone number link",
  person: "Assign people or collaborators",
  files: "Upload images, attachments, or embed media URLs",
  relation: "Link rows from this or another database",
  rollup: "Aggregate values across linked relation rows",
  formula: "Calculated value using expressions & functions",
  button: "One-click button to update fields or open links",
  unique_id: "Auto-incrementing ID with custom prefix",
  created_time: "Automatic creation timestamp",
  last_edited_time: "Automatic last modified timestamp",
  created_by: "Person who created the row",
  last_edited_by: "Person who last edited the row",
};

export function DbAddPropertyPanel({
  onSelectType,
  autoFocus = true,
  compact = false,
}: {
  onSelectType: (type: DbPropType, name?: string) => void;
  autoFocus?: boolean;
  compact?: boolean;
}) {
  const [name, setName] = React.useState("");
  const [typeSearch, setTypeSearch] = React.useState("");
  const nameId = React.useId();
  const typeSearchId = React.useId();

  const filteredTypes = React.useMemo(() => {
    const q = typeSearch.trim().toLowerCase();
    if (!q) return DB_EDITABLE_PROP_TYPES;
    return DB_EDITABLE_PROP_TYPES.filter(
      (type) =>
        DB_PROP_LABELS[type].toLowerCase().includes(q) ||
        type.toLowerCase().includes(q) ||
        PROP_TYPE_HINTS[type].toLowerCase().includes(q),
    );
  }, [typeSearch]);

  return (
    <div className="flex flex-col gap-3">
      <div className="space-y-1">
        <label htmlFor={nameId} className="text-[11px] font-medium text-muted-foreground">
          Property name (optional)
        </label>
        <Input
          id={nameId}
          autoFocus={autoFocus}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Owner, Budget, Category…"
          className="h-8 text-xs"
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={typeSearchId} className="text-[11px] font-medium text-muted-foreground">
            Choose property type
          </label>
        </div>
        <div className="relative">
          <PikaIcon
            icon={SearchIcon}
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            id={typeSearchId}
            type="search"
            value={typeSearch}
            onChange={(e) => setTypeSearch(e.target.value)}
            placeholder="Search property types…"
            className="h-8 pl-8 text-xs"
          />
        </div>
        <div
          className={`grid gap-1 ${compact ? "max-h-72 grid-cols-1 overflow-y-auto pr-0.5" : "grid-cols-1"}`}
        >
          {filteredTypes.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">
              No matching property types.
            </p>
          ) : (
            filteredTypes.map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => {
                  onSelectType(type, name.trim() || undefined);
                  setName("");
                  setTypeSearch("");
                }}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border/60 bg-surface/40 px-2.5 py-2 text-left transition-colors hover:border-brand-purple/45 hover:bg-brand-purple-soft/50 focus-visible:outline-2 focus-visible:outline-brand-purple"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-card text-muted-foreground shadow-2xs">
                  <DbPropTypeIcon type={type} className="size-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium text-foreground">
                    {DB_PROP_LABELS[type]}
                  </span>
                  {!compact && (
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {PROP_TYPE_HINTS[type]}
                    </span>
                  )}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
