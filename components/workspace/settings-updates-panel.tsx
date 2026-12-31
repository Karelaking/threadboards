"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  CheckTickCircleIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  DownloadBarDownIcon,
  ExternalLinkSquareIcon,
  RefreshIcon,
  SparkleAi01Icon,
} from "@pikaicons/core-free";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  isAutoUpdaterAvailable,
  isMobileUpdateCheckAvailable,
  type UpdateStatus,
} from "@/lib/auto-updater";
import { isMobileTauri } from "@/lib/platform";
import {
  APP_FALLBACK_VERSION,
  getAllLocalReleases,
  getDesktopAppVersion,
  getLocalReleaseNotes,
  isPrereleaseVersion,
  parseMarkdownReleaseNotes,
  RELEASES_PAGE_URL,
  type ReleaseNoteGroup,
} from "@/lib/release-changelog";

interface SettingsUpdatesPanelProps {
  autoCheckUpdates: boolean;
  onToggleAutoCheck: (checked: boolean) => void;
  updateStatus?: UpdateStatus;
  onCheckForUpdates?: () => void;
  onRestartAndUpdate?: () => void;
}

function ReleaseGroupsList({ groups }: { groups: ReleaseNoteGroup[] }) {
  if (groups.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        No categorized release notes recorded for this version.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {groups.map((group) => (
        <div key={group.name} className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <h4 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
              {group.name}
            </h4>
            <span className="font-mono text-[11px] text-muted-foreground/70 tabular-nums">
              {group.items.length}
            </span>
          </div>
          <ul className="flex flex-col gap-1.5">
            {group.items.map((item, idx) => (
              <li
                key={`${group.name}-${idx}-${item.message}`}
                className="flex items-start gap-2.5 text-[13px] leading-relaxed text-foreground/90"
              >
                <span
                  className="mt-[9px] size-1 shrink-0 rounded-full bg-muted-foreground/55"
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 text-pretty">
                  {item.breaking && (
                    <Badge
                      variant="destructive"
                      className="mr-1.5 h-5 px-1.5 text-[11px] font-medium"
                    >
                      Breaking
                    </Badge>
                  )}
                  {item.scope && (
                    <span className="mr-1.5 inline-flex rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] leading-none text-muted-foreground">
                      {item.scope}
                    </span>
                  )}
                  {item.message}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * Updates & Version content rendered inside the full-page Settings section.
 * Calm open layout with hairline dividers matching the rest of Settings.
 */
export function SettingsUpdatesPanel({
  autoCheckUpdates,
  onToggleAutoCheck,
  updateStatus,
  onCheckForUpdates,
  onRestartAndUpdate,
}: SettingsUpdatesPanelProps) {
  const [appVersion, setAppVersion] = React.useState(APP_FALLBACK_VERSION);
  const [showEarlier, setShowEarlier] = React.useState(false);

  const isDesktop = isAutoUpdaterAvailable();
  const isMobile = isMobileTauri();
  const canCheckUpdates =
    (isDesktop || isMobileUpdateCheckAvailable()) && Boolean(onCheckForUpdates);

  React.useEffect(() => {
    let cancelled = false;
    void getDesktopAppVersion().then((version) => {
      if (!cancelled) setAppVersion(version);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const currentRelease = React.useMemo(() => getLocalReleaseNotes(appVersion), [appVersion]);
  const earlierReleases = React.useMemo(
    () => getAllLocalReleases().filter((r) => r.version !== currentRelease?.version),
    [currentRelease?.version],
  );
  const incomingGroups = React.useMemo(() => {
    if (updateStatus?.phase === "available" || updateStatus?.phase === "ready") {
      return parseMarkdownReleaseNotes(updateStatus.notes);
    }
    return [];
  }, [updateStatus]);

  const isBusy = updateStatus?.phase === "checking" || updateStatus?.phase === "downloading";
  const hasIncoming =
    updateStatus?.phase === "available" ||
    updateStatus?.phase === "downloading" ||
    updateStatus?.phase === "ready";
  const channel = isPrereleaseVersion(appVersion) ? "Prerelease" : "Stable";

  return (
    <div className="flex flex-col divide-y divide-border/70">
      {/* Installed version & check action */}
      <div className="flex flex-col gap-3 pb-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-heading text-base font-semibold tracking-[-0.015em] text-foreground tabular-nums">
                Threadboard v{appVersion}
              </span>
              <span className="rounded-md bg-surface px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                {channel}
              </span>
              <span className="rounded-md bg-surface px-2 py-0.5 text-[11px] text-muted-foreground">
                {isDesktop ? "Desktop" : isMobile ? "Mobile" : "Web"}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {currentRelease?.date ? `Released ${currentRelease.date}` : "Local-first workspace"}
              {" · "}
              <a
                href={RELEASES_PAGE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-foreground/80 underline-offset-4 hover:text-brand-purple hover:underline"
              >
                <span>GitHub Releases</span>
                <PikaIcon icon={ExternalLinkSquareIcon} className="size-3" aria-hidden="true" />
              </a>
            </p>
          </div>

          {isDesktop && updateStatus?.phase === "ready" && onRestartAndUpdate ? (
            <Button
              type="button"
              size="sm"
              onClick={onRestartAndUpdate}
              className="h-9 w-full gap-1.5 rounded-lg bg-brand-purple px-3.5 text-xs text-brand-purple-foreground hover:bg-brand-purple/90 sm:h-8 sm:w-auto pointer-coarse:min-h-10"
            >
              <PikaIcon icon={RefreshIcon} className="size-3.5" aria-hidden="true" />
              <span>Restart to update</span>
            </Button>
          ) : isMobile && updateStatus?.phase === "available" && updateStatus.downloadUrl ? (
            <Button
              type="button"
              size="sm"
              render={
                <a
                  href={updateStatus.downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Download APK v${updateStatus.version}`}
                />
              }
              className="h-9 w-full gap-1.5 rounded-lg bg-brand-purple px-3.5 text-xs text-brand-purple-foreground hover:bg-brand-purple/90 sm:h-8 sm:w-auto pointer-coarse:min-h-10"
            >
              <PikaIcon icon={DownloadBarDownIcon} className="size-3.5" aria-hidden="true" />
              <span>Download APK (v{updateStatus.version})</span>
            </Button>
          ) : (
            canCheckUpdates &&
            onCheckForUpdates && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isBusy}
                onClick={onCheckForUpdates}
                className="h-9 w-full gap-1.5 rounded-lg text-xs sm:h-8 sm:w-auto pointer-coarse:min-h-10"
              >
                <PikaIcon
                  icon={RefreshIcon}
                  className={
                    updateStatus?.phase === "checking"
                      ? "size-3.5 animate-spin motion-reduce:animate-none"
                      : "size-3.5"
                  }
                  aria-hidden="true"
                />
                <span>
                  {updateStatus?.phase === "checking"
                    ? "Checking…"
                    : updateStatus?.phase === "downloading"
                      ? `Downloading${
                          updateStatus.progress !== null ? ` ${updateStatus.progress}%` : "…"
                        }`
                      : "Check for updates"}
                </span>
              </Button>
            )
          )}
        </div>

        <div className="min-h-4 text-xs">
          {updateStatus?.phase === "up-to-date" ? (
            <output className="inline-flex items-center gap-1.5 text-foreground/85">
              <PikaIcon
                icon={CheckTickCircleIcon}
                className="size-3.5 text-brand-purple"
                aria-hidden="true"
              />
              <span>You&apos;re up to date on v{appVersion}.</span>
            </output>
          ) : updateStatus?.phase === "error" ? (
            <span role="alert" className="text-destructive">
              {updateStatus.message}
            </span>
          ) : updateStatus?.phase === "available" && isMobile ? (
            <output className="inline-flex flex-wrap items-center gap-1.5 text-foreground/85">
              <PikaIcon
                icon={SparkleAi01Icon}
                className="size-3.5 text-brand-purple"
                aria-hidden="true"
              />
              <span>
                v{updateStatus.version} is available. Tap <strong>Download APK</strong> above to
                install it.
              </span>
            </output>
          ) : !isDesktop ? (
            <span className="text-xs text-muted-foreground">
              {isMobile
                ? "Checks GitHub Releases for newer Android APK builds (auto-check runs with a 10s timeout)."
                : "Automatic updates run inside the Threadboard desktop app."}
            </span>
          ) : null}
        </div>

        {(isDesktop || isMobile) && (
          <div className="flex items-start justify-between gap-4 pt-1 sm:items-center sm:gap-6">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <Label
                htmlFor="settings-auto-updates-page"
                className="cursor-pointer text-[13px] font-medium text-foreground"
              >
                {isMobile ? "Check for updates automatically" : "Automatically download updates"}
              </Label>
              <span className="text-xs text-muted-foreground">
                {isMobile
                  ? "Checks GitHub Releases on launch with a 10-second timeout and notifies when a newer APK is out."
                  : "Downloads signed releases in the background and saves notes before restart."}
              </span>
            </div>
            <Switch
              id="settings-auto-updates-page"
              checked={autoCheckUpdates}
              onCheckedChange={onToggleAutoCheck}
            />
          </div>
        )}
      </div>

      {/* Incoming update highlight & changelog */}
      {hasIncoming && updateStatus && (
        <div className="py-5">
          <div className="flex flex-col gap-3 rounded-xl border border-brand-purple/35 bg-brand-purple-soft/25 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <PikaIcon
                  icon={updateStatus.phase === "ready" ? SparkleAi01Icon : DownloadBarDownIcon}
                  className="size-4 text-brand-purple"
                  aria-hidden="true"
                />
                <h3 className="text-[13px] font-semibold text-foreground">
                  {updateStatus.phase === "ready"
                    ? `Update v${updateStatus.version} is ready to install`
                    : updateStatus.phase === "downloading"
                      ? `Downloading v${updateStatus.version}…`
                      : `Update v${updateStatus.version} available`}
                </h3>
              </div>
              {updateStatus.phase === "downloading" && updateStatus.progress !== null && (
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {updateStatus.progress}%
                </span>
              )}
            </div>

            {updateStatus.phase === "downloading" && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
                <div
                  className="h-full rounded-full bg-brand-purple transition-[width] duration-200 motion-reduce:transition-none"
                  style={{ width: `${updateStatus.progress ?? 12}%` }}
                />
              </div>
            )}

            {incomingGroups.length > 0 ? (
              <div className="border-t border-border/60 pt-3">
                <p className="mb-2.5 text-xs font-medium text-muted-foreground">
                  What&apos;s new in v{updateStatus.version}
                </p>
                <ReleaseGroupsList groups={incomingGroups} />
              </div>
            ) : (
              updateStatus.phase !== "downloading" && (
                <p className="text-xs text-muted-foreground">
                  Release notes are available on GitHub Releases.
                </p>
              )
            )}
            {isMobile && updateStatus.phase === "available" && updateStatus.downloadUrl && (
              <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isBusy}
                  onClick={onCheckForUpdates}
                  className="h-9 text-xs sm:h-8 pointer-coarse:min-h-10"
                >
                  Re-check
                </Button>
                <a
                  href={RELEASES_PAGE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-medium text-muted-foreground underline-offset-4 hover:text-brand-purple hover:underline"
                >
                  View all releases
                </a>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Current release changelog */}
      <div className="flex flex-col gap-3.5 py-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-semibold text-foreground">
            Changes in v{currentRelease?.version ?? appVersion}
          </h3>
          {currentRelease?.date && (
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {currentRelease.date}
            </span>
          )}
        </div>
        <ReleaseGroupsList groups={currentRelease?.groups ?? []} />
      </div>

      {/* Collapsible earlier releases */}
      {earlierReleases.length > 0 && (
        <div className="pt-2">
          <button
            type="button"
            aria-expanded={showEarlier}
            onClick={() => setShowEarlier((prev) => !prev)}
            className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-1 py-2.5 text-left text-[13px] font-medium text-foreground transition-colors hover:text-brand-purple focus-visible:outline-2 focus-visible:outline-brand-purple motion-reduce:transition-none pointer-coarse:min-h-10"
          >
            <span>Earlier releases ({earlierReleases.length})</span>
            <PikaIcon
              icon={showEarlier ? ChevronDownIcon : ChevronRightIcon}
              className="size-4 text-muted-foreground"
              aria-hidden="true"
            />
          </button>

          {showEarlier && (
            <div className="flex flex-col divide-y divide-border/60 pt-1">
              {earlierReleases.map((release) => (
                <div key={release.tag} className="flex flex-col gap-2.5 py-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-heading text-xs font-semibold text-foreground tabular-nums">
                      v{release.version}
                    </span>
                    {release.date && (
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {release.date}
                      </span>
                    )}
                  </div>
                  <ReleaseGroupsList groups={release.groups} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
