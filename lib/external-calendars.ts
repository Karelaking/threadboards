import { invoke } from "@tauri-apps/api/core";

import { type ExternalCalendarEvent, parseIcalFeed } from "@/lib/ical-parser";
import type { ModusCalendarColor } from "@/lib/modus-calendar";
import { isTauriRuntime } from "@/lib/platform";

export type ExternalCalendarProvider = "google" | "icloud" | "outlook" | "other";

export interface ExternalCalendarSubscription {
  id: string;
  name: string;
  provider: ExternalCalendarProvider;
  url: string;
  color: ModusCalendarColor;
  enabled: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
  eventCount: number;
}

export interface ExternalCalendarSettings {
  autoSync: boolean;
  /** Sync interval in minutes (5, 15, 30, or 60). */
  intervalMinutes: number;
  subscriptions: ExternalCalendarSubscription[];
}

const SETTINGS_KEY = "threadboard.externalCalendars.v1";
const EVENTS_KEY = "threadboard.externalCalendarEvents.v1";
const CHANGE_EVENT = "threadboard:external-calendars-changed";

const DEFAULT_SETTINGS: ExternalCalendarSettings = {
  autoSync: true,
  intervalMinutes: 15,
  subscriptions: [],
};

export function normalizeCalendarFeedUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const converted = trimmed.replace(/^webcals?:\/\//i, "https://");
  try {
    const parsed = new URL(converted);
    if (parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function detectCalendarProvider(url: string): ExternalCalendarProvider {
  const lower = url.toLowerCase();
  if (lower.includes("google.com")) return "google";
  if (lower.includes("icloud.com") || lower.includes("apple.com")) return "icloud";
  if (lower.includes("outlook.") || lower.includes("office365.") || lower.includes("live.com")) {
    return "outlook";
  }
  return "other";
}

export function getProviderLabel(provider: ExternalCalendarProvider): string {
  switch (provider) {
    case "google":
      return "Google Calendar";
    case "icloud":
      return "Apple iCloud";
    case "outlook":
      return "Outlook";
    default:
      return "iCalendar (.ics)";
  }
}

function emitExternalCalendarsChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}

export function subscribeExternalCalendars(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onCustom = () => listener();
  const onStorage = (e: StorageEvent) => {
    if (e.key === SETTINGS_KEY || e.key === EVENTS_KEY) listener();
  };
  window.addEventListener(CHANGE_EVENT, onCustom);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onCustom);
    window.removeEventListener("storage", onStorage);
  };
}

export function loadExternalCalendarSettings(): ExternalCalendarSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<ExternalCalendarSettings>;
    const subscriptions = Array.isArray(parsed.subscriptions)
      ? parsed.subscriptions.filter((s): s is ExternalCalendarSubscription =>
          Boolean(s && typeof s.id === "string" && typeof s.url === "string"),
        )
      : [];
    const interval = Number(parsed.intervalMinutes);
    return {
      autoSync: typeof parsed.autoSync === "boolean" ? parsed.autoSync : true,
      intervalMinutes: [5, 15, 30, 60].includes(interval) ? interval : 15,
      subscriptions,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function saveExternalCalendarSettings(next: ExternalCalendarSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // Non-fatal: storage quota errors never crash the workspace.
  }
  emitExternalCalendarsChanged();
}

function loadCachedEventsMap(): Record<string, ExternalCalendarEvent[]> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(EVENTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ExternalCalendarEvent[]>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveCachedEventsMap(map: Record<string, ExternalCalendarEvent[]>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(EVENTS_KEY, JSON.stringify(map));
  } catch {
    // Non-fatal.
  }
  emitExternalCalendarsChanged();
}

/**
 * Returns all cached read-only external events for enabled calendar subscriptions.
 */
export function getVisibleExternalCalendarEvents(): ExternalCalendarEvent[] {
  const settings = loadExternalCalendarSettings();
  const enabledIds = new Set(settings.subscriptions.filter((s) => s.enabled).map((s) => s.id));
  if (enabledIds.size === 0) return [];
  const map = loadCachedEventsMap();
  const out: ExternalCalendarEvent[] = [];
  for (const id of enabledIds) {
    const list = map[id];
    if (Array.isArray(list)) {
      out.push(...list);
    }
  }
  return out;
}

async function fetchIcalFeedText(url: string): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>("fetch_ical_feed", { url });
  }
  const res = await fetch(`/api/ical-proxy?url=${encodeURIComponent(url)}`, {
    headers: { Accept: "text/calendar, text/plain" },
  });
  if (!res.ok) {
    let message = `Could not reach calendar feed (HTTP ${res.status}).`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody?.error) message = errBody.error;
    } catch {
      // Keep generic message.
    }
    throw new Error(message);
  }
  return res.text();
}

