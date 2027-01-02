import { isMobileTauri, isTauriRuntime } from "@/lib/platform";
import {
  formatUpdaterError as formatUpdaterErrorCore,
  isNewerSemver,
  normalizeMobileRelease,
  type MobileReleasePayload,
  type MobileReleaseUpdate,
} from "@/lib/auto-updater-core";

const UPDATE_CHECK_TIMEOUT_MS = 10_000;

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      reject(new Error(message));
    }, ms);
    promise.then(
      (value) => {
        globalThis.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        globalThis.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export type UpdateStatus =
  | { phase: "idle" }
  | { phase: "checking" }
  | { phase: "up-to-date" }
  | { phase: "available"; version: string; notes?: string; downloadUrl?: string; apkName?: string }
  | { phase: "downloading"; version: string; progress: number | null }
  | { phase: "ready"; version: string; notes?: string }
  | { phase: "error"; message: string };

export type { MobileReleaseUpdate } from "@/lib/auto-updater-core";

export interface PendingDesktopUpdate {
  version: string;
  notes?: string;
  date?: string;
  download: (onProgress?: (percent: number | null) => void) => Promise<void>;
  install: () => Promise<void>;
}

export function isAutoUpdaterAvailable(): boolean {
  // Desktop-only plugin: Android & iOS cannot self-update binaries via tauri-plugin-updater.
  return isTauriRuntime() && !isMobileTauri();
}

export function isMobileUpdateCheckAvailable(): boolean {
  return isMobileTauri();
}

export { isNewerSemver };

/**
 * Checks GitHub Releases for a newer Android/mobile release using the WebView's native HTTPS
 * stack (Android's system TLS store, hard 10-second AbortController timeout). Avoids invoking
 * Rust's `reqwest`/`rustls-platform-verifier`, which aborts on Android without JNI verifier init.
 */
export async function checkForMobileRelease(
  currentVersion: string,
): Promise<MobileReleaseUpdate | null> {
  if (!isMobileTauri()) return null;

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), UPDATE_CHECK_TIMEOUT_MS);
  try {
    const resp = await fetch(
      "https://api.github.com/repos/Karelaking/threadboards/releases/latest",
      {
        headers: { Accept: "application/vnd.github+json" },
        signal: controller.signal,
        cache: "no-store",
      },
    );
    if (!resp.ok) {
      throw new Error(`GitHub Releases returned HTTP ${resp.status}. Please try again shortly.`);
    }
    const json = (await resp.json()) as MobileReleasePayload;
    return normalizeMobileRelease(json, currentVersion);
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error("Update check timed out. Check your internet connection and try again.");
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export function formatUpdaterError(err: unknown): string {
  return formatUpdaterErrorCore(err);
}

/**
 * Checks GitHub Releases for a newer signed Threadboard desktop update.
 * Uses dynamic imports so web/mobile bundles never load desktop updater plugins.
 */
export async function checkForDesktopUpdate(): Promise<PendingDesktopUpdate | null> {
  if (!isAutoUpdaterAvailable()) return null;

  const { check } = await import("@tauri-apps/plugin-updater");
  const update = await withTimeout(
    check(),
    UPDATE_CHECK_TIMEOUT_MS,
    "Update check timed out. Check your internet connection and try again.",
  );
  if (!update) return null;

  return {
    version: update.version,
    notes: update.body ?? undefined,
    date: update.date ?? undefined,
    async download(onProgress) {
      let downloaded = 0;
      let total = 0;
      await update.download((event) => {
        if (event.event === "Started") {
          total = event.data.contentLength ?? 0;
          onProgress?.(total > 0 ? 0 : null);
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          if (total > 0) {
            onProgress?.(Math.min(100, Math.round((downloaded / total) * 100)));
          } else {
            onProgress?.(null);
          }
        } else if (event.event === "Finished") {
          onProgress?.(100);
        }
      });
    },
    async install() {
      await update.install();
    },
  };
}

/**
 * Flushes any pending user edits, installs the already-downloaded update, and relaunches.
 */
export async function installAndRelaunchUpdate(
  update: PendingDesktopUpdate,
  onBeforeInstall?: () => Promise<boolean | void>,
): Promise<boolean> {
  if (onBeforeInstall) {
    const flushed = await onBeforeInstall();
    if (flushed === false) {
      return false;
    }
  }
  await update.install();
  const { relaunch } = await import("@tauri-apps/plugin-process");
  await relaunch();
  return true;
}

/**
 * Checks silently, downloads in the background, and returns the ready update handle.
 */
export async function downloadLatestUpdateSilently(
  onStatus?: (status: UpdateStatus) => void,
): Promise<PendingDesktopUpdate | null> {
  if (!isAutoUpdaterAvailable()) return null;

  onStatus?.({ phase: "checking" });
  const update = await checkForDesktopUpdate();
  if (!update) {
    onStatus?.({ phase: "up-to-date" });
    return null;
  }

  onStatus?.({ phase: "downloading", version: update.version, progress: 0 });
  await update.download((progress) => {
    onStatus?.({ phase: "downloading", version: update.version, progress });
  });
  onStatus?.({ phase: "ready", version: update.version, notes: update.notes });
  return update;
}
