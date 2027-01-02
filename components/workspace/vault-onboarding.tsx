"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  AlertCircleIcon,
  ArrowRightIcon,
  FolderIcon,
  GlobeIcon,
  PlusIcon,
  RefreshIcon,
  DeleteDustbin01Icon,
} from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  OnboardingTopBar,
  SampleVaultPreview,
  VaultWorkspacePreview,
} from "@/components/workspace/onboarding/onboarding-chrome";
import {
  CONFIG_DISPLAY_PATH,
  connectAndroidSafVault,
  connectDiskVault,
  connectNativeAppVault,
  grantSavedVaultPermission,
  isAndroidSafVaultPickerAvailable,
  isFileSystemAccessSupported,
  isNativeAppVaultSupported,
  listSavedVaults,
  readGlobalConfig,
  removeSavedVault,
  type SavedVaultSummary,
  switchSavedVault,
  updateGlobalConfig,
  type ModusGlobalConfig,
  type VaultConnectionState,
} from "@/lib/modus-vault";

interface VaultOnboardingProps {
  state: VaultConnectionState;
  onConnected: (next: VaultConnectionState) => void;
  onCancel?: () => void;
}

const EMPTY_SUBSCRIBE = () => () => {};

/**
 * Obsidian-like local vault onboarding: connects a real local folder via the
 * File System Access API, Android SAF picker, or native app storage and
 * initializes `.threadboard/config.json` inside the chosen directory.
 */
