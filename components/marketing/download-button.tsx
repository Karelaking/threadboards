"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  AndroidIcon,
  AppleLogoIcon,
  ChevronDownIcon,
  DownloadBarDownIcon,
  ExternalLinkSquareIcon,
  LaptopIcon,
  PhoneIcon,
  RefreshIcon,
} from "@pikaicons/core-free";

import { buttonVariants } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  type ClientPlatformInfo,
  detectClientPlatform,
  type DetectedOs,
  formatFileSize,
  getArchLabel,
  getTrackedDownloadHref,
  groupAssetsByOs,
  type LatestReleasePayload,
  RELEASES_ALL_URL,
  resolveDownloadForPlatform,
  type ResolvedDownload,
} from "@/lib/release-downloads";
import { cn } from "cn";

type NavIcon = React.ComponentProps<typeof PikaIcon>["icon"];

function getOsIcon(os: DetectedOs): NavIcon {
  switch (os) {
    case "macos":
      return AppleLogoIcon;
    case "android":
      return AndroidIcon;
    case "ios":
      return PhoneIcon;
    case "windows":
    case "linux":
      return LaptopIcon;
    default:
      return DownloadBarDownIcon;
  }
}

let sharedReleasePromise: Promise<LatestReleasePayload | null> | null = null;
let cachedReleasePayload: LatestReleasePayload | null = null;

function fetchLatestReleaseOnce(force = false): Promise<LatestReleasePayload | null> {
  if (!force && cachedReleasePayload) return Promise.resolve(cachedReleasePayload);
  if (force) {
    cachedReleasePayload = null;
    sharedReleasePromise = null;
  }
  if (!sharedReleasePromise) {
    sharedReleasePromise = fetch("/api/latest-release", {
      headers: { Accept: "application/json" },
    })
      .then(async (res) => {
        if (!res.ok) {
          sharedReleasePromise = null;
          return null;
        }
        const data = (await res.json()) as LatestReleasePayload;
        if (!data?.version || !Array.isArray(data.assets)) {
          sharedReleasePromise = null;
          return null;
        }
        cachedReleasePayload = data;
        return data;
      })
      .catch(() => {
        // Clear failed promise so retrying can re-fetch cleanly.
        sharedReleasePromise = null;
        return null;
      });
  }
  return sharedReleasePromise;
}

const UNKNOWN_PLATFORM: ClientPlatformInfo = { os: "unknown", arch: "unknown" };

/**
 * Detects the visitor's OS/architecture and fetches the latest GitHub release once per session.
 * Renders SSR-safe defaults until hydration finishes so there is never a hydration mismatch.
 */
