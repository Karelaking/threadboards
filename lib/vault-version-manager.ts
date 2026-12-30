"use client";

/**
 * Local encrypted version manager for Threadboard vault nodes.
 *
 * Modeled on Obsidian's core `file-recovery` plugin (IndexedDB `<appId>-backup`,
 * `{path, ts, data}` records, `intervalMinutes: 5`, `keepDays: 7`, pending-file
 * resave, `forceAdd` on restore, `diff`/`history` CLI) and Sync's encrypted
 * history transport (scrypt/HKDF key derivation + AES-GCM sealed blobs).
 *
 * Unlike Obsidian's local File Recovery (which stores raw plaintext strings),
 * every snapshot here is deflate-compressed and sealed with AES-256-GCM under a
 * per-vault key, content-addressed by the plaintext SHA-256 so identical
 * versions are deduplicated across all nodes.
 */

import { deflate, inflate } from "pako";
import { isSafeVaultPath, safeJsonParseObject } from "@/lib/utils";

export const VERSION_CONFIG_DIR_NAME = ".threadboard";
export const VERSION_HISTORY_DIR_NAME = "history";
export const VERSION_OBJECTS_DIR_NAME = "objects";
export const VERSION_INDEX_FILE_NAME = "index.enc";
export const VERSION_KEY_FILE_NAME = ".key";
export const VERSION_LEGACY_INDEX_FILE_NAME = "index.json";

export const VERSION_AUTO_INTERVAL_MS = 5 * 60 * 1_000;
export const VERSION_RESAVE_INTERVAL_MS = 60 * 1_000;
export const VERSION_CLEANUP_INTERVAL_MS = 60 * 60 * 1_000;
export const VERSION_KEEP_DAYS = 7;
export const VERSION_MAX_PER_NODE = 30;
export const VERSION_LABEL_MAX_LENGTH = 60;

const ENVELOPE_MAGIC = [0x54, 0x42, 0x56, 0x48]; // "TBVH"
const ENVELOPE_VERSION = 1;
const ENVELOPE_HEADER_BYTES = 4 + 1 + 1 + 12; // magic, version, compression mode, IV
const GCM_TAG_BYTES = 16;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;
const HKDF_INFO = "ThreadboardLocalVersionHistory:v1";
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

export interface NodeVersionEntry {
  /** SHA-256 of the plaintext snapshot; also the encrypted object file name. */
  hash: string;
  timestamp: string;
  size: number;
  /** Size of the encrypted object on disk, when known. */
  storedSize?: number;
  wordCount: number;
  label?: string;
}

interface NodeVersionIndex {
  schemaVersion: 2;
  nodes: Record<string, NodeVersionEntry[]>;
}

export interface VersionManagerContext {
  root: FileSystemDirectoryHandle;
  vaultId: string;
}

export interface VersionRecordOptions {
  manual?: boolean;
  label?: string;
  wordCount?: number;
  /** Override the automatic throttle (Obsidian `forceAdd` on restore). */
  force?: boolean;
  /** Skip the throttle while preserving exact-content dedup (used by pending resave). */
  bypassThrottle?: boolean;
  nowMs?: number;
}

export interface NodeVersionListResult {
  entries: NodeVersionEntry[];
  diskAvailable: boolean;
}

interface VersionDirs {
  historyDir: FileSystemDirectoryHandle;
  objectsDir: FileSystemDirectoryHandle;
}

interface RunState {
  queue: Promise<unknown>;
  lastAutoSnapshotMsByPath: Map<string, number>;
  pendingPaths: Set<string>;
}

const statesByVault = new Map<string, RunState>();
const cleanupTimersByVault = new Map<string, ReturnType<typeof setInterval>>();
const resaveTimersByVault = new Map<string, ReturnType<typeof setInterval>>();

function getRunState(vaultId: string): RunState {
  let state = statesByVault.get(vaultId);
  if (!state) {
    state = {
      queue: Promise.resolve(),
      lastAutoSnapshotMsByPath: new Map(),
      pendingPaths: new Set(),
    };
    statesByVault.set(vaultId, state);
  }
  return state;
}

/** Serializes read-modify-write operations on the encrypted index per vault. */
function serialize<T>(vaultId: string, task: () => Promise<T>): Promise<T> {
  const state = getRunState(vaultId);
  const next = state.queue.then(task, task);
  state.queue = next.catch(() => undefined);
  return next;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, "="));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function utf8Bytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", toArrayBuffer(utf8Bytes(value)));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function quickWordCount(content: string): number {
  const sample = content.length > 200_000 ? content.slice(0, 200_000) : content;
  const words = sample.match(/\S+/g);
  return words ? words.length : 0;
}

