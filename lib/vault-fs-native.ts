import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

import { isTauriRuntime } from "@/lib/platform";

export interface NativeVaultFileRead {
  path: string;
  content: string;
  size: number;
  mtime_ms: number;
  hash: string;
}

export interface NativeVaultWriteOptions {
  expected_mtime_ms?: number;
  expected_hash?: string;
  abort_on_conflict?: boolean;
  snapshot_before_overwrite?: boolean;
  encrypt_history?: boolean;
  label?: string;
}

export interface NativeVaultWriteResult {
  path: string;
  size: number;
  mtime_ms: number;
  hash: string;
  conflict_detected: boolean;
  written: boolean;
}

export interface NativeVaultChangeBatch {
  root: string;
  updated: string[];
  removed: string[];
}

export interface NativeStatResult {
  kind: "file" | "directory";
  size: number;
  mtime_ms: number;
}

export function isVaultFsNativeAvailable(): boolean {
  return isTauriRuntime();
}

export async function vaultReadFileNative(
  root: string,
  relPath: string,
): Promise<NativeVaultFileRead> {
  return invoke<NativeVaultFileRead>("vault_read_file_native", { root, relPath });
}

export async function vaultReadFilesBatchNative(
  root: string,
  relPaths: string[],
): Promise<NativeVaultFileRead[]> {
  return invoke<NativeVaultFileRead[]>("vault_read_files_batch_native", { root, relPaths });
}

export async function vaultWriteFileNative(
  root: string,
  relPath: string,
  content: string,
  options?: NativeVaultWriteOptions,
): Promise<NativeVaultWriteResult> {
  return invoke<NativeVaultWriteResult>("vault_write_file_native", {
    root,
    relPath,
    content,
    options: options ?? null,
  });
}

export async function vaultCreateFileNative(
  root: string,
  relPath: string,
  content: string,
  encryptHistory = true,
): Promise<NativeVaultWriteResult> {
  return invoke<NativeVaultWriteResult>("vault_create_file_native", {
    root,
    relPath,
    content,
    encryptHistory,
  });
}

export async function vaultRenameMoveNative(
  root: string,
  fromRel: string,
  toRel: string,
  encryptHistory = true,
): Promise<string> {
  return invoke<string>("vault_rename_move_native", {
    root,
    fromRel,
    toRel,
    encryptHistory,
  });
}

export async function vaultDeleteEntryNative(
  root: string,
  relPath: string,
  encryptHistory = true,
): Promise<void> {
  await invoke("vault_delete_entry_native", { root, relPath, encryptHistory });
}

export async function vaultListFoldersNative(root: string): Promise<string[]> {
  return invoke<string[]>("vault_list_folders_native", { root });
}

export async function vaultStatNative(
  root: string,
  relPath = "",
): Promise<NativeStatResult | null> {
  return invoke<NativeStatResult | null>("vault_stat_native", { root, relPath });
}

export async function vaultWatchStart(
  root: string,
  options?: { debounceMs?: number; encryptHistory?: boolean },
): Promise<void> {
  await invoke("vault_watch_start", {
    root,
    debounceMs: options?.debounceMs ?? 350,
    encryptHistory: options?.encryptHistory ?? true,
  });
}

export async function vaultWatchStop(): Promise<void> {
  await invoke("vault_watch_stop");
}

export async function listenVaultChanged(
  onBatch: (batch: NativeVaultChangeBatch) => void,
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<NativeVaultChangeBatch>("vault:changed", (event) => {
    onBatch(event.payload);
  });
}
