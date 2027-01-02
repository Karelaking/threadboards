/**
 * Runtime/build environment helpers for single-repo Web + Tauri (desktop & mobile) support.
 */

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function isStaticAppTarget(): boolean {
  if (process.env.NEXT_PUBLIC_BUILD_TARGET === "tauri" || isTauriRuntime()) return true;
  if (typeof window === "undefined") return false;

  const protocol = window.location.protocol.toLowerCase();
  const hostname = window.location.hostname.toLowerCase();
  return hostname === "tauri.localhost" || (protocol === "tauri:" && hostname === "localhost");
}

export function isMobileTauri(): boolean {
  if (!isTauriRuntime() || typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
}
