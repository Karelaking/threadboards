"use client";

import * as React from "react";
import { useTheme } from "next-themes";
import { PikaIcon } from "@pikaicons/react";
import {
  ArrowLeftIcon,
  CalendarIcon,
  FolderIcon,
  LaptopIcon,
  PencilEditIcon,
  RefreshIcon,
  Settings01Icon,
} from "@pikaicons/core-free";

import { SettingsCalendarsPanel } from "@/components/workspace/settings-calendars-panel";
import { SettingsDeviceSyncPanel } from "@/components/workspace/settings-device-sync-panel";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SettingsUpdatesPanel } from "@/components/workspace/settings-updates-panel";
import { type UpdateStatus } from "@/lib/auto-updater";
import {
  CONFIG_DISPLAY_PATH,
  getAbsoluteVaultPath,
  isOriginStoragePersisted,
  type ModusGlobalConfig,
  type ModusVaultConfig,
  requestOriginStoragePersistence,
  resetConfigOverrides,
  resetOnboardingState,
  resolveEffectiveSettings,
  restoreFactoryDefaults,
  saveCurrentAsVaultDefaults,
  updateConfigOverrides,
  updateGlobalConfig,
  updateVaultPathLabel,
  type VaultConnectionState,
  type VaultEditorSettings,
} from "@/lib/modus-vault";
import { cn } from "cn";

export type SettingsSectionId = "vault" | "editor" | "calendars" | "sync" | "general" | "updates";

interface VaultSettingsViewProps {
  config: ModusVaultConfig;
  globalConfig: ModusGlobalConfig;
  vaultState: VaultConnectionState;
  initialSection?: SettingsSectionId;
  onBack: () => void;
  onConfigUpdated: (next: ModusVaultConfig) => void;
  onGlobalConfigUpdated: (next: ModusGlobalConfig) => void;
  onSyncDisk: () => void;
  onOpenOnboarding: () => void;
  p2pConnectedCount?: number;
  lanSyncRoot?: string | null;
  onOpenDeviceSync?: () => void;
  updateStatus?: UpdateStatus;
  onCheckForUpdates?: () => void;
  onRestartAndUpdate?: () => void;
}

