"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  AlertCircleIcon,
  CalendarIcon,
  CheckTickCircleIcon,
  ChevronDownIcon,
  DeleteDustbin01Icon,
  PlusIcon,
  RefreshIcon,
} from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import {
  addExternalCalendar,
  detectCalendarProvider,
  type ExternalCalendarProvider,
  type ExternalCalendarSettings,
  getProviderLabel,
  loadExternalCalendarSettings,
  normalizeCalendarFeedUrl,
  removeExternalCalendar,
  subscribeExternalCalendars,
  syncAllExternalCalendars,
  syncExternalCalendar,
  updateExternalCalendar,
  updateExternalCalendarSyncPrefs,
} from "@/lib/external-calendars";
import {
  getCalendarColorTokens,
  MODUS_CALENDAR_COLOR_OPTIONS,
  type ModusCalendarColor,
} from "@/lib/modus-calendar";
import { cn } from "cn";

const PROVIDER_OPTIONS: Array<{
  id: ExternalCalendarProvider;
  label: string;
  defaultColor: ModusCalendarColor;
}> = [
  { id: "google", label: "Google Calendar", defaultColor: "blue" },
  { id: "icloud", label: "Apple iCloud / iPhone", defaultColor: "orange" },
  { id: "outlook", label: "Outlook", defaultColor: "purple" },
  { id: "other", label: "Other .ics link", defaultColor: "green" },
];

const INTERVAL_OPTIONS = [
  { value: 5, label: "Every 5 min" },
  { value: 15, label: "Every 15 min" },
  { value: 30, label: "Every 30 min" },
  { value: 60, label: "Every hour" },
];

