"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  formatObsidianDate,
  OBSIDIAN_DATE_FORMATS,
  OBSIDIAN_NATURAL_DATES,
  OBSIDIAN_REMINDER_FORMATS,
  resolveObsidianDate,
} from "@/lib/modus-date-formats";

interface ObsidianDatePickerDialogProps {
  open: boolean;
  /** Epoch ms captured when the dialog was opened, so previews stay stable while typing. */
  nowMs: number;
  onOpenChange: (open: boolean) => void;
  onInsert: (text: string) => void;
}

function formatResolvedInsert(text: string, now: Date): string | null {
  const resolved = resolveObsidianDate(text, now);
  if (!resolved) return null;
  const trimmed = text.trim();
  const asReminder = trimmed.startsWith("@") || resolved.remainder.length > 0;
  if (asReminder) {
    const time = resolved.hasTime
      ? resolved.isoDateTime.slice(11)
      : trimmed.startsWith("@")
        ? "09:00"
        : "";
    const parts = [`@${resolved.isoDate}`, time, resolved.remainder].filter(Boolean);
    return `${parts.join(" ")} `;
  }
  return `${resolved.isoDate}${resolved.hasTime ? `T${resolved.isoDateTime.slice(11)}` : ""} `;
}

export function ObsidianDatePickerDialog({
  open,
  nowMs,
  onOpenChange,
  onInsert,
}: ObsidianDatePickerDialogProps) {
  const [tab, setTab] = React.useState("format");
  const [formatExpression, setFormatExpression] = React.useState("YYYY-MM-DD");
  const [naturalExpression, setNaturalExpression] = React.useState("tomorrow");

  const now = React.useMemo(() => new Date(nowMs), [nowMs]);

  const formatPreview = React.useMemo(
    () => (formatExpression.trim() ? formatObsidianDate(now, formatExpression.trim()) : ""),
    [formatExpression, now],
  );

  const naturalPreview = React.useMemo(
    () => formatResolvedInsert(naturalExpression, now),
    [naturalExpression, now],
  );

  const insert = (text: string) => {
    if (!text) return;
    onInsert(text);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100%-1.5rem)] max-w-lg flex-col gap-0 overflow-hidden p-0 sm:max-h-[85dvh]">
        <DialogHeader className="border-b border-border px-4 py-3 text-left">
          <DialogTitle className="leading-snug">Date or reminder</DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Obsidian date formats, natural dates, and reminder lines. Pick a preset or type your own
            format / expression.
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={tab}
          onValueChange={(next) => {
            if (next === "format" || next === "natural" || next === "reminder") setTab(next);
          }}
          className="flex min-h-0 flex-1 flex-col gap-0"
        >
          <div className="border-b border-border px-4 py-2.5">
            <TabsList className="w-full">
              <TabsTrigger value="format" className="flex-1 text-xs">
                Date formats
              </TabsTrigger>
              <TabsTrigger value="natural" className="flex-1 text-xs">
                Natural dates
              </TabsTrigger>
              <TabsTrigger value="reminder" className="flex-1 text-xs">
                Reminders
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent
            value="format"
            className="modus-bn-slash-list mt-0 min-h-0 flex-1 overflow-y-auto px-4 py-3"
          >
            <div className="mb-3 flex flex-col gap-1.5">
              <label
                htmlFor="obsidian-date-format"
                className="text-[11px] font-medium text-muted-foreground"
              >
                Custom Moment / Obsidian format
              </label>
              <div className="flex items-center gap-2">
                <Input
                  id="obsidian-date-format"
                  value={formatExpression}
                  onChange={(e) => setFormatExpression(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && formatPreview) insert(`${formatPreview} `);
                  }}
                  placeholder="YYYY-MM-DD dddd"
                  className="font-mono text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={!formatPreview}
                  onClick={() => insert(`${formatPreview} `)}
                >
                  Insert
                </Button>
              </div>
              {formatPreview && (
                <p className="text-xs text-muted-foreground">
                  Preview: <span className="font-medium text-foreground">{formatPreview}</span>
                </p>
              )}
            </div>

            <div className="flex flex-col gap-0.5">
              {OBSIDIAN_DATE_FORMATS.map((preset) => {
                const preview = formatObsidianDate(now, preset.format);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => insert(`${preview} `)}
                    className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-accent/70 focus-visible:outline-2 focus-visible:outline-brand-purple"
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-medium text-foreground">
                        {preset.label}
                      </span>
                      <span className="truncate font-mono text-[11px] text-muted-foreground">
                        {preset.format}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-foreground/80">{preview}</span>
                  </button>
                );
              })}
            </div>
          </TabsContent>

          <TabsContent
            value="natural"
            className="modus-bn-slash-list mt-0 min-h-0 flex-1 overflow-y-auto px-4 py-3"
          >
            <div className="mb-3 flex flex-col gap-1.5">
              <label
                htmlFor="obsidian-natural-date"
                className="text-[11px] font-medium text-muted-foreground"
              >
                Natural date or reminder expression
              </label>
              <div className="flex items-center gap-2">
                <Input
                  id="obsidian-natural-date"
                  value={naturalExpression}
                  onChange={(e) => setNaturalExpression(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && naturalPreview) insert(naturalPreview);
                  }}
                  placeholder="@tomorrow 9am Pay rent, eow, in 3 days"
                  className="text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={!naturalPreview}
                  onClick={() => naturalPreview && insert(naturalPreview)}
                >
                  Insert
                </Button>
              </div>
              {naturalPreview ? (
                <p className="text-xs text-muted-foreground">
                  Preview:{" "}
                  <span className="font-medium text-foreground">{naturalPreview.trim()}</span>
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Try <code>today</code>, <code>in 3 days</code>, <code>next friday 18:00</code>,{" "}
                  <code>@2027-01-05 9am Call mom</code>.
                </p>
              )}
            </div>

            <div className="flex flex-col gap-0.5">
              {OBSIDIAN_NATURAL_DATES.map((preset) => {
                const preview = formatResolvedInsert(preset.expression, now);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={!preview}
                    onClick={() => preview && insert(preview)}
                    className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-accent/70 focus-visible:outline-2 focus-visible:outline-brand-purple disabled:opacity-50"
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-medium text-foreground">
                        {preset.label}
                      </span>
                      <span className="truncate font-mono text-[11px] text-muted-foreground">
                        {preset.expression}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-foreground/80">
                      {preview?.trim() ?? ""}
                    </span>
                  </button>
                );
              })}
            </div>
          </TabsContent>

          <TabsContent
            value="reminder"
            className="modus-bn-slash-list mt-0 min-h-0 flex-1 overflow-y-auto px-4 py-3"
          >
            <p className="mb-2.5 text-[11px] leading-relaxed text-muted-foreground">
              Reminder plugin <code>@YYYY-MM-DD HH:mm</code> lines and Tasks plugin emoji dates.
            </p>
            <div className="flex flex-col gap-0.5">
              {OBSIDIAN_REMINDER_FORMATS.map((preset) => {
                const preview = preset.build(now).trim();
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => insert(preset.build(now))}
                    className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-accent/70 focus-visible:outline-2 focus-visible:outline-brand-purple"
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-medium text-foreground">
                        {preset.label}
                      </span>
                      <span className="truncate font-mono text-[11px] text-muted-foreground">
                        {preset.hint.trim()}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-foreground/80">{preview}</span>
                  </button>
                );
              })}
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
