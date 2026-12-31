"use client";

import * as React from "react";
import { useTheme } from "next-themes";
import { PikaIcon } from "@pikaicons/react";
import {
  ArrowLeftIcon,
  FolderIcon,
  PencilEditIcon,
  RefreshIcon,
  Settings01Icon,
} from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SettingsUpdatesPanel } from "@/components/workspace/settings-updates-panel";
import { type UpdateStatus } from "@/lib/auto-updater";
import {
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

export type SettingsSectionId = "vault" | "editor" | "general" | "updates";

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
    label: "Vault settings",
    description: "Identity, theme, page width, and saved vault defaults",
    icon: FolderIcon,
  },
  {
    id: "editor",
    label: "Editor settings",
    description: "Line numbers, typography, auto-save timing, and editor chrome",
    icon: PencilEditIcon,
  },
  {
    id: "general",
    label: "General",
    description: "Browser cache, confirmations, onboarding, and disk access",
    icon: Settings01Icon,
  },
  {
    id: "updates",
    label: "Updates & version",
    description: "Current version, release notes, and automatic desktop updates",
    icon: RefreshIcon,
  },
];

/**
 * Full-page categorized Settings workspace view replacing the modal popup.
 * Hosts Vault settings, Editor settings (including line numbers), General, and Updates & Version.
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
  const activeMeta =
    SETTINGS_SECTIONS.find((item) => item.id === section) ?? SETTINGS_SECTIONS[0];
  const overrideCount = Object.keys(config.overrides).length;
  const hasUpdateDot =
    updateStatus?.phase === "ready" || updateStatus?.phase === "available";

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
    if (cleanPath === config.vaultPath && cleanName === config.vaultName) return;
    setSubmitting(true);
    setError(null);
    setStatusMessage(null);
    try {
      const next = await updateVaultPathLabel(cleanPath || config.vaultPath, cleanName);
      onConfigUpdated(next);
      setNameDraft(null);
      setPathDraft(null);
      setStatusMessage("Updated vault identity in .modus/config.json.");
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
      setStatusMessage("Saved current preferences as permanent Vault Defaults.");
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
      setStatusMessage("Reverted overrides back to this vault's saved defaults.");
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
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
      {/* Top navigation header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-4">
        <div className="flex min-w-0 items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onBack}
            className="h-8 gap-1.5 rounded-lg px-2.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <PikaIcon icon={ArrowLeftIcon} className="size-3.5" aria-hidden="true" />
            <span>Back</span>
          </Button>
          <div className="min-w-0">
            <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              Settings
            </h1>
            <p className="truncate text-xs text-muted-foreground">
              {config.vaultName} · {activeMeta.label}
            </p>
          </div>
        </div>
      </header>

      <div className="flex flex-col gap-6 md:flex-row md:items-start md:gap-8">
        {/* Category navigation rail */}
        <nav
          aria-label="Settings categories"
          className="flex gap-1 overflow-x-auto pb-1 md:sticky md:top-6 md:w-56 md:shrink-0 md:flex-col md:overflow-visible md:pb-0"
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
                  "flex h-9 shrink-0 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-left text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple md:w-full",
                  active
                    ? "bg-surface text-foreground shadow-xs ring-1 ring-border/70"
                    : "text-muted-foreground hover:bg-surface/60 hover:text-foreground",
                )}
              >
                <PikaIcon
                  icon={item.icon}
                  className={cn("size-3.5 shrink-0", active && "text-brand-purple")}
                  aria-hidden="true"
                />
                <span className="flex-1 truncate">{item.label}</span>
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

        {/* Active category content */}
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <div className="flex flex-col gap-0.5">
            <h2 className="font-heading text-base font-semibold text-foreground">
              {activeMeta.label}
            </h2>
            <p className="text-xs text-muted-foreground">{activeMeta.description}</p>
          </div>

          {section === "vault" && (
            <div className="flex flex-col gap-4">
              {/* Vault Identity */}
              <form
                onSubmit={handleSavePath}
                aria-busy={isSubmitting}
                className="flex flex-col gap-3 rounded-xl border border-border/80 bg-card p-4"
              >
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs font-medium text-foreground">Vault identity</span>
                  <span className="text-[11px] text-muted-foreground">
                    Stored in <code className="font-mono">.modus/config.json</code> inside this
                    vault.
                  </span>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-[1fr_1fr_auto]">
                  <Input
                    id="settings-vault-name"
                    name="vaultName"
                    aria-label="Vault name"
                    required
                    minLength={1}
                    value={resolvedNameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    placeholder="Vault name"
                    className="h-9 bg-background text-xs"
                  />
                  <Input
                    id="settings-vault-path"
                    name="vaultPathLabel"
                    aria-label="Vault display label"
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
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    disabled={
                      isSubmitting ||
                      (resolvedPathDraft.trim() === config.vaultPath &&
                        resolvedNameDraft.trim() === config.vaultName)
                    }
                    className="h-9 px-3.5 text-xs"
                  >
                    {isSubmitting ? "Saving…" : "Update"}
                  </Button>
                </div>
              </form>

              {/* Vault Appearance */}
              <div className="grid gap-4 rounded-xl border border-border/80 bg-card p-4 sm:grid-cols-2">
                <fieldset className="flex flex-col gap-1.5">
                  <legend className="mb-1 text-xs font-medium text-foreground">Theme</legend>
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-surface p-1">
                    {(["system", "light", "dark"] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={effective.theme === t}
                        onClick={() => void applyOverride("theme", t)}
                        className={cn(
                          "min-h-8 cursor-pointer rounded-md px-2 text-xs font-medium capitalize transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple",
                          effective.theme === t
                            ? "bg-brand-purple text-brand-purple-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <fieldset className="flex flex-col gap-1.5">
                  <legend className="mb-1 text-xs font-medium text-foreground">Page width</legend>
                  <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface p-1">
                    {(["readable", "wide"] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        aria-pressed={effective.editorWidth === w}
                        onClick={() => void applyOverride("editorWidth", w)}
                        className={cn(
                          "min-h-8 cursor-pointer rounded-md px-2 text-xs font-medium capitalize transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple",
                          effective.editorWidth === w
                            ? "bg-brand-purple text-brand-purple-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                </fieldset>
              </div>

              {/* Vault Defaults & Reset */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-surface/50 p-4">
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs font-medium text-foreground">
                    Defaults &amp; overrides
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {overrideCount > 0
                      ? `${overrideCount} active ${overrideCount === 1 ? "override" : "overrides"} on this vault.`
                      : "Using this vault's saved defaults."}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isSubmitting}
                    onClick={() => void handleSaveAsDefaults()}
                    className="h-8 text-xs"
                  >
                    Save as defaults
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isSubmitting || overrideCount === 0}
                    onClick={() => void handleReset()}
                    className="h-8 text-xs"
                  >
                    Revert overrides
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={isSubmitting}
                    onClick={() => void handleRestoreFactory()}
                    className="h-8 text-xs text-muted-foreground hover:text-foreground"
                  >
                    Restore factory
                  </Button>
                </div>
              </div>
            </div>
          )}

          {section === "editor" && (
            <div className="flex flex-col gap-4">
              {/* Display & Line Numbers */}
              <div className="flex flex-col gap-3 rounded-xl border border-border/80 bg-card p-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex flex-col">
                    <Label
                      htmlFor="settings-show-line-numbers"
                      className="cursor-pointer text-xs font-medium text-foreground"
                    >
                      Show line numbers
                    </Label>
                    <span className="text-[11px] text-muted-foreground">
                      Displays subtle line numbers in both the visual block editor and Markdown
                      source view.
                    </span>
                  </div>
                  <Switch
                    id="settings-show-line-numbers"
                    checked={effective.showLineNumbers}
                    onCheckedChange={(checked) =>
                      void applyOverride(
                        "showLineNumbers",
                        checked,
                        checked ? "Enabled line numbers in editors." : "Hidden line numbers.",
                      )
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-4 border-t border-border/70 pt-3">
                  <div className="flex flex-col">
                    <Label
                      htmlFor="settings-show-outline"
                      className="cursor-pointer text-xs font-medium text-foreground"
                    >
                      Outline panel
                    </Label>
                    <span className="text-[11px] text-muted-foreground">
                      Show headings navigation and document structure rail.
                    </span>
                  </div>
                  <Switch
                    id="settings-show-outline"
                    checked={effective.showOutline}
                    onCheckedChange={(checked) => void applyOverride("showOutline", checked)}
                  />
                </div>

                <div className="flex items-center justify-between gap-4 border-t border-border/70 pt-3">
                  <div className="flex flex-col">
                    <Label
                      htmlFor="settings-show-word-count"
                      className="cursor-pointer text-xs font-medium text-foreground"
                    >
                      Word count &amp; stats
                    </Label>
                    <span className="text-[11px] text-muted-foreground">
                      Show word counts in the top editor stats strip.
                    </span>
                  </div>
                  <Switch
                    id="settings-show-word-count"
                    checked={effective.showWordCount}
                    onCheckedChange={(checked) => void applyOverride("showWordCount", checked)}
                  />
                </div>
              </div>

              {/* Typography & Saving */}
              <div className="grid gap-4 rounded-xl border border-border/80 bg-card p-4 sm:grid-cols-2">
                <fieldset className="flex flex-col gap-1.5">
                  <legend className="mb-1 text-xs font-medium text-foreground">Font family</legend>
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-surface p-1">
                    {(["sans", "serif", "mono"] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        aria-pressed={effective.fontStyle === f}
                        onClick={() => void applyOverride("fontStyle", f)}
                        className={cn(
                          "min-h-8 cursor-pointer rounded-md px-2 text-xs font-medium capitalize transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple",
                          effective.fontStyle === f
                            ? "bg-brand-purple text-brand-purple-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <fieldset className="flex flex-col gap-1.5">
                  <legend className="mb-1 text-xs font-medium text-foreground">Font size</legend>
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-surface p-1">
                    {(["sm", "md", "lg"] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        aria-pressed={effective.fontSize === sz}
                        onClick={() => void applyOverride("fontSize", sz)}
                        className={cn(
                          "min-h-8 cursor-pointer rounded-md px-2 text-xs font-medium uppercase transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple",
                          effective.fontSize === sz
                            ? "bg-brand-purple text-brand-purple-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <fieldset className="flex flex-col gap-1.5 sm:col-span-2">
                  <legend className="mb-1 text-xs font-medium text-foreground">
                    Auto-save delay
                  </legend>
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-surface p-1">
                    {([300, 600, 1500] as const).map((ms) => (
                      <button
                        key={ms}
                        type="button"
                        aria-pressed={effective.autoSaveMs === ms}
                        onClick={() => void applyOverride("autoSaveMs", ms)}
                        className={cn(
                          "min-h-8 cursor-pointer rounded-md px-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple",
                          effective.autoSaveMs === ms
                            ? "bg-brand-purple text-brand-purple-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {ms < 1000 ? `${ms}ms` : `${ms / 1000}s`}
                      </button>
                    ))}
                  </div>
                </fieldset>
              </div>
            </div>
          )}

          {section === "general" && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-3 rounded-xl border border-border/80 bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-col">
                    <span className="text-xs font-medium text-foreground">
                      Welcome &amp; onboarding wizard
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      Reopen the setup flow to switch or reconnect a local vault folder.
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      resetOnboardingState();
                      onOpenOnboarding();
                    }}
                    className="h-8 text-xs"
                  >
                    Open setup
                  </Button>
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-3">
                  <div className="flex flex-col">
                    <Label
                      htmlFor="settings-browser-cache-page"
                      className="cursor-pointer text-xs font-medium text-foreground"
                    >
                      Persistent browser vault cache
                    </Label>
                    <span className="text-[11px] text-muted-foreground">
                      Loads IndexedDB snapshots immediately across navigation and reloads.
                    </span>
                  </div>
                  <Switch
                    id="settings-browser-cache-page"
                    checked={globalConfig.rememberVaultCacheInBrowser}
                    onCheckedChange={(checked) =>
                      applyGlobalPatch(
                        { rememberVaultCacheInBrowser: checked },
                        checked
                          ? "Enabled seamless browser vault cache."
                          : "Disabled browser vault cache.",
                      )
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-3">
                  <div className="flex flex-col">
                    <Label
                      htmlFor="settings-confirm-delete-page"
                      className="cursor-pointer text-xs font-medium text-foreground"
                    >
                      Confirm before deleting pages &amp; folders
                    </Label>
                    <span className="text-[11px] text-muted-foreground">
                      Global delete safety prompt across every vault.
                    </span>
                  </div>
                  <Switch
                    id="settings-confirm-delete-page"
                    checked={globalConfig.confirmBeforeDelete}
                    onCheckedChange={(checked) =>
                      applyGlobalPatch(
                        { confirmBeforeDelete: checked },
                        "Updated global delete confirmation preference.",
                      )
                    }
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-surface/50 p-4">
                <div className="flex flex-col gap-0.5 text-xs">
                  <span className="font-medium text-foreground">
                    Origin storage &amp; disk access
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    Origin:{" "}
                    <strong className="font-mono text-foreground">
                      {originPersisted === null
                        ? "Checking…"
                        : originPersisted
                          ? "Persisted"
                          : "Standard"}
                    </strong>{" "}
                    · Sync:{" "}
                    <strong className="font-mono text-foreground">
                      {vaultState.syncSource === "browser-cache"
                        ? "Browser cache"
                        : vaultState.permissionState === "granted"
                          ? "Live read/write"
                          : "Read/prompt"}
                    </strong>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {vaultState.syncSource === "browser-cache" && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={onSyncDisk}
                      className="h-8 rounded-lg bg-brand-purple px-3 text-xs text-brand-purple-foreground hover:bg-brand-purple/90"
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
                    className="h-8 text-xs"
                  >
                    {originPersisted ? "Origin persisted" : "Persist storage"}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {section === "updates" && (
            <SettingsUpdatesPanel
              autoCheckUpdates={globalConfig.autoCheckUpdates}
              onToggleAutoCheck={(checked) =>
                applyGlobalPatch(
                  { autoCheckUpdates: checked },
                  checked
                    ? "Enabled automatic desktop update checks."
                    : "Disabled automatic desktop update checks.",
                )
              }
              updateStatus={updateStatus}
              onCheckForUpdates={onCheckForUpdates}
              onRestartAndUpdate={onRestartAndUpdate}
            />
          )}

          <div className="min-h-4 text-xs">
            {error ? (
              <span role="alert" className="text-destructive">
                {error}
              </span>
            ) : statusMessage ? (
              <output className="text-brand-purple">{statusMessage}</output>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