async function getVersionDirs(
  root: FileSystemDirectoryHandle,
  create: boolean,
): Promise<VersionDirs | null> {
  try {
    const configDir = (await root.getDirectoryHandle(VERSION_CONFIG_DIR_NAME, {
      create,
    })) as FileSystemDirectoryHandle;
    const historyDir = (await configDir.getDirectoryHandle(VERSION_HISTORY_DIR_NAME, {
      create,
    })) as FileSystemDirectoryHandle;
    const objectsDir = (await historyDir.getDirectoryHandle(VERSION_OBJECTS_DIR_NAME, {
      create,
    })) as FileSystemDirectoryHandle;
    return { historyDir, objectsDir };
  } catch {
    return null;
  }
}

/** Seals bytes in `TBVH` + version + compression flag + 12-byte IV + AES-256-GCM ciphertext||tag. */
export async function sealVersionBytes(key: CryptoKey, plaintext: Uint8Array): Promise<Uint8Array> {
  const compressed = deflate(plaintext, { level: 6 });
  const useCompression = compressed.byteLength < plaintext.byteLength;
  const body = useCompression ? compressed : plaintext;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(body),
    ),
  );

  const result = new Uint8Array(ENVELOPE_HEADER_BYTES + sealed.byteLength);
  result.set(ENVELOPE_MAGIC, 0);
  result[4] = ENVELOPE_VERSION;
  result[5] = useCompression ? 1 : 0;
  result.set(iv, 6);
  result.set(sealed, ENVELOPE_HEADER_BYTES);
  return result;
}

/** Verifies and opens an envelope produced by `sealVersionBytes`. */
export async function openVersionBytes(key: CryptoKey, envelope: Uint8Array): Promise<Uint8Array> {
  if (
    envelope.byteLength < ENVELOPE_HEADER_BYTES + GCM_TAG_BYTES ||
    envelope[0] !== ENVELOPE_MAGIC[0] ||
    envelope[1] !== ENVELOPE_MAGIC[1] ||
    envelope[2] !== ENVELOPE_MAGIC[2] ||
    envelope[3] !== ENVELOPE_MAGIC[3] ||
    envelope[4] !== ENVELOPE_VERSION ||
    (envelope[5] !== 0 && envelope[5] !== 1)
  ) {
    throw new Error("Invalid encrypted version envelope.");
  }
  const iv = envelope.subarray(6, 18);
  const sealed = envelope.subarray(ENVELOPE_HEADER_BYTES);
  let body: Uint8Array;
  try {
    body = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: toArrayBuffer(iv) },
        key,
        toArrayBuffer(sealed),
      ),
    );
  } catch {
    throw new Error("Failed to decrypt encrypted version (wrong key or corrupted data).");
  }
  return envelope[5] === 1 ? inflate(body) : body;
}