/**
 * Syncs one external calendar subscription. On failure, previously cached events are
 * preserved untouched so users never lose visibility into their schedule.
 */
export async function syncExternalCalendar(
  subscriptionId: string,
): Promise<{ ok: boolean; eventCount: number; error?: string }> {
  const current = loadExternalCalendarSettings();
  const sub = current.subscriptions.find((s) => s.id === subscriptionId);
  if (!sub) return { ok: false, eventCount: 0, error: "Calendar subscription not found." };

  try {
    const icsText = await fetchIcalFeedText(sub.url);
    const { calendarName, events } = parseIcalFeed(icsText, {
      sourceId: sub.id,
      sourceName: sub.name,
      sourceProvider: sub.provider,
      color: sub.color,
    });

    const eventsMap = loadCachedEventsMap();
    eventsMap[sub.id] = events;
    saveCachedEventsMap(eventsMap);

    const latest = loadExternalCalendarSettings();
    const resolvedName = sub.name.trim() || calendarName || getProviderLabel(sub.provider);
    saveExternalCalendarSettings({
      ...latest,
      subscriptions: latest.subscriptions.map((item) =>
        item.id === sub.id
          ? {
              ...item,
              name: resolvedName,
              lastSyncedAt: new Date().toISOString(),
              lastError: null,
              eventCount: events.length,
            }
          : item,
      ),
    });

    return { ok: true, eventCount: events.length };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not sync this calendar right now.";
    const latest = loadExternalCalendarSettings();
    saveExternalCalendarSettings({
      ...latest,
      subscriptions: latest.subscriptions.map((item) =>
        item.id === sub.id ? { ...item, lastError: message } : item,
      ),
    });
    return { ok: false, eventCount: sub.eventCount, error: message };
  }
}

let syncAllInFlight: Promise<void> | null = null;

export function syncAllExternalCalendars(onlyEnabled = true): Promise<void> {
  if (syncAllInFlight) return syncAllInFlight;
  const settings = loadExternalCalendarSettings();
  const targets = settings.subscriptions.filter((s) => (onlyEnabled ? s.enabled : true));
  if (targets.length === 0) return Promise.resolve();

  syncAllInFlight = Promise.allSettled(targets.map((s) => syncExternalCalendar(s.id)))
    .then(() => undefined)
    .finally(() => {
      syncAllInFlight = null;
    });
  return syncAllInFlight;
}

export function addExternalCalendar(input: {
  name: string;
  url: string;
  provider?: ExternalCalendarProvider;
  color?: ModusCalendarColor;
}): ExternalCalendarSubscription {
  const normalizedUrl = normalizeCalendarFeedUrl(input.url);
  if (!normalizedUrl) {
    throw new Error("Enter a valid https:// or webcal:// calendar URL.");
  }
  const provider = input.provider ?? detectCalendarProvider(normalizedUrl);
  const id = `cal_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const subscription: ExternalCalendarSubscription = {
    id,
    name: input.name.trim() || getProviderLabel(provider),
    provider,
    url: normalizedUrl,
    color:
      input.color ?? (provider === "google" ? "blue" : provider === "icloud" ? "orange" : "purple"),
    enabled: true,
    lastSyncedAt: null,
    lastError: null,
    eventCount: 0,
  };

  const current = loadExternalCalendarSettings();
  saveExternalCalendarSettings({
    ...current,
    subscriptions: [...current.subscriptions, subscription],
  });
  return subscription;
}

export function updateExternalCalendar(
  id: string,
  patch: Partial<Pick<ExternalCalendarSubscription, "name" | "color" | "enabled">>,
): void {
  const current = loadExternalCalendarSettings();
  saveExternalCalendarSettings({
    ...current,
    subscriptions: current.subscriptions.map((sub) => (sub.id === id ? { ...sub, ...patch } : sub)),
  });

  if (patch.color || patch.name) {
    const map = loadCachedEventsMap();
    const list = map[id];
    if (Array.isArray(list)) {
      map[id] = list.map((ev) => ({
        ...ev,
        ...(patch.color ? { color: patch.color } : {}),
        ...(patch.name ? { sourceName: patch.name } : {}),
      }));
      saveCachedEventsMap(map);
    }
  }
}

export function removeExternalCalendar(id: string): void {
  const current = loadExternalCalendarSettings();
  saveExternalCalendarSettings({
    ...current,
    subscriptions: current.subscriptions.filter((sub) => sub.id !== id),
  });
  const map = loadCachedEventsMap();
  if (id in map) {
    delete map[id];
    saveCachedEventsMap(map);
  }
}

export function updateExternalCalendarSyncPrefs(
  patch: Partial<Pick<ExternalCalendarSettings, "autoSync" | "intervalMinutes">>,
): void {
  const current = loadExternalCalendarSettings();
  saveExternalCalendarSettings({ ...current, ...patch });
}
