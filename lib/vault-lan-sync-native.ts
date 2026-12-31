"use client";

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

import { isTauriRuntime } from "@/lib/platform";

export type LanSyncStatus = "idle" | "running" | "error";
export type LanSyncPeerState = "connected" | "syncing" | "paired" | "offline";

export interface LanSyncPeerSnapshot {
  device_id: string;
  device_name: string;
  fingerprint: string;
  state: LanSyncPeerState;
  addr: string | null;
  last_sync_at: string | null;
  files_synced: number;
  last_error: string | null;
}

export interface LanSyncDiscoveredPeer {
  device_id: string;
  device_name: string;
  addr: string;
  fingerprint: string;
  already_paired: boolean;
  same_vault: boolean;
}

export interface LanSyncPairingInfo {
  pin: string;
  qr_payload: string;
  addr: string;
  expires_at_ms: number;
  attempts_left: number;
}

export interface LanSyncStateSnapshot {
  status: LanSyncStatus;
  vault_id: string | null;
  vault_hash: string | null;
  device_id: string;
  device_name: string;
  fingerprint: string;
  listen_addr: string | null;
  discovery_active: boolean;
  peers: LanSyncPeerSnapshot[];
  discovered: LanSyncDiscoveredPeer[];
  active_pairing: LanSyncPairingInfo | null;
  last_sync_at: string | null;
  last_error: string | null;
  conflicts: string[];
}

export interface LanSyncQrPayload {
  v: number;
  a: string;
  p: string;
  s: string;
  v_h: string;
  id: string;
  n: string;
}

export function isLanSyncNativeAvailable(): boolean {
  return isTauriRuntime();
}

export function emptyLanSyncState(): LanSyncStateSnapshot {
  return {
    status: "idle",
    vault_id: null,
    vault_hash: null,
    device_id: "",
    device_name: "This device",
    fingerprint: "",
    listen_addr: null,
    discovery_active: false,
    peers: [],
    discovered: [],
    active_pairing: null,
    last_sync_at: null,
    last_error: null,
    conflicts: [],
  };
}

export function parseLanSyncQr(raw: string): LanSyncQrPayload | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("TB2:")) return null;
  try {
    const parsed = JSON.parse(trimmed.slice(4)) as Partial<LanSyncQrPayload>;
    if (
      parsed.v !== 2 ||
      typeof parsed.a !== "string" ||
      !parsed.a.trim() ||
      typeof parsed.p !== "string" ||
      !/^\d{6}$/.test(parsed.p) ||
      typeof parsed.s !== "string" ||
      !/^[0-9a-fA-F]{64}$/.test(parsed.s) ||
      typeof parsed.v_h !== "string" ||
      !parsed.v_h.trim() ||
      typeof parsed.id !== "string" ||
      !parsed.id.trim() ||
      typeof parsed.n !== "string"
    ) {
      return null;
    }
    return parsed as LanSyncQrPayload;
  } catch {
    return null;
  }
}

export function formatPairingPin(pin: string): string {
  const digits = pin.replace(/\D/g, "").slice(0, 6);
  if (digits.length <= 3) return digits;
  return `${digits.slice(0, 3)} ${digits.slice(3)}`;
}

export async function lanSyncStart(
  vaultId: string,
  vaultRoot: string,
): Promise<LanSyncStateSnapshot> {
  return invoke<LanSyncStateSnapshot>("lan_sync_start", { vaultId, vaultRoot });
}

export async function lanSyncStop(): Promise<void> {
  await invoke("lan_sync_stop");
}

export async function lanSyncGetState(): Promise<LanSyncStateSnapshot> {
  return invoke<LanSyncStateSnapshot>("lan_sync_get_state");
}

export async function lanSyncNow(): Promise<void> {
  await invoke("lan_sync_now");
}

export async function lanSyncSetDraftPending(pending: boolean): Promise<void> {
  await invoke("lan_sync_set_draft_pending", { pending });
}

export async function lanSyncCreatePairing(): Promise<LanSyncPairingInfo> {
  return invoke<LanSyncPairingInfo>("lan_sync_create_pairing");
}

export async function lanSyncCancelPairing(): Promise<void> {
  await invoke("lan_sync_cancel_pairing");
}

export async function lanSyncPair(params: {
  addr: string;
  pin?: string;
  qrSecretHex?: string;
}): Promise<LanSyncStateSnapshot> {
  return invoke<LanSyncStateSnapshot>("lan_sync_pair", {
    addr: params.addr,
    pin: params.pin ?? null,
    qrSecretHex: params.qrSecretHex ?? null,
  });
}

export async function lanSyncRemovePeer(deviceId: string): Promise<LanSyncStateSnapshot> {
  return invoke<LanSyncStateSnapshot>("lan_sync_remove_peer", { deviceId });
}

export async function lanSyncRenameDevice(name: string): Promise<LanSyncStateSnapshot> {
  return invoke<LanSyncStateSnapshot>("lan_sync_rename_device", { name });
}

export async function lanSyncDefaultRoot(vaultId: string): Promise<string> {
  return invoke<string>("lan_sync_default_root", { vaultId });
}

export async function listenLanSyncState(
  handler: (snapshot: LanSyncStateSnapshot) => void,
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<LanSyncStateSnapshot>("lan-sync:state", (event) => {
    handler(event.payload);
  });
}
