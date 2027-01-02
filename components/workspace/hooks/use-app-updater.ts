"use client";

import * as React from "react";

import {
  checkForMobileRelease,
  downloadLatestUpdateSilently,
  formatUpdaterError,
  installAndRelaunchUpdate,
  isAutoUpdaterAvailable,
  isMobileUpdateCheckAvailable,
  type PendingDesktopUpdate,
  type UpdateStatus,
} from "@/lib/auto-updater";
import { flushManagedMapPersist } from "@/lib/modus-vault";
import { getDesktopAppVersion } from "@/lib/release-changelog";

interface UseAppUpdaterOptions {
  autoCheckUpdates: boolean;
  flushPendingSave: () => Promise<boolean>;
}

export interface UseAppUpdaterResult {
  updateStatus: UpdateStatus;
  updateBannerDismissed: boolean;
  updateInstalling: boolean;
  dismissBanner: () => void;
  checkForUpdates: () => Promise<void>;
  restartAndUpdate: () => Promise<void>;
}

/**
 * Manages desktop auto-updating (tauri-plugin-updater) and mobile release checks
 * (WebView fetch against GitHub Releases with a 10-second timeout).
 */
export function useAppUpdater({
  autoCheckUpdates,
  flushPendingSave,
}: UseAppUpdaterOptions): UseAppUpdaterResult {
  const [updateStatus, setUpdateStatus] = React.useState<UpdateStatus>({ phase: "idle" });
  const [updateBannerDismissed, setUpdateBannerDismissed] = React.useState(false);
  const [updateInstalling, setUpdateInstalling] = React.useState(false);
  const pendingUpdateRef = React.useRef<PendingDesktopUpdate | null>(null);

  const checkForUpdates = React.useCallback(async () => {
    setUpdateBannerDismissed(false);
    if (isMobileUpdateCheckAvailable()) {
      setUpdateStatus({ phase: "checking" });
      try {
        const currentVersion = await getDesktopAppVersion();
        const release = await checkForMobileRelease(currentVersion);
        if (!release) {
          setUpdateStatus({ phase: "up-to-date" });
          return;
        }
        setUpdateStatus({
          phase: "available",
          version: release.version,
          notes: release.notes,
          downloadUrl: release.apkUrl ?? release.htmlUrl,
          apkName: release.apkName,
        });
      } catch (err) {
        setUpdateStatus({ phase: "error", message: formatUpdaterError(err) });
      }
      return;
    }
    if (!isAutoUpdaterAvailable()) return;
    try {
      const downloaded = await downloadLatestUpdateSilently(setUpdateStatus);
      if (downloaded) {
        pendingUpdateRef.current = downloaded;
      }
    } catch (err) {
      setUpdateStatus({ phase: "error", message: formatUpdaterError(err) });
    }
  }, []);

  const restartAndUpdate = React.useCallback(async () => {
    const update = pendingUpdateRef.current;
    if (!update || updateInstalling) return;
    setUpdateInstalling(true);
    try {
      const ok = await installAndRelaunchUpdate(update, async () => {
        const flushed = await flushPendingSave();
        await flushManagedMapPersist().catch(() => undefined);
        return flushed;
      });
      if (!ok) {
        setUpdateStatus({
          phase: "error",
          message: "Could not save your current note before updating. Please retry saving first.",
        });
      }
    } catch (err) {
      setUpdateStatus({ phase: "error", message: formatUpdaterError(err) });
    } finally {
      setUpdateInstalling(false);
    }
  }, [flushPendingSave, updateInstalling]);

  React.useEffect(() => {
    const canAutoCheck = isAutoUpdaterAvailable() || isMobileUpdateCheckAvailable();
    if (!canAutoCheck || !autoCheckUpdates) return;
    let cancelled = false;
    const runSilentCheck = async () => {
      try {
        if (isMobileUpdateCheckAvailable()) {
          const currentVersion = await getDesktopAppVersion();
          const release = await checkForMobileRelease(currentVersion);
          if (!cancelled && release) {
            setUpdateStatus({
              phase: "available",
              version: release.version,
              notes: release.notes,
              downloadUrl: release.apkUrl ?? release.htmlUrl,
              apkName: release.apkName,
            });
            setUpdateBannerDismissed(false);
          } else if (!cancelled) {
            setUpdateStatus((prev) => (prev.phase === "available" ? prev : { phase: "idle" }));
          }
          return;
        }
        const downloaded = await downloadLatestUpdateSilently((next) => {
          if (!cancelled) setUpdateStatus(next);
        });
        if (!cancelled && downloaded) {
          pendingUpdateRef.current = downloaded;
          setUpdateBannerDismissed(false);
        } else if (!cancelled) {
          // Never leave the UI stuck on "checking" after a silent no-update/error.
          setUpdateStatus((prev) =>
            prev.phase === "ready" || prev.phase === "available" || prev.phase === "downloading"
              ? prev
              : { phase: "idle" },
          );
        }
      } catch {
        // Silent background check: never interrupt users when offline, unsigned, or
        // when updater endpoints/artifacts are not configured for this build.
        if (!cancelled) {
          setUpdateStatus((prev) =>
            prev.phase === "ready" || prev.phase === "available" || prev.phase === "downloading"
              ? prev
              : { phase: "idle" },
          );
        }
      }
    };
    let idleHandle: number | null = null;
    const startupTimer = window.setTimeout(() => {
      if (typeof window.requestIdleCallback === "function") {
        idleHandle = window.requestIdleCallback(
          () => {
            void runSilentCheck();
          },
          { timeout: 4_000 },
        );
      } else {
        void runSilentCheck();
      }
    }, 5_000);
    const intervalId = window.setInterval(
      () => {
        void runSilentCheck();
      },
      6 * 60 * 60 * 1000,
    );
    return () => {
      cancelled = true;
      window.clearTimeout(startupTimer);
      if (idleHandle !== null && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleHandle);
      }
      window.clearInterval(intervalId);
    };
  }, [autoCheckUpdates]);

  const dismissBanner = React.useCallback(() => setUpdateBannerDismissed(true), []);

  return {
    updateStatus,
    updateBannerDismissed,
    updateInstalling,
    dismissBanner,
    checkForUpdates,
    restartAndUpdate,
  };
}