const SETTINGS_SECTIONS: ReadonlyArray<{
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

function SettingRow({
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

function SegmentedControl<T extends string | number>({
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
export function VaultSettingsView({
  config,
  globalConfig,
  vaultState,
  initialSection = "vault",
  onBack,
  onConfigUpdated,
  onGlobalConfigUpdated,
  onSyncDisk,
  onOpenOnboarding,
  p2pConnectedCount = 0,
  lanSyncRoot = null,
  onOpenDeviceSync,
  updateStatus,
  onCheckForUpdates,
  onRestartAndUpdate,
}: VaultSettingsViewProps) {
  const { setTheme } = useTheme();
  const effective = resolveEffectiveSettings(config);
  const [section, setSection] = React.useState<SettingsSectionId>(initialSection);
  const [nameDraft, setNameDraft] = React.useState<string | null>(null);
  const [pathDraft, setPathDraft] = React.useState<string | null>(null);
  const [isSubmitting, setSubmitting] = React.useState(false);
  const [originPersisted, setOriginPersisted] = React.useState<boolean | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);

  const resolvedNameDraft = nameDraft ?? config.vaultName;
  const resolvedPathDraft = pathDraft ?? config.vaultPath;
  const activeMeta = SETTINGS_SECTIONS.find((item) => item.id === section) ?? SETTINGS_SECTIONS[0];
  const overrideCount = Object.keys(config.overrides).length;
  const hasUpdateDot = updateStatus?.phase === "ready" || updateStatus?.phase === "available";
  const identityDirty =
    resolvedPathDraft.trim() !== config.vaultPath || resolvedNameDraft.trim() !== config.vaultName;

  React.useEffect(() => {
    let cancelled = false;
    void isOriginStoragePersisted().then((persisted) => {
      if (!cancelled) setOriginPersisted(persisted);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const applyGlobalPatch = (patch: Partial<ModusGlobalConfig>, message?: string) => {
    const next = updateGlobalConfig(patch);
    onGlobalConfigUpdated(next);
    setError(null);
    if (message) setStatusMessage(message);
  };

  const applyOverride = async <K extends keyof VaultEditorSettings>(
    key: K,
    value: VaultEditorSettings[K],
    message?: string,
  ) => {
    setSubmitting(true);
    setError(null);
    setStatusMessage(null);
    try {
      const next = await updateConfigOverrides({ [key]: value });
      if (key === "theme") {
        setTheme(value as VaultEditorSettings["theme"]);
      }
      onConfigUpdated(next);
      if (message) setStatusMessage(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSavePath = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = resolvedNameDraft.trim();
    const cleanPath = resolvedPathDraft.trim();
    if (!cleanPath && !cleanName) return;
    if (!identityDirty) return;
    setSubmitting(true);
    setError(null);
    setStatusMessage(null);
    try {
      const next = await updateVaultPathLabel(cleanPath || config.vaultPath, cleanName);
      onConfigUpdated(next);
      setNameDraft(null);
      setPathDraft(null);
      setStatusMessage(`Updated vault identity in ${CONFIG_DISPLAY_PATH}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update vault metadata.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveAsDefaults = async () => {
    setSubmitting(true);
    setError(null);
    setStatusMessage(null);
    try {
      const next = await saveCurrentAsVaultDefaults();
      onConfigUpdated(next);
      setStatusMessage("Saved current settings as vault defaults.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save vault defaults.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = async () => {
    setSubmitting(true);
    setError(null);
    setStatusMessage(null);
    try {
      const next = await resetConfigOverrides();
      setTheme(next.defaults.theme);
      onConfigUpdated(next);
      setStatusMessage("Reverted overrides to vault defaults.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reset vault settings.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestoreFactory = async () => {
    setSubmitting(true);
    setError(null);
    setStatusMessage(null);
    try {
      const next = await restoreFactoryDefaults();
      setTheme(next.defaults.theme);
      onConfigUpdated(next);
      setStatusMessage("Restored Threadboard factory defaults.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to restore factory defaults.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnableOriginPersistence = async () => {
    setSubmitting(true);
    setError(null);
    setStatusMessage(null);
    try {
      const granted = await requestOriginStoragePersistence();
      setOriginPersisted(granted);
      setStatusMessage(
        granted
          ? "Origin storage persistence enabled."
          : "Browser declined automatic storage persistence; IndexedDB cache remains active.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl min-w-0 flex-col gap-5 px-4 py-4 sm:gap-6 sm:px-8 sm:py-7">
      {/* Minimal header — single title level, zero duplicate breadcrumbs */}
      <header className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onBack}
            className="h-9 gap-1.5 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground sm:h-8 pointer-coarse:min-h-10"
          >
            <PikaIcon icon={ArrowLeftIcon} className="size-3.5" aria-hidden="true" />
            <span>Back</span>
          </Button>
          <span className="h-4 w-px shrink-0 bg-border" aria-hidden="true" />
          <h1 className="truncate font-heading text-lg font-semibold tracking-[-0.02em] text-foreground">
            Settings
          </h1>
          <span className="hidden truncate rounded-md bg-surface px-2 py-0.5 text-[11px] font-medium text-muted-foreground sm:inline-flex">
            {config.vaultName}
          </span>
        </div>

        {(error || statusMessage) && (
          <div className="min-h-5 shrink-0 text-left text-xs sm:text-right">
            {error ? (
              <span role="alert" className="wrap-break-word text-destructive">
                {error}
              </span>
            ) : (
              <output className="wrap-break-word text-brand-purple">{statusMessage}</output>
            )}
          </div>
        )}
      </header>

      <div className="flex min-w-0 flex-col gap-5 md:flex-row md:items-start md:gap-8">
        {/* Category navigation rail — edge-to-edge snap strip on mobile, sticky vertical rail on md+ */}
        <nav
          aria-label="Settings categories"
          className="-mx-4 flex snap-x snap-mandatory gap-1 overflow-x-auto scroll-px-4 border-b border-border/70 px-4 pb-3 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:sticky md:top-6 md:mx-0 md:w-52 md:shrink-0 md:flex-col md:overflow-visible md:border-b-0 md:px-0 md:pb-0"
        >
          {SETTINGS_SECTIONS.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => {
                  setSection(item.id);
                  setError(null);
                  setStatusMessage(null);
                }}
                className={cn(
                  "flex h-9 shrink-0 snap-start cursor-pointer items-center gap-2 rounded-lg px-3 text-left text-[13px] whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple motion-reduce:transition-none md:w-full md:gap-2.5 md:px-2.5 pointer-coarse:min-h-10",
                  active
                    ? "bg-surface font-medium text-foreground"
                    : "text-muted-foreground hover:bg-surface/55 hover:text-foreground",
                )}
              >
                <PikaIcon
                  icon={item.icon}
                  className={cn("size-4 shrink-0", active && "text-brand-purple")}
                  aria-hidden="true"
                />
                <span className="flex-1 truncate">{item.label}</span>
                {item.id === "sync" && p2pConnectedCount > 0 && (
                  <span
                    className="size-1.5 shrink-0 rounded-full bg-brand-purple"
                    aria-label={`${p2pConnectedCount} device${p2pConnectedCount === 1 ? "" : "s"} connected`}
                  />
                )}
                {item.id === "updates" && hasUpdateDot && (
                  <span
                    className="size-1.5 shrink-0 rounded-full bg-brand-purple"
                    aria-label="Update available"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Active category — calm hairline-divided rows (no card soup) */}
        <section
          aria-labelledby={`settings-heading-${section}`}
          className="flex min-w-0 flex-1 flex-col"
        >
          <div className="border-b border-border/70 pb-3.5">
            <h2
              id={`settings-heading-${section}`}
              className="font-heading text-base font-semibold tracking-[-0.015em] text-foreground"
            >
              {activeMeta.label}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {activeMeta.description}
            </p>
          </div>

          {section === "vault" && (
            <div className="flex flex-col divide-y divide-border/70">
              {/* Vault identity form with visible labels */}
              <form
                onSubmit={handleSavePath}
                aria-busy={isSubmitting}
                className="flex flex-col gap-3 py-5"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <Label
                      htmlFor="settings-vault-name"
                      className="text-xs font-medium text-foreground"
                    >
                      Vault name
                    </Label>
                    <Input
                      id="settings-vault-name"
                      name="vaultName"
                      required
                      minLength={1}
                      value={resolvedNameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      placeholder="My vault"
                      className="h-9 bg-background text-xs"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label
                      htmlFor="settings-vault-path"
                      className="text-xs font-medium text-foreground"
                    >
                      Location label
                    </Label>
                    <Input
                      id="settings-vault-path"
                      name="vaultPathLabel"
                      required
                      minLength={1}
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={resolvedPathDraft}
                      onChange={(e) => setPathDraft(e.target.value)}
                      placeholder="local://Vault"
                      className="h-9 bg-background font-mono text-xs"
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-2.5 pt-0.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <span className="text-[11px] text-muted-foreground">
                    Saved in <code className="font-mono">{CONFIG_DISPLAY_PATH}</code> inside this
                    vault.
                  </span>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={isSubmitting || !identityDirty}
                    className={cn(
                      "h-9 w-full rounded-lg px-3.5 text-xs sm:h-8 sm:w-auto pointer-coarse:min-h-10",
                      identityDirty &&
                        "bg-brand-purple text-brand-purple-foreground hover:bg-brand-purple/90",
                    )}
                    variant={identityDirty ? "default" : "outline"}
                  >
                    {isSubmitting ? "Saving…" : "Save identity"}
                  </Button>
                </div>
              </form>

              <SettingRow
                label="Theme"
                description="Choose light, dark, or match your system appearance."
                control={
                  <SegmentedControl
                    legend="Theme"
                    value={effective.theme}
                    onChange={(next) => void applyOverride("theme", next)}
                    options={[
                      { value: "system", label: "System" },
                      { value: "light", label: "Light" },
                      { value: "dark", label: "Dark" },
                    ]}
                  />
                }
              />

              <SettingRow
                label="Page width"
                description="Comfortable reading measure or edge-to-edge wide canvas for notes."
                control={
                  <SegmentedControl
                    legend="Page width"
                    value={effective.editorWidth}
                    onChange={(next) => void applyOverride("editorWidth", next)}
                    options={[
                      { value: "readable", label: "Readable" },
                      { value: "wide", label: "Wide" },
                    ]}
                  />
                }
              />

              <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-col gap-0.5">
                  <span className="text-[13px] font-medium text-foreground">
                    Defaults &amp; overrides
                  </span>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {overrideCount > 0
                      ? `${overrideCount} active ${overrideCount === 1 ? "override" : "overrides"} on this vault.`
                      : "Matches this vault's saved defaults."}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isSubmitting}
                    onClick={() => void handleSaveAsDefaults()}
                    className="h-9 text-xs sm:h-8 pointer-coarse:min-h-10"
                  >
                    Save as defaults
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isSubmitting || overrideCount === 0}
                    onClick={() => void handleReset()}
                    className="h-9 text-xs sm:h-8 pointer-coarse:min-h-10"
                  >
                    Revert overrides
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={isSubmitting}
                    onClick={() => void handleRestoreFactory()}
                    className="col-span-2 h-9 text-xs text-muted-foreground hover:text-foreground sm:col-span-1 sm:h-8 pointer-coarse:min-h-10"
                  >
                    Factory reset
                  </Button>
                </div>
              </div>
            </div>
          )}

          {section === "editor" && (
            <div className="flex flex-col divide-y divide-border/70">
              <SettingRow
                htmlFor="settings-show-line-numbers"
                label="Show line numbers"
                description="Displays a subtle monospace gutter in both the block editor and Markdown source view."
                control={
                  <Switch
                    id="settings-show-line-numbers"
                    checked={effective.showLineNumbers}
                    onCheckedChange={(checked) =>
                      void applyOverride(
                        "showLineNumbers",
                        checked,
                        checked ? "Line numbers enabled." : "Line numbers hidden.",
                      )
                    }
                  />
                }
              />

              <SettingRow
                htmlFor="settings-auto-pair-brackets"
                label="Auto-pair brackets & quotes"
                description="Automatically closes (), [], {}, &quot;&quot;, '', and backticks, wraps selections, and skips over closing characters."
                control={
                  <Switch
                    id="settings-auto-pair-brackets"
                    checked={effective.autoPairBrackets}
                    onCheckedChange={(checked) =>
                      void applyOverride(
                        "autoPairBrackets",
                        checked,
                        checked ? "Auto-pairing enabled." : "Auto-pairing disabled.",
                      )
                    }
                  />
                }
              />

              <SettingRow
                htmlFor="settings-show-outline"
                label="Outline panel"
                description="Show headings navigation and the right-edge block tracker rail."
                control={
                  <Switch
                    id="settings-show-outline"
                    checked={effective.showOutline}
                    onCheckedChange={(checked) => void applyOverride("showOutline", checked)}
                  />
                }
              />

              <SettingRow
                htmlFor="settings-show-word-count"
                label="Word count & stats"
                description="Display live word counts and reading info in the editor toolbar."
                control={
                  <Switch
                    id="settings-show-word-count"
                    checked={effective.showWordCount}
                    onCheckedChange={(checked) => void applyOverride("showWordCount", checked)}
                  />
                }
              />

              <SettingRow
                label="Font family"
                description="Default typeface for new and unstyled notes in this vault."
                control={
                  <SegmentedControl
                    legend="Font family"
                    value={effective.fontStyle}
                    onChange={(next) => void applyOverride("fontStyle", next)}
                    options={[
                      { value: "sans", label: "Sans" },
                      { value: "serif", label: "Serif" },
                      { value: "mono", label: "Mono" },
                    ]}
                  />
                }
              />

              <SettingRow
                label="Font size"
                description="Base reading scale inside the block editor."
                control={
                  <SegmentedControl
                    legend="Font size"
                    value={effective.fontSize}
                    onChange={(next) => void applyOverride("fontSize", next)}
                    options={[
                      { value: "sm", label: "Small" },
                      { value: "md", label: "Medium" },
                      { value: "lg", label: "Large" },
                    ]}
                  />
                }
              />

              <SettingRow
                label="Auto-save delay"
                description="How long to wait after your last keystroke before writing to disk."
                control={
                  <SegmentedControl
                    legend="Auto-save delay"
                    value={effective.autoSaveMs}
                    onChange={(next) => void applyOverride("autoSaveMs", next)}
                    options={[
                      { value: 300, label: "300ms" },
                      { value: 600, label: "600ms" },
                      { value: 1500, label: "1.5s" },
                    ]}
                  />
                }
              />
            </div>
          )}

          {section === "sync" && (
            <SettingsDeviceSyncPanel
              vaultId={config.vaultId ?? null}
              vaultRoot={lanSyncRoot ?? getAbsoluteVaultPath()}
              active
            />
          )}

          {section === "general" && (
            <div className="flex flex-col divide-y divide-border/70">
              <SettingRow
                htmlFor="settings-browser-cache-page"
                label="Persistent browser cache"
                description="Keep an IndexedDB snapshot so pages open instantly across reloads."
                control={
                  <Switch
                    id="settings-browser-cache-page"
                    checked={globalConfig.rememberVaultCacheInBrowser}
                    onCheckedChange={(checked) =>
                      applyGlobalPatch(
                        { rememberVaultCacheInBrowser: checked },
                        checked ? "Browser vault cache enabled." : "Browser vault cache disabled.",
                      )
                    }
                  />
                }
              />

              <SettingRow
                htmlFor="settings-confirm-delete-page"
                label="Confirm before deleting"
                description="Ask for confirmation before removing pages or folders from disk."
                control={
                  <Switch
                    id="settings-confirm-delete-page"
                    checked={globalConfig.confirmBeforeDelete}
                    onCheckedChange={(checked) =>
                      applyGlobalPatch(
                        { confirmBeforeDelete: checked },
                        "Delete confirmation preference updated.",
                      )
                    }
                  />
                }
              />

              <SettingRow
                label="Device sync (Beta)"
                description={
                  <>
                    Pair devices directly over peer-to-peer sync.{" "}
                    <span className="font-medium text-foreground">
                      {p2pConnectedCount > 0
                        ? `${p2pConnectedCount} ${p2pConnectedCount === 1 ? "device" : "devices"} connected`
                        : "Not connected"}
                    </span>
                  </>
                }
                control={
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      if (onOpenDeviceSync) onOpenDeviceSync();
                      setSection("sync");
                    }}
                    className="h-9 w-full gap-1.5 text-xs sm:h-8 sm:w-auto pointer-coarse:min-h-10"
                  >
                    {p2pConnectedCount > 0 && (
                      <span className="size-1.5 rounded-full bg-brand-purple" aria-hidden="true" />
                    )}
                    <span>Manage devices</span>
                  </Button>
                }
              />

              <SettingRow
                label="Origin storage & disk access"
                description={
                  <>
                    Storage:{" "}
                    <span className="font-medium text-foreground">
                      {originPersisted === null
                        ? "Checking…"
                        : originPersisted
                          ? "Persisted"
                          : "Standard"}
                    </span>
                    {" · "}
                    Disk:{" "}
                    <span className="font-medium text-foreground">
                      {vaultState.syncSource === "browser-cache"
                        ? "Browser cache"
                        : vaultState.permissionState === "granted"
                          ? "Live read/write"
                          : "Read/prompt"}
                    </span>
                  </>
                }
                control={
                  <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                    {vaultState.syncSource === "browser-cache" && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={onSyncDisk}
                        className="h-9 w-full rounded-lg bg-brand-purple px-3 text-xs text-brand-purple-foreground hover:bg-brand-purple/90 sm:h-8 sm:w-auto pointer-coarse:min-h-10"
                      >
                        Authorize &amp; sync
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isSubmitting || originPersisted === true}
                      onClick={() => void handleEnableOriginPersistence()}
                      className="h-9 w-full text-xs sm:h-8 sm:w-auto pointer-coarse:min-h-10"
                    >
                      {originPersisted ? "Persisted" : "Persist storage"}
                    </Button>
                  </div>
                }
              />

              <SettingRow
                label="Welcome & onboarding"
                description="Reopen the setup wizard to switch vaults or reconnect a local folder."
                control={
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      resetOnboardingState();
                      onOpenOnboarding();
                    }}
                    className="h-9 w-full text-xs sm:h-8 sm:w-auto pointer-coarse:min-h-10"
                  >
                    Open setup
                  </Button>
                }
              />
            </div>
          )}

          {section === "calendars" && (
            <div className="pt-4">
              <SettingsCalendarsPanel />
            </div>
          )}

          {section === "updates" && (
            <div className="pt-4">
              <SettingsUpdatesPanel
                autoCheckUpdates={globalConfig.autoCheckUpdates}
                onToggleAutoCheck={(checked) =>
                  applyGlobalPatch(
                    { autoCheckUpdates: checked },
                    checked
                      ? "Automatic update checks enabled."
                      : "Automatic update checks disabled.",
                  )
                }
                updateStatus={updateStatus}
                onCheckForUpdates={onCheckForUpdates}
                onRestartAndUpdate={onRestartAndUpdate}
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