export function useAutoDownload(): {
  platform: ClientPlatformInfo;
  release: LatestReleasePayload | null;
  resolved: ResolvedDownload;
  ready: boolean;
  retrying: boolean;
  retry: () => void;
} {
  const [platform, setPlatform] = React.useState<ClientPlatformInfo>(UNKNOWN_PLATFORM);
  const [release, setRelease] = React.useState<LatestReleasePayload | null>(null);
  const [ready, setReady] = React.useState(false);
  const [retrying, setRetrying] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    void Promise.all([detectClientPlatform(), fetchLatestReleaseOnce()]).then(
      ([detected, latest]) => {
        if (!active) return;
        setPlatform(detected);
        setRelease(latest);
        setReady(true);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const retry = React.useCallback(() => {
    setRetrying(true);
    void fetchLatestReleaseOnce(true).then((latest) => {
      setRelease(latest);
      setReady(true);
      setRetrying(false);
    });
  }, []);

  const resolved = React.useMemo(
    () => resolveDownloadForPlatform(release, platform),
    [release, platform],
  );

  return { platform, release, resolved, ready, retrying, retry };
}

function DownloadsSkeletonList() {
  return (
    <div aria-label="Loading installers" className="space-y-3 px-2 py-2.5">
      {[0, 1].map((groupIdx) => (
        <div key={groupIdx} className="space-y-1.5">
          <div className="h-3 w-16 animate-pulse rounded bg-surface motion-reduce:animate-none" />
          <div className="space-y-1">
            <div className="flex h-10 items-center justify-between rounded-lg bg-surface/65 px-2.5">
              <div className="h-3 w-28 animate-pulse rounded bg-foreground/8 motion-reduce:animate-none" />
              <div className="h-3 w-12 animate-pulse rounded bg-foreground/8 motion-reduce:animate-none" />
            </div>
            {groupIdx === 0 ? (
              <div className="flex h-10 items-center justify-between rounded-lg bg-surface/45 px-2.5">
                <div className="h-3 w-24 animate-pulse rounded bg-foreground/8 motion-reduce:animate-none" />
                <div className="h-3 w-12 animate-pulse rounded bg-foreground/8 motion-reduce:animate-none" />
              </div>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}

export function AllDownloadsMenuContent({
  release,
  recommendedAssetName,
  loading = false,
  retrying = false,
  onRetry,
  align = "center",
}: {
  release: LatestReleasePayload | null;
  recommendedAssetName?: string | null;
  loading?: boolean;
  retrying?: boolean;
  onRetry?: () => void;
  align?: "start" | "center" | "end";
}) {
  const groups = React.useMemo(
    () => (release ? groupAssetsByOs(release.assets) : []),
    [release],
  );

  return (
    <PopoverContent
      align={align}
      sideOffset={10}
      className="w-[min(21.5rem,calc(100vw-2rem))] gap-0 overflow-hidden rounded-xl bg-popover p-0 text-popover-foreground"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3.5 py-2.5">
        <p className="text-[13px] font-semibold tracking-tight text-foreground">
          Choose installer
        </p>
        {release?.version ? (
          <span className="rounded-md bg-surface px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
            v{release.version}
          </span>
        ) : loading ? (
          <span className="h-4.5 w-11 animate-pulse rounded-md bg-surface motion-reduce:animate-none" />
        ) : null}
      </div>

      {/* Body */}
      {loading ? (
        <DownloadsSkeletonList />
      ) : groups.length > 0 ? (
        <div
          aria-label="Available installers"
          className="max-h-80 space-y-3 overflow-y-auto overscroll-contain scroll-py-2 px-1.5 py-2.5"
        >
          {groups.map((group) => (
            <section key={group.os} aria-label={group.label} className="space-y-0.5">
              <div className="flex items-center gap-1.5 px-2 pb-1 text-[11px] font-medium text-muted-foreground">
                <PikaIcon icon={getOsIcon(group.os)} className="size-3.5" aria-hidden="true" />
                <span>{group.label}</span>
              </div>

              {group.assets.map((asset) => {
                const isRecommended = asset.name === recommendedAssetName;
                const archText = getArchLabel(asset.os, asset.arch);
                const sizeText = formatFileSize(asset.size);
                return (
                  <a
                    key={asset.name}
                    href={getTrackedDownloadHref(asset)}
                    title={asset.name}
                    className={cn(
                      "group flex min-h-10 items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-[background-color,transform] duration-150 active:scale-[0.99] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-purple pointer-coarse:min-h-11 motion-reduce:transition-none motion-reduce:active:transform-none",
                      isRecommended
                        ? "bg-brand-purple-soft text-foreground hover:bg-brand-purple/15"
                        : "text-foreground hover:bg-surface",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[12.5px] font-medium leading-tight">
                          {asset.format}
                        </span>
                        {isRecommended ? (
                          <span className="shrink-0 rounded px-1 py-px text-[11px] font-medium leading-tight text-brand-purple">
                            Recommended
                          </span>
                        ) : null}
                      </div>
                      {archText ? (
                        <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">
                          {archText}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {sizeText ? (
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          {sizeText}
                        </span>
                      ) : null}
                      <PikaIcon
                        icon={DownloadBarDownIcon}
                        className={cn(
                          "size-3.5 shrink-0 transition-opacity duration-150 motion-reduce:transition-none",
                          isRecommended
                            ? "text-brand-purple opacity-100"
                            : "text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100",
                        )}
                        aria-hidden="true"
                      />
                    </div>
                  </a>
                );
              })}
            </section>
          ))}
        </div>
      ) : (
        <div className="space-y-2.5 px-3.5 py-4 text-xs text-muted-foreground">
          <p className="leading-relaxed">
            Could not load the latest installer list right now. You can retry or browse every
            platform directly on GitHub Releases.
          </p>
          {onRetry ? (
            <button
              type="button"
              disabled={retrying}
              onClick={onRetry}
              className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-[11px] font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-brand-purple disabled:opacity-60 pointer-coarse:min-h-10 motion-reduce:transition-none"
            >
              <PikaIcon
                icon={RefreshIcon}
                className={cn("size-3", retrying && "animate-spin motion-reduce:animate-none")}
                aria-hidden="true"
              />
              <span>{retrying ? "Refreshing…" : "Retry"}</span>
            </button>
          ) : null}
        </div>
      )}

      {/* Footer */}
      <div className="border-t border-border/70 px-1.5 py-1.5">
        <a
          href={RELEASES_ALL_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-h-8 items-center justify-between rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-purple pointer-coarse:min-h-10 motion-reduce:transition-none"
        >
          <span>View all releases on GitHub</span>
          <PikaIcon icon={ExternalLinkSquareIcon} className="size-3.5" aria-hidden="true" />
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </div>
    </PopoverContent>
  );
}

/**
 * Primary Hero download split-pill: auto-detects OS and CPU architecture for the main click
 * while giving every visitor one-click access to all platforms and installer formats.
 */
export function HeroDownloadSplitButton() {
  const { platform, release, resolved, ready, retrying, retry } = useAutoDownload();
  const osIcon = getOsIcon(platform.os);
  const externalFallback = !resolved.isDirectAsset;

  return (
    <div className="relative z-10 flex flex-col items-start gap-1.5 sm:items-center">
      <div className="inline-flex h-11 items-stretch overflow-hidden rounded-full bg-brand-purple text-brand-purple-foreground shadow-sm">
        <a
          href={resolved.href}
          {...(externalFallback ? { target: "_blank", rel: "noopener noreferrer" } : undefined)}
          className={cn(
            buttonVariants(),
            "h-11 gap-2 rounded-none bg-transparent pl-5 pr-3.5 text-sm font-medium text-brand-purple-foreground shadow-none hover:bg-black/10 focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-inset sm:text-base dark:hover:bg-white/10",
          )}
        >
          <PikaIcon icon={osIcon} className="size-4 shrink-0" aria-hidden="true" />
          <span className="whitespace-nowrap">{resolved.label}</span>
        </a>

        <span className="my-2 w-px bg-brand-purple-foreground/20" aria-hidden="true" />

        <Popover>
          <PopoverTrigger
            render={
              <button
                type="button"
                aria-label="Choose another platform or installer format"
                className="group/trigger inline-flex w-10 shrink-0 cursor-pointer items-center justify-center text-brand-purple-foreground transition-colors hover:bg-black/10 focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:outline-none focus-visible:ring-inset pointer-coarse:w-11 motion-reduce:transition-none dark:hover:bg-white/10"
              />
            }
          >
            <PikaIcon
              icon={ChevronDownIcon}
              className="size-4 transition-transform duration-150 group-data-popup-open/trigger:rotate-180 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </PopoverTrigger>
          <AllDownloadsMenuContent
            release={release}
            recommendedAssetName={resolved.asset?.name}
            loading={!ready}
            retrying={retrying}
            onRetry={retry}
            align="center"
          />
        </Popover>
      </div>

      <p className="text-[11px] font-medium text-muted-foreground tabular-nums">
        {resolved.sublabel}
        {resolved.isDirectAsset && !resolved.exactArchMatch ? " · compatible build" : ""}
      </p>
    </div>
  );
}

/**
 * Quiet secondary link that opens the full platform/architecture installer picker.
 */
export function AllPlatformsDownloadTrigger({
  className,
  label = "All platforms",
}: {
  className?: string;
  label?: string;
}) {
  const { release, resolved, ready, retrying, retry } = useAutoDownload();

  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={label}
            className={cn(
              "group/trigger inline-flex min-h-11 cursor-pointer items-center gap-1 py-2 text-sm font-medium text-muted-foreground underline decoration-border underline-offset-4 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-purple motion-reduce:transition-none",
              className,
            )}
          />
        }
      >
        <span>{label}</span>
        <PikaIcon
          icon={ChevronDownIcon}
          className="size-3.5 transition-transform duration-150 group-data-popup-open/trigger:rotate-180 motion-reduce:transition-none"
          aria-hidden="true"
        />
      </PopoverTrigger>
      <AllDownloadsMenuContent
        release={release}
        recommendedAssetName={resolved.asset?.name}
        loading={!ready}
        retrying={retrying}
        onRetry={retry}
        align="center"
      />
    </Popover>
  );
}
