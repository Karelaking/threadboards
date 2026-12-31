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
import { isAutoUpdaterAvailable, type UpdateStatus } from "@/lib/auto-updater";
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
    <div className="flex flex-col gap-3">
      {groups.map((group) => (
        <div key={group.name} className="flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5">
            <h4 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
              {group.name}
            </h4>
            <span className="font-mono text-[11px] text-muted-foreground/75 tabular-nums">
              {group.items.length}
            </span>
          </div>
          <ul className="flex flex-col gap-1.5">
            {group.items.map((item, idx) => (
              <li
                key={`${group.name}-${idx}-${item.message}`}
                className="flex items-start gap-2 text-xs leading-relaxed text-foreground/90"
              >
                <span
                  className="mt-2 size-1 shrink-0 rounded-full bg-brand-purple/70"
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 text-pretty">
                  {item.breaking && (
                    <Badge
                      variant="destructive"
                      className="mr-1.5 h-4 px-1.5 text-[11px] font-medium"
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
 * Dedicated Settings page for Updates & Version:
 * - Current version, channel, release date, and runtime
 * - Manual Check for updates button + auto-download preference
 * - Incoming update card with changelog notes (parsed from updater `latest.json`)
 * - Current version & earlier release changelogs (generated from git history)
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

  React.useEffect(() => {
    let cancelled = false;
    void getDesktopAppVersion().then((version) => {
      if (!cancelled) setAppVersion(version);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const currentRelease = React.useMemo(
    () => getLocalReleaseNotes(appVersion),
    [appVersion],
  );
  const earlierReleases = React.useMemo(
    () => getAllLocalReleases().filter((r) => r.version !== currentRelease?.version),
    [currentRelease?.version],
  );
  const incomingGroups = React.useMemo(() => {
    if (
      updateStatus?.phase === "available" ||
      updateStatus?.phase === "ready"
    ) {
      return parseMarkdownReleaseNotes(updateStatus.notes);
    }
    return [];
  }, [updateStatus]);

  const isBusy =
    updateStatus?.phase === "checking" || updateStatus?.phase === "downloading";
  const hasIncoming =
    updateStatus?.phase === "available" ||
    updateStatus?.phase === "downloading" ||
    updateStatus?.phase === "ready";
  const channel = isPrereleaseVersion(appVersion) ? "Prerelease" : "Stable";

  return (
    <div className="flex flex-col gap-3.5">
      {/* Current version & manual check controls */}
      <div className="flex flex-col gap-3 rounded-xl border border-border/80 bg-surface/60 p-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-heading text-base font-semibold text-foreground tabular-nums">
                Threadboard v{appVersion}
              </span>
              <Badge variant="secondary" className="text-[11px] font-medium">
                {channel}
              </Badge>
              <Badge variant="outline" className="text-[11px] font-normal">
                {isDesktop ? "Desktop" : "Web"}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {currentRelease?.date
                ? `Released ${currentRelease.date}`
                : "Local-first workspace"}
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
              className="h-8 gap-1.5 rounded-lg bg-brand-purple px-3 text-xs text-brand-purple-foreground hover:bg-brand-purple/90"
            >
              <PikaIcon icon={RefreshIcon} className="size-3.5" aria-hidden="true" />
              <span>Restart to update</span>
            </Button>
          ) : (
            isDesktop &&
            onCheckForUpdates && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isBusy}
                onClick={onCheckForUpdates}
                className="h-8 gap-1.5 rounded-lg text-xs"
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
          ) : !isDesktop ? (
            <span className="text-[11px] text-muted-foreground">
              Automatic updates are available in the Threadboard desktop app.
            </span>
          ) : null}
        </div>

        {isDesktop && (
          <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-3">
            <div className="flex flex-col">
              <Label
                htmlFor="settings-auto-updates-page"
                className="cursor-pointer text-xs font-medium text-foreground"
              >
                Automatically download updates
              </Label>
              <span className="text-[11px] text-muted-foreground">
                Downloads signed releases in the background and saves unsaved notes before restart.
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

      {/* Incoming update card & changelog */}
      {hasIncoming && updateStatus && (
        <div className="flex flex-col gap-3 rounded-xl border border-brand-purple/40 bg-brand-purple-soft/35 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <PikaIcon
                icon={
                  updateStatus.phase === "ready" ? SparkleAi01Icon : DownloadBarDownIcon
                }
                className="size-4 text-brand-purple"
                aria-hidden="true"
              />
              <h3 className="text-xs font-semibold text-foreground">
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
            <div className="border-t border-border/60 pt-2.5">
              <p className="mb-2 text-[11px] font-medium text-muted-foreground">
                What&apos;s new in v{updateStatus.version}
              </p>
              <ReleaseGroupsList groups={incomingGroups} />
            </div>
          ) : (
            updateStatus.phase !== "downloading" && (
              <p className="text-xs text-muted-foreground">
                Release notes will be available on GitHub Releases once published.
              </p>
            )
          )}
        </div>
      )}

      {/* Current version changelog (from git history) */}
      <div className="flex flex-col gap-3 rounded-xl border border-border/80 bg-card p-3.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-foreground">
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
        <div className="rounded-xl border border-border/80 bg-surface/40">
          <button
            type="button"
            aria-expanded={showEarlier}
            onClick={() => setShowEarlier((prev) => !prev)}
            className="flex w-full cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-foreground transition-colors hover:bg-surface/80 focus-visible:outline-2 focus-visible:outline-brand-purple"
          >
            <span>Earlier releases ({earlierReleases.length})</span>
            <PikaIcon
              icon={showEarlier ? ChevronDownIcon : ChevronRightIcon}
              className="size-3.5 text-muted-foreground"
              aria-hidden="true"
            />
          </button>

          {showEarlier && (
            <div className="flex flex-col gap-4 border-t border-border/70 px-3.5 py-3">
              {earlierReleases.map((release) => (
                <div key={release.tag} className="flex flex-col gap-2">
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
