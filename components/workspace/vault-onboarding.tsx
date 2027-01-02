"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { AlertCircleIcon, ArrowRightIcon, FolderIcon, RefreshIcon } from "@pikaicons/core-free";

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
  type SavedVaultSummary,
  switchSavedVault,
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

  React.useEffect(() => {
    let cancelled = false;
    void listSavedVaults().then((list) => {
      if (!cancelled) setSavedVaults(list);
    });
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

  const primaryCtaLabel = supportsAndroidSaf
    ? busy
      ? "Connecting folder..."
      : "Choose vault folder"
    : supportsNativeVault
      ? busy
        ? "Creating vault..."
        : "Create on-device vault"
      : supportsDiskApi
        ? busy
          ? "Connecting folder..."
          : "Choose local folder"
        : "Folder picker unavailable";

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

      <main className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(26rem,44%)_minmax(0,1fr)]">
        {/* Left Action Pane */}
        <section className="flex flex-col justify-between px-5 py-10 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-10 lg:px-12 xl:px-16">
          <div className="mx-auto my-auto flex w-full max-w-md flex-col gap-6 lg:mx-0">
            <div className="flex flex-col gap-3">
              <h1 className="font-heading text-[2rem] leading-[1.08] font-semibold tracking-[-0.03em] text-balance text-foreground sm:text-[2.5rem] lg:text-[2.65rem]">
                Open a local vault.
              </h1>
              <p className="type-body text-muted-foreground">
                Every note lives in a folder you own as plain{" "}
                <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[0.86em] text-foreground">
                  .md
                </code>{" "}
                files. Settings stay in{" "}
                <span className="whitespace-nowrap">
                  <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[0.86em] text-foreground">
                    {CONFIG_DISPLAY_PATH}
                  </code>
                  .
                </span>
              </p>
            </div>

            <div className="flex flex-col gap-4">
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
                    ? "Pick any folder on your phone (Documents, SD card, or Syncthing). Files stay visible in your Files app."
                    : supportsNativeVault
                      ? "Creates a private Markdown folder on this device. Works offline and syncs over Wi-Fi."
                      : "A friendly name for your workspace. You choose the real folder next."}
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

              <div className="flex flex-col gap-2.5">
                <Button
                  type="button"
                  size="lg"
                  disabled={busy || !canConnectVault}
                  aria-describedby={!canConnectVault ? "vault-picker-unavailable" : undefined}
                  onClick={handleOpenDiskVault}
                  className="group/vault-cta h-11 w-full cursor-pointer justify-between rounded-lg bg-brand-purple px-4 text-sm font-medium text-brand-purple-foreground transition-colors hover:bg-brand-purple/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-55"
                >
                  <span className="inline-flex items-center gap-2">
                    <PikaIcon
                      data-icon="inline-start"
                      icon={FolderIcon}
                      className="size-4"
                      aria-hidden="true"
                    />
                    <span>{primaryCtaLabel}</span>
                  </span>
                  <PikaIcon
                    icon={ArrowRightIcon}
                    className="size-4 transition-transform duration-200 group-hover/vault-cta:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover/vault-cta:translate-x-0"
                    aria-hidden="true"
                  />
                </Button>

                <SampleVaultPreview
                  vaultLabel={vaultPathLabel.trim() || "sample-vault"}
                  className="w-full lg:hidden"
                />

                {supportsAndroidSaf && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCreatePrivateAppVault()}
                    className="min-h-10 cursor-pointer self-start text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
                  >
                    Or create a private app-only vault
                  </button>
                )}
              </div>

              {!canConnectVault && (
                <div
                  id="vault-picker-unavailable"
                  className="rounded-lg border border-border bg-surface/65 p-3.5 text-xs leading-relaxed text-muted-foreground"
                >
                  This browser does not support{" "}
                  <code className="font-mono text-foreground">showDirectoryPicker</code>. Open
                  Threadboard in a Chromium desktop browser (Chrome or Edge) over localhost or HTTPS
                  to connect a local folder.
                </div>
              )}
            </div>

            {savedVaults.length > 0 && (
              <div className="flex flex-col gap-2 pt-2">
                <h2 className="text-xs font-medium text-muted-foreground">Recent vaults</h2>
                <ul className="divide-y divide-border border-y border-border">
                  {savedVaults.slice(0, 5).map((entry) => (
                    <li key={entry.id}>
                      <button
                        type="button"
                        disabled={busy}
                        aria-busy={busy}
                        onClick={() => void handleOpenSavedVault(entry.id)}
                        className="group flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 py-2.5 text-left transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
                      >
                        <span className="flex min-w-0 flex-1 items-center gap-2.5">
                          <PikaIcon
                            icon={FolderIcon}
                            className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-brand-purple"
                            aria-hidden="true"
                          />
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate text-sm font-medium text-foreground">
                              {entry.vaultName}
                            </span>
                            {entry.vaultPath && (
                              <span className="truncate font-mono text-[11px] text-muted-foreground">
                                {entry.vaultPath}
                              </span>
                            )}
                          </span>
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground transition-colors group-hover:text-brand-purple">
                          <span>Open</span>
                          <PikaIcon
                            icon={ArrowRightIcon}
                            className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none"
                            aria-hidden="true"
                          />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <p className="mx-auto mt-8 w-full max-w-md text-xs text-muted-foreground lg:mx-0">
            Works alongside Obsidian, VS Code, Git, and any Markdown tool.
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