function formatRelativeSync(iso: string | null): string {
  if (!iso) return "Not synced yet";
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return "Just now";
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function SettingsCalendarsPanel() {
  const [settings, setSettings] = React.useState<ExternalCalendarSettings>(() =>
    loadExternalCalendarSettings(),
  );
  const [provider, setProvider] = React.useState<ExternalCalendarProvider>("google");
  const [nameInput, setNameInput] = React.useState("");
  const [urlInput, setUrlInput] = React.useState("");
  const [colorInput, setColorInput] = React.useState<ModusCalendarColor>("blue");
  const [formError, setFormError] = React.useState<string | null>(null);
  const [connecting, setConnecting] = React.useState(false);
  const [syncingIds, setSyncingIds] = React.useState<Record<string, boolean>>({});
  const [syncingAll, setSyncingAll] = React.useState(false);
  const [guideOpen, setGuideOpen] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);

  React.useEffect(() => {
    return subscribeExternalCalendars(() => {
      setSettings(loadExternalCalendarSettings());
    });
  }, []);

  const handleSelectProvider = (next: ExternalCalendarProvider) => {
    setProvider(next);
    const preset = PROVIDER_OPTIONS.find((p) => p.id === next);
    if (preset) setColorInput(preset.defaultColor);
  };

  const handleUrlChange = (val: string) => {
    setUrlInput(val);
    setFormError(null);
    const detected = detectCalendarProvider(val);
    if (detected !== "other") {
      setProvider(detected);
      const preset = PROVIDER_OPTIONS.find((p) => p.id === detected);
      if (preset) setColorInput(preset.defaultColor);
    }
  };

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setNotice(null);

    const normalized = normalizeCalendarFeedUrl(urlInput);
    if (!normalized) {
      setFormError("Paste a valid https:// or webcal:// secret .ics calendar link.");
      return;
    }

    setConnecting(true);
    try {
      const sub = addExternalCalendar({
        name: nameInput.trim(),
        url: normalized,
        provider,
        color: colorInput,
      });
      setNameInput("");
      setUrlInput("");

      setSyncingIds((prev) => ({ ...prev, [sub.id]: true }));
      const result = await syncExternalCalendar(sub.id);
      if (result.ok) {
        setNotice(`Connected ${sub.name} — synced ${result.eventCount} events.`);
      } else {
        setFormError(
          result.error ?? "Calendar added, but initial sync failed. You can retry below.",
        );
      }
      setSyncingIds((prev) => ({ ...prev, [sub.id]: false }));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not add this calendar.");
    } finally {
      setConnecting(false);
    }
  };

  const handleSyncOne = async (id: string) => {
    setSyncingIds((prev) => ({ ...prev, [id]: true }));
    await syncExternalCalendar(id);
    setSyncingIds((prev) => ({ ...prev, [id]: false }));
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    await syncAllExternalCalendars(false);
    setSyncingAll(false);
  };

  const totalEvents = settings.subscriptions.reduce(
    (sum, s) => (s.enabled ? sum + s.eventCount : sum),
    0,
  );

  return (
    <div className="space-y-6">
      {/* Global Auto-Sync Controls */}
      <div className="divide-y divide-border/70 border-y border-border/70">
        <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <Label htmlFor="ext-cal-autosync" className="text-[13px] font-medium text-foreground">
              Automatic background sync
            </Label>
            <p className="text-xs text-muted-foreground">
              Read-only external events refresh automatically and appear in every calendar block
              without modifying your Markdown notes.
            </p>
          </div>
          <div className="flex w-full shrink-0 items-center justify-between gap-3 sm:w-auto sm:justify-start">
            <NativeSelect
              aria-label="Sync interval"
              value={String(settings.intervalMinutes)}
              disabled={!settings.autoSync}
              onChange={(e) =>
                updateExternalCalendarSyncPrefs({ intervalMinutes: Number(e.target.value) })
              }
              className="h-9 min-w-0 flex-1 text-xs sm:h-8 sm:w-36 sm:flex-none"
            >
              {INTERVAL_OPTIONS.map((opt) => (
                <NativeSelectOption key={opt.value} value={String(opt.value)}>
                  {opt.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <Switch
              id="ext-cal-autosync"
              checked={settings.autoSync}
              onCheckedChange={(checked) => updateExternalCalendarSyncPrefs({ autoSync: checked })}
            />
          </div>
        </div>
      </div>

      {/* Add External Calendar Form */}
      <form
        onSubmit={(e) => void handleConnect(e)}
        className="space-y-4 rounded-xl border border-border bg-surface/40 p-3.5 sm:p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[13px] font-semibold text-foreground">Connect a calendar</h3>
            <p className="text-xs text-muted-foreground">
              Subscribe once with a secret `.ics` or `webcal://` address. Sync stays on this device.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setGuideOpen((prev) => !prev)}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple pointer-coarse:min-h-10"
          >
            <span>Where do I find my link?</span>
            <PikaIcon
              icon={ChevronDownIcon}
              className={cn(
                "size-3.5 transition-transform duration-150 motion-reduce:transition-none",
                guideOpen && "rotate-180",
              )}
              aria-hidden="true"
            />
          </button>
        </div>

        {guideOpen && (
          <div className="grid gap-3 rounded-lg border border-border/80 bg-card p-3.5 text-xs text-muted-foreground sm:grid-cols-2">
            <div className="space-y-1.5">
              <p className="font-medium text-foreground">Google Calendar</p>
              <ol className="list-decimal space-y-1 pl-4 leading-relaxed">
                <li>Open Google Calendar on the web and click Settings.</li>
                <li>Select your calendar under &ldquo;Settings for my calendars&rdquo;.</li>
                <li>
                  Scroll to Integrate calendar and copy &ldquo;Secret address in iCal format&rdquo;.
                </li>
              </ol>
            </div>
            <div className="space-y-1.5">
              <p className="font-medium text-foreground">Apple iPhone / iCloud Calendar</p>
              <ol className="list-decimal space-y-1 pl-4 leading-relaxed">
                <li>Open iCloud.com Calendar (or the Calendar app on Mac/iPhone).</li>
                <li>Tap the share icon next to your calendar and enable Public Calendar.</li>
                <li>Copy the `webcal://` link and paste it below.</li>
              </ol>
            </div>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="ext-cal-provider" className="text-xs font-medium text-foreground">
              Provider
            </Label>
            <NativeSelect
              id="ext-cal-provider"
              value={provider}
              onChange={(e) => handleSelectProvider(e.target.value as ExternalCalendarProvider)}
              className="h-9 text-xs"
            >
              {PROVIDER_OPTIONS.map((opt) => (
                <NativeSelectOption key={opt.id} value={opt.id}>
                  {opt.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ext-cal-name" className="text-xs font-medium text-foreground">
              Label (optional)
            </Label>
            <Input
              id="ext-cal-name"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="e.g. Work, Personal, Family"
              className="h-9 text-xs"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="ext-cal-url" className="text-xs font-medium text-foreground">
            Secret `.ics` or `webcal://` address
          </Label>
          <Input
            id="ext-cal-url"
            type="url"
            required
            value={urlInput}
            onChange={(e) => handleUrlChange(e.target.value)}
            placeholder="https://calendar.google.com/calendar/ical/.../basic.ics"
            className="h-9 font-mono text-xs"
          />
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div
            className="flex flex-wrap items-center gap-2 sm:gap-1.5"
            role="radiogroup"
            aria-label="Calendar color"
          >
            {MODUS_CALENDAR_COLOR_OPTIONS.map((opt) => {
              const selected = colorInput === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={opt.label}
                  onClick={() => setColorInput(opt.value)}
                  className={cn(
                    "flex size-6 cursor-pointer items-center justify-center rounded-full border transition-transform focus-visible:outline-2 focus-visible:outline-brand-purple pointer-coarse:size-8",
                    selected ? "scale-110 border-foreground" : "border-transparent hover:scale-105",
                  )}
                >
                  <span
                    className="size-3.5 rounded-full"
                    style={{ backgroundColor: opt.dot }}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>

          <Button
            type="submit"
            size="sm"
            disabled={connecting}
            className="h-9 w-full gap-1.5 rounded-lg bg-brand-purple px-3.5 text-xs font-medium text-brand-purple-foreground hover:bg-brand-purple/90 sm:h-8 sm:w-auto pointer-coarse:min-h-10"
          >
            <PikaIcon
              icon={connecting ? RefreshIcon : PlusIcon}
              className={cn("size-3.5", connecting && "animate-spin motion-reduce:animate-none")}
              aria-hidden="true"
            />
            <span>{connecting ? "Connecting…" : "Connect & sync"}</span>
          </Button>
        </div>

        {formError && (
          <p role="alert" className="flex items-start gap-1.5 text-xs text-destructive">
            <PikaIcon
              icon={AlertCircleIcon}
              className="mt-0.5 size-3.5 shrink-0"
              aria-hidden="true"
            />
            <span>{formError}</span>
          </p>
        )}
        {notice && !formError && (
          <p role="status" className="flex items-center gap-1.5 text-xs text-success">
            <PikaIcon icon={CheckTickCircleIcon} className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </p>
        )}
      </form>

      {/* Connected Calendars List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-[13px] font-semibold text-foreground">Connected calendars</h3>
            <span className="rounded-md bg-surface px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
              {settings.subscriptions.length} · {totalEvents} events
            </span>
          </div>
          {settings.subscriptions.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={syncingAll}
              onClick={() => void handleSyncAll()}
              className="h-7 gap-1.5 text-[11px] pointer-coarse:min-h-10"
            >
              <PikaIcon
                icon={RefreshIcon}
                className={cn("size-3", syncingAll && "animate-spin motion-reduce:animate-none")}
                aria-hidden="true"
              />
              <span>{syncingAll ? "Syncing…" : "Sync all"}</span>
            </Button>
          )}
        </div>

        {settings.subscriptions.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border py-8 text-center">
            <PikaIcon
              icon={CalendarIcon}
              className="size-5 text-muted-foreground"
              aria-hidden="true"
            />
            <p className="text-xs font-medium text-foreground">No external calendars connected</p>
            <p className="max-w-xs text-[11px] text-muted-foreground">
              Add a Google Calendar, Apple iCloud, or Outlook `.ics` link above to see all your
              events inside Threadboard automatically.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border/70 rounded-xl border border-border bg-card">
            {settings.subscriptions.map((sub) => {
              const palette = getCalendarColorTokens(sub.color);
              const isSyncing = Boolean(syncingIds[sub.id]) || syncingAll;
              return (
                <div
                  key={sub.id}
                  className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <span
                      className="mt-1.5 size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: palette.dot }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-[13px] font-medium text-foreground">
                          {sub.name}
                        </p>
                        <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted-foreground">
                          {getProviderLabel(sub.provider)}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground tabular-nums">
                        {sub.eventCount} {sub.eventCount === 1 ? "event" : "events"} ·{" "}
                        {formatRelativeSync(sub.lastSyncedAt)}
                      </p>
                      {sub.lastError && (
                        <p className="flex items-start gap-1 pt-0.5 text-[11px] text-destructive">
                          <PikaIcon
                            icon={AlertCircleIcon}
                            className="mt-0.5 size-3 shrink-0"
                            aria-hidden="true"
                          />
                          <span>{sub.lastError}</span>
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={isSyncing}
                      aria-label={`Sync ${sub.name}`}
                      onClick={() => void handleSyncOne(sub.id)}
                      className="text-muted-foreground hover:text-foreground pointer-coarse:min-h-10 pointer-coarse:min-w-10"
                    >
                      <PikaIcon
                        icon={RefreshIcon}
                        className={cn(
                          "size-3.5",
                          isSyncing && "animate-spin motion-reduce:animate-none",
                        )}
                        aria-hidden="true"
                      />
                    </Button>
                    <Switch
                      aria-label={`Show ${sub.name} events`}
                      checked={sub.enabled}
                      onCheckedChange={(checked) =>
                        updateExternalCalendar(sub.id, { enabled: checked })
                      }
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${sub.name}`}
                      onClick={() => removeExternalCalendar(sub.id)}
                      className="text-muted-foreground hover:text-destructive pointer-coarse:min-h-10 pointer-coarse:min-w-10"
                    >
                      <PikaIcon
                        icon={DeleteDustbin01Icon}
                        className="size-3.5"
                        aria-hidden="true"
                      />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
