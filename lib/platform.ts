/**
 * Runtime/build environment helpers for single-repo Web + Tauri (desktop & mobile) support.
 */

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function isStaticAppTarget(): boolean {
  return process.env.NEXT_PUBLIC_BUILD_TARGET === "tauri" || isTauriRuntime();
}

export function isMobileTauri(): boolean {
  if (!isTauriRuntime() || typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
}
