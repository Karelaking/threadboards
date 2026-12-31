"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  AndroidIcon,
  AppleLogoIcon,
  CheckTickCircleIcon,
  ChevronDownIcon,
  DownloadBarDownIcon,
  ExternalLinkSquareIcon,
  LaptopIcon,
  PhoneIcon,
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

function fetchLatestReleaseOnce(): Promise<LatestReleasePayload | null> {
  if (cachedReleasePayload) return Promise.resolve(cachedReleasePayload);
  if (!sharedReleasePromise) {
    sharedReleasePromise = fetch("/api/latest-release", {
      headers: { Accept: "application/json" },
    })
      .then(async (res) => {
        if (!res.ok) return null;
        const data = (await res.json()) as LatestReleasePayload;
        if (!data?.version || !Array.isArray(data.assets)) return null;
        cachedReleasePayload = data;
        return data;
      })
      .catch(() => null);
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
} {
  const [platform, setPlatform] = React.useState<ClientPlatformInfo>(UNKNOWN_PLATFORM);
  const [release, setRelease] = React.useState<LatestReleasePayload | null>(null);
  const [ready, setReady] = React.useState(false);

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

  const resolved = React.useMemo(
    () => resolveDownloadForPlatform(release, platform),
    [release, platform],
  );

  return { platform, release, resolved, ready };
}

export function AllDownloadsMenuContent({
  release,
  recommendedAssetName,
  align = "center",
}: {
  release: LatestReleasePayload | null;
  recommendedAssetName?: string | null;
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
      className="w-80 max-w-[calc(100vw-2rem)] rounded-xl bg-popover p-2 text-popover-foreground shadow-lg"
    >
      <div className="flex items-center justify-between gap-2 px-2.5 pt-1.5 pb-2">
        <p className="text-xs font-semibold tracking-tight text-foreground">
          All downloads
        </p>
        {release?.version ? (
          <span className="rounded-md bg-surface px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
            v{release.version}
          </span>
        ) : null}
      </div>

      {groups.length > 0 ? (
        <div className="max-h-80 space-y-2 overflow-y-auto px-0.5 pb-1">
          {groups.map((group) => (
            <div key={group.os} className="space-y-0.5">
              <div className="flex items-center gap-1.5 px-2 pt-1 pb-0.5 text-[11px] font-medium text-muted-foreground">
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
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-lg px-2 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple motion-reduce:transition-none",
                      isRecommended
                        ? "bg-brand-purple-soft text-foreground hover:bg-brand-purple/18"
                        : "text-foreground hover:bg-surface",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-medium">{asset.format}</span>
                        {archText ? (
                          <span className="shrink-0 text-[11px] text-muted-foreground">
                            {archText}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {isRecommended ? (
                        <PikaIcon
                          icon={CheckTickCircleIcon}
                          className="size-3.5 text-brand-purple"
                          aria-label="Recommended for your device"
                        />
                      ) : null}
                      {sizeText ? (
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          {sizeText}
                        </span>
                      ) : null}
                    </div>
                  </a>
                );
              })}
            </div>
          ))}
        </div>
      ) : (
        <div className="px-2.5 py-3 text-xs text-muted-foreground">
          Browse installers for Windows, macOS, Linux, Android, and iOS on GitHub Releases.
        </div>
      )}

      <div className="mt-1 border-t border-border/70 pt-1.5">
        <a
          href={RELEASES_ALL_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-between rounded-lg px-2.5 py-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple motion-reduce:transition-none"
        >
          <span>View all releases on GitHub</span>
          <PikaIcon icon={ExternalLinkSquareIcon} className="size-3.5" aria-hidden="true" />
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
  const { platform, release, resolved } = useAutoDownload();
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
                className="inline-flex w-10 shrink-0 cursor-pointer items-center justify-center text-brand-purple-foreground transition-colors hover:bg-black/10 focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:outline-none focus-visible:ring-inset motion-reduce:transition-none dark:hover:bg-white/10"
              />
            }
          >
            <PikaIcon icon={ChevronDownIcon} className="size-4" aria-hidden="true" />
          </PopoverTrigger>
          <AllDownloadsMenuContent
            release={release}
            recommendedAssetName={resolved.asset?.name}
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
  const { release, resolved } = useAutoDownload();

  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={label}
            className={cn(
              "inline-flex min-h-11 cursor-pointer items-center gap-1 py-2 text-sm font-medium text-muted-foreground underline decoration-border underline-offset-4 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-purple motion-reduce:transition-none",
              className,
            )}
          />
        }
      >
        <span>{label}</span>
        <PikaIcon icon={ChevronDownIcon} className="size-3.5" aria-hidden="true" />
      </PopoverTrigger>
      <AllDownloadsMenuContent
        release={release}
        recommendedAssetName={resolved.asset?.name}
        align="center"
      />
    </Popover>
  );
}