async function getOrCreateVaultKey(
  historyDir: FileSystemDirectoryHandle,
  vaultId: string,
): Promise<CryptoKey> {
  let secret: Uint8Array;
  try {
    const fh = await historyDir.getFileHandle(VERSION_KEY_FILE_NAME, { create: false });
    const encoded = (await (await fh.getFile()).text()).trim();
    if (!BASE64URL_RE.test(encoded)) throw new Error("Invalid version key file.");
    secret = fromBase64Url(encoded);
    if (secret.byteLength !== 32) throw new Error("Invalid version key length.");
  } catch (err) {
    if (
      err instanceof DOMException &&
      (err.name === "NotFoundError" || err.name === "TypeMismatchError")
    ) {
      secret = crypto.getRandomValues(new Uint8Array(32));
      const fh = await historyDir.getFileHandle(VERSION_KEY_FILE_NAME, { create: true });
      const writable = await fh.createWritable();
      await writable.write(toBase64Url(secret));
      await writable.close();
    } else {
      throw err;
    }
  }

  const baseKey = await crypto.subtle.importKey("raw", toArrayBuffer(secret), "HKDF", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: toArrayBuffer(utf8Bytes(vaultId || "threadboard-vault")),
      info: toArrayBuffer(utf8Bytes(HKDF_INFO)),
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function readEncryptedIndex(
  historyDir: FileSystemDirectoryHandle,
  key: CryptoKey,
): Promise<NodeVersionIndex> {
  try {
    const fh = await historyDir.getFileHandle(VERSION_INDEX_FILE_NAME, { create: false });
    const bytes = new Uint8Array(await (await fh.getFile()).arrayBuffer());
    const plain = await openVersionBytes(key, bytes);
    const parsed = safeJsonParseObject(new TextDecoder().decode(plain));
    if (
      !parsed ||
      parsed.schemaVersion !== 2 ||
      !parsed.nodes ||
      typeof parsed.nodes !== "object"
    ) {
      return { schemaVersion: 2, nodes: {} };
    }
    return { schemaVersion: 2, nodes: parsed.nodes as Record<string, NodeVersionEntry[]> };
  } catch {
    return { schemaVersion: 2, nodes: {} };
  }
}

async function writeEncryptedIndex(
  historyDir: FileSystemDirectoryHandle,
  key: CryptoKey,
  index: NodeVersionIndex,
): Promise<void> {
  const sealed = await sealVersionBytes(key, utf8Bytes(JSON.stringify(index)));
  const fh = await historyDir.getFileHandle(VERSION_INDEX_FILE_NAME, { create: true });
  const writable = await fh.createWritable();
  await writable.write(toArrayBuffer(sealed));
  await writable.close();
}

/** Converts a legacy plaintext `.threadboard/history` store into encrypted blobs. */
async function migrateLegacyHistory(
  dirs: VersionDirs,
  key: CryptoKey,
  index: NodeVersionIndex,
): Promise<void> {
  let legacyIndex: Record<string, unknown> | null = null;
  try {
    const fh = await dirs.historyDir.getFileHandle(VERSION_LEGACY_INDEX_FILE_NAME, {
      create: false,
    });
    legacyIndex = safeJsonParseObject(await (await fh.getFile()).text());
  } catch {
    return;
  }
  if (!legacyIndex || !legacyIndex.notes || typeof legacyIndex.notes !== "object") return;

  const legacyNotes = legacyIndex.notes as Record<string, NodeVersionEntry[]>;
  const movedHashes = new Set<string>();
  for (const [nodePath, entries] of Object.entries(legacyNotes)) {
    if (!isSafeVaultPath(nodePath) || !Array.isArray(entries)) continue;
    const kept: NodeVersionEntry[] = [];
    for (const entry of entries) {
      if (!entry || !SHA256_HEX_RE.test(entry.hash)) continue;
      try {
        const oldHandle = await dirs.objectsDir.getFileHandle(`${entry.hash}.md`, {
          create: false,
        });
        const content = await (await oldHandle.getFile()).text();
        const newBytes = await sealVersionBytes(key, utf8Bytes(content));
        const newHandle = await dirs.objectsDir.getFileHandle(`${entry.hash}.enc`, {
          create: true,
        });
        const writable = await newHandle.createWritable();
        await writable.write(toArrayBuffer(newBytes));
        await writable.close();
        movedHashes.add(entry.hash);
        kept.push({
          hash: entry.hash,
          timestamp: entry.timestamp,
          size: entry.size ?? utf8Bytes(content).byteLength,
          storedSize: newBytes.byteLength,
          wordCount: entry.wordCount ?? quickWordCount(content),
          ...(entry.label ? { label: entry.label } : {}),
        });
      } catch {
        // Missing legacy object: drop that entry rather than keeping a broken index reference.
      }
    }
    if (kept.length > 0) {
      index.nodes[nodePath] = [
        ...kept,
        ...(index.nodes[nodePath] ?? []).filter(
          (existing) => !kept.some((item) => item.hash === existing.hash),
        ),
      ].slice(0, VERSION_MAX_PER_NODE);
    }
  }
  await writeEncryptedIndex(dirs.historyDir, key, index);
  for (const hash of movedHashes) {
    try {
      await dirs.objectsDir.removeEntry(`${hash}.md`);
    } catch {
      // Already removed
    }
  }
  try {
    await dirs.historyDir.removeEntry(VERSION_LEGACY_INDEX_FILE_NAME);
  } catch {
    // Already removed
  }
}

async function loadIndex(
  ctx: VersionManagerContext,
  dirs: VersionDirs,
  key: CryptoKey,
): Promise<NodeVersionIndex> {
  const index = await readEncryptedIndex(dirs.historyDir, key);
  try {
    await dirs.historyDir.getFileHandle(VERSION_LEGACY_INDEX_FILE_NAME, { create: false });
    await migrateLegacyHistory(dirs, key, index);
  } catch {
    // No legacy plaintext index; nothing to migrate.
  }
  return index;
}

async function writeObject(
  objectsDir: FileSystemDirectoryHandle,
  key: CryptoKey,
  hash: string,
  content: string,
): Promise<number> {
  const fileName = `${hash}.enc`;
  try {
    const existing = await objectsDir.getFileHandle(fileName, { create: false });
    return (await existing.getFile()).size;
  } catch {
    const sealed = await sealVersionBytes(key, utf8Bytes(content));
    const handle = await objectsDir.getFileHandle(fileName, { create: true });
    const writable = await handle.createWritable();
    await writable.write(toArrayBuffer(sealed));
    await writable.close();
    return sealed.byteLength;
  }
}

async function deleteObjectIfUnused(
  objectsDir: FileSystemDirectoryHandle,
  index: NodeVersionIndex,
  hash: string,
): Promise<void> {
  if (!SHA256_HEX_RE.test(hash)) return;
  const stillUsed = Object.values(index.nodes).some((entries) =>
    entries.some((entry) => entry.hash === hash),
  );
  if (stillUsed) return;
  try {
    await objectsDir.removeEntry(`${hash}.enc`);
  } catch {
    // Ignore missing object
  }
}

function cleanPath(rawPath: string): string {
  if (!isSafeVaultPath(rawPath)) {
    throw new Error("Invalid vault node path.");
  }
  return rawPath
    .trim()
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/^\/|\/$/g, "");
}

function isVersionedNode(path: string): boolean {
  return path.toLowerCase().endsWith(".md") || path.toLowerCase().endsWith(".canvas");
}

/**
 * Records an encrypted snapshot of a vault node. Auto captures are throttled to
 * `VERSION_AUTO_INTERVAL_MS` and skip identical content (Obsidian `file-recovery`
 * behavior); throttled paths are queued for a later retry via `resavePendingVersions`.
 */
export async function recordNodeVersion(
  ctx: VersionManagerContext,
  relPath: string,
  content: string,
  options?: VersionRecordOptions,
): Promise<NodeVersionEntry | null> {
  const clean = cleanPath(relPath);
  if (!isVersionedNode(clean)) return null;

  const state = getRunState(ctx.vaultId);
  const manual = Boolean(options?.manual);
  const nowMs = options?.nowMs ?? Date.now();
  const force = Boolean(options?.force);

  if (!manual && !force && !options?.bypassThrottle) {
    const lastMs = state.lastAutoSnapshotMsByPath.get(clean) ?? 0;
    if (nowMs - lastMs < VERSION_AUTO_INTERVAL_MS) {
      state.pendingPaths.add(clean);
      return null;
    }
  }

  return serialize(ctx.vaultId, async () => {
    const dirs = await getVersionDirs(ctx.root, true);
    if (!dirs) return null;
    const key = await getOrCreateVaultKey(dirs.historyDir, ctx.vaultId);
    const index = await loadIndex(ctx, dirs, key);
    const existing = index.nodes[clean] ?? [];
    const latest = existing[0];
    const label = options?.label?.trim().slice(0, VERSION_LABEL_MAX_LENGTH) || undefined;

    const hash = await sha256Hex(content);
    if (latest && latest.hash === hash && !label && !force) {
      state.lastAutoSnapshotMsByPath.set(clean, nowMs);
      state.pendingPaths.delete(clean);
      return latest;
    }

    const storedSize = await writeObject(dirs.objectsDir, key, hash, content);
    const entry: NodeVersionEntry = {
      hash,
      timestamp: new Date(nowMs).toISOString(),
      size: utf8Bytes(content).byteLength,
      storedSize,
      wordCount: options?.wordCount ?? quickWordCount(content),
      ...(label ? { label } : {}),
    };

    const combined = [
      entry,
      ...existing.filter((item) => item.hash !== hash || Boolean(item.label)),
    ];
    const nextEntries = combined.slice(0, VERSION_MAX_PER_NODE);
    const removed = combined.slice(VERSION_MAX_PER_NODE);
    index.nodes[clean] = nextEntries;
    await writeEncryptedIndex(dirs.historyDir, key, index);
    state.lastAutoSnapshotMsByPath.set(clean, nowMs);
    state.pendingPaths.delete(clean);

    for (const old of removed) {
      await deleteObjectIfUnused(dirs.objectsDir, index, old.hash);
    }
    return entry;
  });
}

/** Unconditional snapshot, used when restoring a version (Obsidian `forceAdd`). */
export async function forceAddNodeVersion(
  ctx: VersionManagerContext,
  relPath: string,
  content: string,
  label?: string,
): Promise<NodeVersionEntry | null> {
  return recordNodeVersion(ctx, relPath, content, {
    manual: true,
    force: true,
    label,
    nowMs: Date.now(),
  });
}

/** Retries auto captures that were throttled by the interval (Obsidian `resave`). */
export async function resavePendingNodeVersions(
  ctx: VersionManagerContext,
  readContent: (relPath: string) => Promise<string | null>,
): Promise<void> {
  const state = getRunState(ctx.vaultId);
  const pending = Array.from(state.pendingPaths);
  for (const path of pending) {
    state.pendingPaths.delete(path);
    const content = await readContent(path);
    if (content !== null) {
      // Respect VERSION_AUTO_INTERVAL_MS; if still within the window it re-queues itself.
      await recordNodeVersion(ctx, path, content, { nowMs: Date.now() });
    }
  }
}

export async function listNodeVersions(
  ctx: VersionManagerContext,
  relPath: string,
): Promise<NodeVersionListResult> {
  const clean = cleanPath(relPath);
  return serialize(ctx.vaultId, async () => {
    // Create the history folder on first open so a fresh vault shows an empty
    // history (and can save a manual version) instead of "disk unavailable".
    const dirs = await getVersionDirs(ctx.root, true);
    if (!dirs) return { entries: [], diskAvailable: false };
    const key = await getOrCreateVaultKey(dirs.historyDir, ctx.vaultId);
    const index = await loadIndex(ctx, dirs, key);
    return { entries: index.nodes[clean] ?? [], diskAvailable: true };
  });
}

export async function readNodeVersion(
  ctx: VersionManagerContext,
  hash: string,
): Promise<string | null> {
  if (!SHA256_HEX_RE.test(hash)) return null;
  return serialize(ctx.vaultId, async () => {
    const dirs = await getVersionDirs(ctx.root, false);
    if (!dirs) return null;
    const key = await getOrCreateVaultKey(dirs.historyDir, ctx.vaultId);
    try {
      const fh = await dirs.objectsDir.getFileHandle(`${hash}.enc`, { create: false });
      const envelope = new Uint8Array(await (await fh.getFile()).arrayBuffer());
      const plaintext = await openVersionBytes(key, envelope);
      const content = new TextDecoder().decode(plaintext);
      if ((await sha256Hex(content)) !== hash) return null;
      return content;
    } catch (err) {
      console.warn("[threadboard] failed to read encrypted version object", hash, err);
      return null;
    }
  });
}

export async function deleteNodeVersion(
  ctx: VersionManagerContext,
  relPath: string,
  hash: string,
): Promise<NodeVersionEntry[]> {
  if (!SHA256_HEX_RE.test(hash)) return [];
  const clean = cleanPath(relPath);
  return serialize(ctx.vaultId, async () => {
    const dirs = await getVersionDirs(ctx.root, false);
    if (!dirs) return [];
    const key = await getOrCreateVaultKey(dirs.historyDir, ctx.vaultId);
    const index = await loadIndex(ctx, dirs, key);
    const nextEntries = (index.nodes[clean] ?? []).filter((entry) => entry.hash !== hash);
    if (nextEntries.length > 0) {
      index.nodes[clean] = nextEntries;
    } else {
      delete index.nodes[clean];
    }
    await writeEncryptedIndex(dirs.historyDir, key, index);
    await deleteObjectIfUnused(dirs.objectsDir, index, hash);
    return nextEntries;
  });
}

/** Carries a node's version history across a rename or move. */
export async function renameNodeHistory(
  ctx: VersionManagerContext,
  oldPath: string,
  newPath: string,
): Promise<void> {
  const cleanOld = cleanPath(oldPath);
  const cleanNew = cleanPath(newPath);
  if (cleanOld === cleanNew) return;
  return serialize(ctx.vaultId, async () => {
    const dirs = await getVersionDirs(ctx.root, false);
    if (!dirs) return;
    const key = await getOrCreateVaultKey(dirs.historyDir, ctx.vaultId);
    const index = await loadIndex(ctx, dirs, key);
    const entries = index.nodes[cleanOld];
    if (!entries?.length) return;
    delete index.nodes[cleanOld];
    const target = index.nodes[cleanNew] ?? [];
    index.nodes[cleanNew] = [...entries, ...target].slice(0, VERSION_MAX_PER_NODE);
    await writeEncryptedIndex(dirs.historyDir, key, index);
    const state = getRunState(ctx.vaultId);
    state.lastAutoSnapshotMsByPath.delete(cleanOld);
    state.pendingPaths.delete(cleanOld);
  });
}

/** Removes versions older than `keepDays` and garbage-collects unused encrypted objects. */
export async function pruneNodeHistory(
  ctx: VersionManagerContext,
  keepDays = VERSION_KEEP_DAYS,
  nowMs = Date.now(),
): Promise<void> {
  return serialize(ctx.vaultId, async () => {
    const dirs = await getVersionDirs(ctx.root, false);
    if (!dirs) return;
    const key = await getOrCreateVaultKey(dirs.historyDir, ctx.vaultId);
    const index = await loadIndex(ctx, dirs, key);
    const cutoff = nowMs - Math.max(1, keepDays) * 24 * 60 * 60 * 1_000;
    const removedHashes = new Set<string>();
    let changed = false;

    for (const [nodePath, entries] of Object.entries(index.nodes)) {
      const kept: NodeVersionEntry[] = [];
      for (const entry of entries) {
        if (Date.parse(entry.timestamp) >= cutoff) {
          kept.push(entry);
        } else {
          removedHashes.add(entry.hash);
        }
      }
      if (kept.length !== entries.length) {
        changed = true;
        if (kept.length > 0) index.nodes[nodePath] = kept;
        else delete index.nodes[nodePath];
      }
    }
    if (!changed) return;

    await writeEncryptedIndex(dirs.historyDir, key, index);
    for (const hash of removedHashes) {
      await deleteObjectIfUnused(dirs.objectsDir, index, hash);
    }
  });
}

export async function clearNodeHistory(ctx: VersionManagerContext): Promise<void> {
  return serialize(ctx.vaultId, async () => {
    const dirs = await getVersionDirs(ctx.root, false);
    if (!dirs) return;
    const key = await getOrCreateVaultKey(dirs.historyDir, ctx.vaultId);
    await writeEncryptedIndex(dirs.historyDir, key, { schemaVersion: 2, nodes: {} });
    try {
      const names: string[] = [];
      for await (const name of (
        dirs.objectsDir as FileSystemDirectoryHandle & {
          keys?: () => AsyncIterable<string>;
        }
      ).keys?.() ?? []) {
        if (name.endsWith(".enc") || name.endsWith(".md")) names.push(name);
      }
      for (const name of names) {
        await dirs.objectsDir.removeEntry(name);
      }
    } catch {
      // Some browser implementations do not expose directory iteration.
    }
    const state = getRunState(ctx.vaultId);
    state.lastAutoSnapshotMsByPath.clear();
    state.pendingPaths.clear();
  });
}

export function isVersionMaintenanceActive(vaultId: string): boolean {
  return cleanupTimersByVault.has(vaultId);
}

/** Starts periodic resave + hourly retention cleanup for a connected vault. */
export function startVersionMaintenance(
  ctx: VersionManagerContext,
  readContent: (relPath: string) => Promise<string | null>,
): void {
  stopVersionMaintenance(ctx.vaultId);
  // pruneNodeHistory already serializes itself via serialize(); chaining it onto
  // state.queue directly causes a self-deadlock where every history operation hangs.
  void pruneNodeHistory(ctx).catch(() => undefined);

  const resaveTimer = setInterval(() => {
    void resavePendingNodeVersions(ctx, readContent).catch(() => undefined);
  }, VERSION_RESAVE_INTERVAL_MS);
  resaveTimersByVault.set(ctx.vaultId, resaveTimer);

  const timer = setInterval(() => {
    void pruneNodeHistory(ctx).catch(() => undefined);
  }, VERSION_CLEANUP_INTERVAL_MS);
  cleanupTimersByVault.set(ctx.vaultId, timer);
}

export function stopVersionMaintenance(vaultId: string): void {
  const timer = cleanupTimersByVault.get(vaultId);
  if (timer) {
    clearInterval(timer);
    cleanupTimersByVault.delete(vaultId);
  }
  const resaveTimer = resaveTimersByVault.get(vaultId);
  if (resaveTimer) {
    clearInterval(resaveTimer);
    resaveTimersByVault.delete(vaultId);
  }
}