export function VaultOnboarding({ state, onConnected, onCancel }: VaultOnboardingProps) {
  const [vaultPathLabel, setVaultPathLabel] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [savedVaults, setSavedVaults] = React.useState<SavedVaultSummary[]>([]);
  const [uiLanguage, setUiLanguage] = React.useState<ModusGlobalConfig["uiLanguage"]>(() =>
    typeof window === "undefined" ? "system" : readGlobalConfig().uiLanguage,
  );

  const supportsDiskApi = React.useSyncExternalStore(
    EMPTY_SUBSCRIBE,
    () => isFileSystemAccessSupported(),
    () => false,
  );
  const supportsNativeVault = React.useSyncExternalStore(
    EMPTY_SUBSCRIBE,
    () => isNativeAppVaultSupported(),
    () => false,
  );
  const supportsAndroidSaf = React.useSyncExternalStore(
    EMPTY_SUBSCRIBE,
    () => isAndroidSafVaultPickerAvailable(),
    () => false,
  );
  const canConnectVault = supportsAndroidSaf || supportsNativeVault || supportsDiskApi;

  const refreshSavedVaults = React.useCallback(async () => {
    const list = await listSavedVaults();
    setSavedVaults(list);
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      const list = await listSavedVaults();
      if (!cancelled) setSavedVaults(list);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleOpenSavedVault = async (vaultId: string) => {
    setBusy(true);
    setError(null);
    try {
      const next = await switchSavedVault(vaultId);
      onConnected(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open saved vault.");
      void refreshSavedVaults();
    } finally {
      setBusy(false);
    }
  };

  const handleForgetSavedVault = async (vaultId: string) => {
    setBusy(true);
    setError(null);
    try {
      await removeSavedVault(vaultId);
      await refreshSavedVaults();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove vault from list.");
    } finally {
      setBusy(false);
    }
  };

  const handleOpenDiskVault = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = supportsAndroidSaf
        ? await connectAndroidSafVault(vaultPathLabel)
        : supportsNativeVault
          ? await connectNativeAppVault(vaultPathLabel || "My Vault", { unique: true })
          : await connectDiskVault(vaultPathLabel);
      onConnected(next);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError(null);
      } else {
        setError(err instanceof Error ? err.message : "Could not connect local vault folder.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePrivateAppVault = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await connectNativeAppVault(vaultPathLabel || "My Vault", { unique: true });
      onConnected(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create on-device vault.");
    } finally {
      setBusy(false);
    }
  };

  const handleRegrantPermission = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await grantSavedVaultPermission();
      onConnected(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Permission prompt was dismissed.");
    } finally {
      setBusy(false);
    }
  };

  const handleLanguageChange = (next: ModusGlobalConfig["uiLanguage"]) => {
    setUiLanguage(next);
    updateGlobalConfig({ uiLanguage: next });
  };

  const languageLabel = uiLanguage === "system" ? "System default" : "English";

  if (state.status === "needs-permission") {
    return (
      <div className="flex min-h-dvh w-full flex-col bg-background text-foreground selection:bg-brand-purple-soft selection:text-foreground">
        <OnboardingTopBar />

        <main className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(26rem,44%)_minmax(0,1fr)]">
          <section className="flex flex-col justify-center px-5 py-10 pb-[max(2.5rem,env(safe-area-inset-bottom))] sm:px-10 lg:px-12 xl:px-16">
            <div className="mx-auto flex w-full max-w-md flex-col gap-6 lg:mx-0">
              <div className="flex flex-col gap-3">
                <h1 className="font-heading text-[2rem] leading-[1.08] font-semibold tracking-[-0.03em] text-balance text-foreground sm:text-[2.5rem]">
                  Reconnect your vault.
                </h1>
                <p className="type-body text-muted-foreground">
                  Confirm folder access to resume editing{" "}
                  <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[0.86em] text-foreground">
                    .md
                  </code>{" "}
                  notes and reading{" "}
                  <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[0.86em] text-foreground">
                    {CONFIG_DISPLAY_PATH}
                  </code>
                  .
                </p>
              </div>

              <div className="flex items-start gap-3 border-y border-border py-3.5">
                <PikaIcon
                  icon={FolderIcon}
                  className="mt-0.5 size-4 shrink-0 text-brand-purple"
                  aria-hidden="true"
                />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-sm font-medium text-foreground">
                    {state.vaultName}
                  </span>
                  {state.vaultPath && (
                    <span className="truncate font-mono text-xs text-muted-foreground">
                      {state.vaultPath}
                    </span>
                  )}
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-3 text-sm text-destructive"
                >
                  <PikaIcon
                    icon={AlertCircleIcon}
                    className="mt-0.5 size-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex flex-col gap-2.5">
                <Button
                  type="button"
                  size="lg"
                  disabled={busy}
                  onClick={handleRegrantPermission}
                  className="h-11 w-full cursor-pointer justify-center gap-2 rounded-lg bg-brand-purple px-5 text-sm font-medium text-brand-purple-foreground transition-colors hover:bg-brand-purple/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-55"
                >
                  <PikaIcon
                    data-icon="inline-start"
                    icon={RefreshIcon}
                    className="size-4"
                    aria-hidden="true"
                  />
                  <span>{busy ? "Authorizing..." : "Grant folder access"}</span>
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  disabled={busy}
                  onClick={handleOpenDiskVault}
                  className="h-11 w-full cursor-pointer justify-center rounded-lg px-5 text-sm"
                >
                  <span>Choose another folder</span>
                </Button>

                <SampleVaultPreview
                  vaultLabel={state.vaultName || "sample-vault"}
                  className="w-full lg:hidden"
                />
              </div>

              <p className="text-xs leading-relaxed text-muted-foreground">
                Your Markdown files, folders, and local config remain untouched on disk.
              </p>
            </div>
          </section>

          <aside
            aria-label="Sample vault preview"
            className="hidden min-h-0 flex-col border-l border-border bg-sidebar lg:flex"
          >
            <VaultWorkspacePreview vaultLabel={state.vaultName || "sample-vault"} />
          </aside>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh w-full flex-col bg-background text-foreground selection:bg-brand-purple-soft selection:text-foreground">
      <OnboardingTopBar onCancel={onCancel} />

      <main className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(28rem,44%)_minmax(0,1fr)]">
        <section className="flex flex-col justify-between px-5 py-10 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-10 lg:px-12 xl:px-16">
          <div className="mx-auto my-auto flex w-full max-w-[30rem] flex-col gap-8 lg:mx-0">
            <div className="flex flex-col gap-3">
              <p className="font-heading text-sm font-medium tracking-[-0.01em] text-muted-foreground">
                Your notes, on your device
              </p>
              <h1 className="font-heading text-[2rem] leading-[1.08] font-semibold tracking-[-0.03em] text-balance text-foreground sm:text-[2.5rem] lg:text-[2.75rem]">
                Choose a vault.
              </h1>
              <p className="max-w-[34rem] type-body text-muted-foreground">
                A vault is a normal folder of Markdown files. Threadboard keeps your notes local and
                readable in any editor.
              </p>
            </div>

            <div className="flex flex-col gap-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={busy || !canConnectVault}
                  onClick={handleOpenDiskVault}
                  aria-describedby={!canConnectVault ? "vault-picker-unavailable" : undefined}
                  className="group flex min-h-[7.5rem] cursor-pointer flex-col items-start justify-between rounded-xl border border-border bg-background p-4 text-left transition-[border-color,background-color,transform] duration-200 hover:border-brand-purple/35 hover:bg-surface/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-px disabled:cursor-not-allowed disabled:opacity-55 motion-reduce:transition-none motion-reduce:active:translate-y-0"
                >
                  <span className="flex size-9 items-center justify-center rounded-lg border border-brand-purple/20 bg-brand-purple-soft text-brand-purple">
                    <PikaIcon icon={PlusIcon} className="size-4" aria-hidden="true" />
                  </span>
                  <span className="flex w-full items-end justify-between gap-3">
                    <span className="flex flex-col gap-1">
                      <span className="text-sm font-medium text-foreground">
                        {supportsNativeVault ? "Create new vault" : "Create / choose folder"}
                      </span>
                      <span className="text-xs leading-relaxed text-muted-foreground">
                        {supportsNativeVault
                          ? "Start a fresh vault on this device."
                          : "Pick a folder to use as your vault."}
                      </span>
                    </span>
                    <PikaIcon
                      icon={ArrowRightIcon}
                      className="mb-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-brand-purple motion-reduce:transition-none"
                      aria-hidden="true"
                    />
                  </span>
                </button>

                <button
                  type="button"
                  disabled={busy || (!canConnectVault && savedVaults.length === 0)}
                  onClick={() => {
                    if (savedVaults.length > 0) {
                      const first = savedVaults[0];
                      if (first) void handleOpenSavedVault(first.id);
                      return;
                    }
                    void handleOpenDiskVault();
                  }}
                  className="group flex min-h-30 cursor-pointer flex-col items-start justify-between rounded-xl border border-border bg-background p-4 text-left transition-[border-color,background-color,transform] duration-200 hover:border-border/80 hover:bg-surface/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-px disabled:cursor-not-allowed disabled:opacity-55 motion-reduce:transition-none motion-reduce:active:translate-y-0"
                >
                  <span className="flex size-9 items-center justify-center rounded-lg border border-border bg-surface text-muted-foreground">
                    <PikaIcon icon={FolderIcon} className="size-4" aria-hidden="true" />
                  </span>
                  <span className="flex w-full items-end justify-between gap-3">
                    <span className="flex flex-col gap-1">
                      <span className="text-sm font-medium text-foreground">
                        Open existing vault
                      </span>
                      <span className="text-xs leading-relaxed text-muted-foreground">
                        {savedVaults.length > 0
                          ? "Open a vault you used before."
                          : "Select a folder that already has notes."}
                      </span>
                    </span>
                    <PikaIcon
                      icon={ArrowRightIcon}
                      className="mb-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none"
                      aria-hidden="true"
                    />
                  </span>
                </button>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="disk-path-label" className="text-xs font-medium text-foreground/85">
                  {supportsNativeVault ? "Vault name" : "Vault label"}{" "}
                  <span className="font-normal text-muted-foreground">(optional)</span>
                </Label>
                <Input
                  id="disk-path-label"
                  name="vaultPathLabel"
                  autoCorrect="off"
                  autoCapitalize={supportsNativeVault ? "words" : "none"}
                  spellCheck={false}
                  value={vaultPathLabel}
                  onChange={(e) => setVaultPathLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && canConnectVault && !busy) {
                      e.preventDefault();
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      void handleOpenDiskVault();
                    }
                  }}
                  placeholder={supportsNativeVault ? "e.g. My Vault" : "e.g. Personal notes"}
                  aria-describedby="disk-path-label-help"
                  className="h-11 rounded-lg border-input bg-background px-3 text-sm placeholder:text-muted-foreground/75 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
                />
                <p
                  id="disk-path-label-help"
                  className="text-xs leading-relaxed text-muted-foreground"
                >
                  {supportsAndroidSaf
                    ? "Choose a folder on your device. Files stay visible in your Files app."
                    : supportsNativeVault
                      ? "Used when creating a new on-device vault."
                      : "A friendly name. You’ll choose the real folder next."}
                </p>
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-3 text-sm text-destructive"
                >
                  <PikaIcon
                    icon={AlertCircleIcon}
                    className="mt-0.5 size-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface/35 px-3 py-2">
                  <PikaIcon
                    icon={GlobeIcon}
                    className="size-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Label htmlFor="ui-language" className="text-xs text-muted-foreground">
                    Language
                  </Label>
                  <select
                    id="ui-language"
                    value={uiLanguage}
                    onChange={(e) =>
                      handleLanguageChange(e.target.value === "en" ? "en" : "system")
                    }
                    className="min-h-8 cursor-pointer rounded-md border-0 bg-transparent pr-1 text-xs font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label="Language"
                  >
                    <option value="system">System default</option>
                    <option value="en">English</option>
                  </select>
                </div>
                <span className="text-xs text-muted-foreground">{languageLabel}</span>

                {supportsAndroidSaf && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCreatePrivateAppVault()}
                    className="min-h-10 cursor-pointer text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
                  >
                    Use private app storage
                  </button>
                )}
              </div>

              {!canConnectVault && (
                <div
                  id="vault-picker-unavailable"
                  className="rounded-lg border border-border bg-surface/65 p-3.5 text-xs leading-relaxed text-muted-foreground"
                >
                  This browser can’t pick local folders. Open Threadboard in Chrome or Edge on
                  localhost/HTTPS to connect a folder.
                </div>
              )}
            </div>

            <div className="flex flex-col gap-3 pt-1">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-xs font-medium text-muted-foreground">Your vaults</h2>
                <span className="text-[11px] text-muted-foreground/80">
                  {savedVaults.length > 0
                    ? "Missing folders are removed automatically"
                    : "No vaults yet"}
                </span>
              </div>

              {savedVaults.length > 0 ? (
                <ul className="overflow-hidden rounded-xl border border-border bg-background">
                  {savedVaults.map((entry, index) => (
                    <li key={entry.id} className={index > 0 ? "border-t border-border" : undefined}>
                      <div className="group flex min-h-14 items-center gap-2 px-3 py-2 transition-colors hover:bg-surface/35">
                        <button
                          type="button"
                          disabled={busy}
                          aria-busy={busy}
                          onClick={() => void handleOpenSavedVault(entry.id)}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
                        >
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface text-muted-foreground transition-colors group-hover:text-brand-purple">
                            <PikaIcon icon={FolderIcon} className="size-4" aria-hidden="true" />
                          </span>
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate text-sm font-medium text-foreground">
                              {entry.vaultName}
                            </span>
                            {entry.vaultPath ? (
                              <span className="truncate font-mono text-[11px] text-muted-foreground">
                                {entry.vaultPath}
                              </span>
                            ) : (
                              <span className="text-[11px] text-muted-foreground">Local vault</span>
                            )}
                          </span>
                          <span className="hidden shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground transition-colors group-hover:text-brand-purple sm:inline-flex">
                            <span>Open</span>
                            <PikaIcon
                              icon={ArrowRightIcon}
                              className="size-3.5"
                              aria-hidden="true"
                            />
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleForgetSavedVault(entry.id)}
                          className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
                          aria-label={`Remove ${entry.vaultName} from list`}
                          title="Remove from list"
                        >
                          <PikaIcon
                            icon={DeleteDustbin01Icon}
                            className="size-4"
                            aria-hidden="true"
                          />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="rounded-xl border border-dashed border-border bg-surface/20 px-4 py-5 text-sm text-muted-foreground">
                  Vaults you open will appear here for quick access.
                </div>
              )}
            </div>
          </div>

          <p className="mx-auto mt-8 w-full max-w-[30rem] text-xs text-muted-foreground lg:mx-0">
            Plain Markdown files. Works alongside Obsidian, VS Code, Git, and your file system.
          </p>
        </section>

        {/* Right Interactive Vault Preview (Desktop) */}
        <aside
          aria-label="Interactive sample vault preview"
          className="hidden min-h-0 flex-col border-l border-border bg-sidebar lg:flex"
        >
          <VaultWorkspacePreview vaultLabel={vaultPathLabel.trim() || "sample-vault"} />
        </aside>
      </main>
    </div>
  );
}
