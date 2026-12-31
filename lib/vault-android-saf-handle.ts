"use client";

import type { NativeDirHandle } from "@/lib/vault-native-dir-handle";

export interface AndroidSafFolderChoice {
  uri: string;
  name: string;
  displayPath: string;
}

export interface AndroidSafImportedAsset {
  assetName: string;
  fileName: string;
  mimeType: string;
  size: number;
}

interface AndroidSafBridge {
  isAvailable(): boolean;
  hasPermission(treeUri: string): boolean;
  getDisplayPath(treeUri: string): string;
  pickFolder(reqId: string): void;
  listDir(reqId: string, treeUri: string, relPath: string): void;
  stat(reqId: string, treeUri: string, relPath: string): void;
  readBase64(reqId: string, treeUri: string, relPath: string): void;
  writeBase64(
    reqId: string,
    treeUri: string,
    relPath: string,
    base64Data: string,
    mimeType: string,
  ): void;
  mkdir(reqId: string, treeUri: string, relPath: string): void;
  deleteEntry(reqId: string, treeUri: string, relPath: string): void;
  pickAndImportAsset(reqId: string, treeUri: string, accept: string): void;
}

interface SafDirEntry {
  name: string;
  kind: "file" | "directory";
}

interface SafStatResult {
  kind: "file" | "directory";
  size: number;
  mtime_ms: number;
}

interface PendingCall {
  resolve: (value: string) => void;
  reject: (err: Error) => void;
}

declare global {
  interface Window {
    ThreadboardAndroidSaf?: AndroidSafBridge;
    __threadboardSafResolve?: (reqId: string, ok: boolean, payload: string) => void;
  }
}

const pendingCalls = new Map<string, PendingCall>();
let reqCounter = 0;

function ensureResolverInstalled(): void {
  if (typeof window === "undefined") return;
  if (window.__threadboardSafResolve) return;
  window.__threadboardSafResolve = (reqId: string, ok: boolean, payload: string) => {
    const entry = pendingCalls.get(reqId);
    if (!entry) return;
    pendingCalls.delete(reqId);
    if (ok) {
      entry.resolve(payload);
    } else {
      entry.reject(new Error(payload || "Android storage operation failed."));
    }
  };
}

function getBridge(): AndroidSafBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = window.ThreadboardAndroidSaf;
  if (!bridge || typeof bridge.isAvailable !== "function") return null;
  try {
    return bridge.isAvailable() ? bridge : null;
  } catch {
    return null;
  }
}

function callSaf(invoke: (bridge: AndroidSafBridge, reqId: string) => void): Promise<string> {
  const bridge = getBridge();
  if (!bridge) {
    return Promise.reject(new Error("Android folder picker is not available."));
  }
  ensureResolverInstalled();
  const reqId = `saf_${Date.now()}_${++reqCounter}`;
  return new Promise<string>((resolve, reject) => {
    pendingCalls.set(reqId, { resolve, reject });
    try {
      invoke(bridge, reqId);
    } catch (err) {
      pendingCalls.delete(reqId);
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

export function isAndroidSafAvailable(): boolean {
  return getBridge() !== null;
}

export function isSafTreeUri(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith("content://");
}

export function getSafDisplayPath(treeUri: string): string {
  const bridge = getBridge();
  if (!bridge) return "Selected Folder";
  try {
    return bridge.getDisplayPath(treeUri) || "Selected Folder";
  } catch {
    return "Selected Folder";
  }
}

export async function pickAndroidSafFolder(): Promise<AndroidSafFolderChoice | null> {
  const raw = await callSaf((b, id) => b.pickFolder(id));
  if (!raw || raw === "null") return null;
  return JSON.parse(raw) as AndroidSafFolderChoice;
}

export async function pickAndImportAndroidSafAsset(
  treeUri: string,
  accept = "*/*",
): Promise<AndroidSafImportedAsset | null> {
  const raw = await callSaf((b, id) => b.pickAndImportAsset(id, treeUri, accept));
  if (!raw || raw === "null") return null;
  return JSON.parse(raw) as AndroidSafImportedAsset;
}

function joinRel(base: string, name: string): string {
  const cleanName = name.trim().replace(/^\/+|\/+$/g, "");
  if (!base) return cleanName;
  if (!cleanName) return base;
  return `${base}/${cleanName}`;
}

function baseName(absOrRel: string): string {
  const norm = absOrRel.replace(/\\/g, "/").replace(/\/+$/, "");
  const idx = norm.lastIndexOf("/");
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}

function notFoundError(name: string): DOMException {
  return new DOMException(`Entry not found: ${name}`, "NotFoundError");
}

function guessMimeType(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "text/markdown";
  if (lower.endsWith(".json")) return "application/json";
  if (lower.endsWith(".txt")) return "text/plain";
  if (lower.endsWith(".csv")) return "text/csv";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".avif")) return "image/avif";
  if (lower.endsWith(".mp4") || lower.endsWith(".m4v")) return "video/mp4";
  if (lower.endsWith(".webm")) return "video/webm";
  if (lower.endsWith(".mov")) return "video/quicktime";
  if (lower.endsWith(".mkv")) return "video/x-matroska";
  if (lower.endsWith(".mp3")) return "audio/mpeg";
  if (lower.endsWith(".m4a")) return "audio/mp4";
  if (lower.endsWith(".wav")) return "audio/wav";
  if (lower.endsWith(".ogg") || lower.endsWith(".opus")) return "audio/ogg";
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".zip")) return "application/zip";
  return "application/octet-stream";
}

function bytesToBase64(bytes: Uint8Array): string {
  if (bytes.byteLength === 0) return "";
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  if (!b64) return new Uint8Array(0);
  const binary = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function toUint8Array(data: unknown): Promise<Uint8Array> {
  if (typeof data === "string") {
    return new TextEncoder().encode(data);
  }
  if (data instanceof Uint8Array) {
    return data;
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (typeof Blob !== "undefined" && data instanceof Blob) {
    return new Uint8Array(await data.arrayBuffer());
  }
  if (data && typeof data === "object" && "data" in data) {
    return toUint8Array((data as { data: unknown }).data);
  }
  if (data === null || data === undefined) {
    return new Uint8Array(0);
  }
  if (typeof data === "number" || typeof data === "boolean" || typeof data === "bigint") {
    return new TextEncoder().encode(String(data));
  }
  throw new TypeError("Unsupported writable chunk type");
}

async function safStat(treeUri: string, relPath: string): Promise<SafStatResult | null> {
  const raw = await callSaf((b, id) => b.stat(id, treeUri, relPath));
  if (!raw || raw === "null") return null;
  return JSON.parse(raw) as SafStatResult;
}

async function safListDir(treeUri: string, relPath: string): Promise<SafDirEntry[]> {
  const raw = await callSaf((b, id) => b.listDir(id, treeUri, relPath));
  return JSON.parse(raw) as SafDirEntry[];
}

function createSafFileHandle(treeUri: string, relPath: string): FileSystemFileHandle {
  const name = baseName(relPath);
  const handle = {
    kind: "file" as const,
    name,
    __nativeRoot: treeUri,
    __nativeRel: relPath,
    async queryPermission(): Promise<PermissionState> {
      const bridge = getBridge();
      if (!bridge) return "denied";
      return bridge.hasPermission(treeUri) ? "granted" : "prompt";
    },
    async requestPermission(): Promise<PermissionState> {
      const bridge = getBridge();
      if (!bridge) return "denied";
      return bridge.hasPermission(treeUri) ? "granted" : "denied";
    },
    async isSameEntry(other: FileSystemHandle): Promise<boolean> {
      const o = other as { __nativeRoot?: string; __nativeRel?: string };
      return o.__nativeRoot === treeUri && o.__nativeRel === relPath && other.kind === "file";
    },
    async getFile(): Promise<File> {
      const stat = await safStat(treeUri, relPath);
      if (!stat || stat.kind !== "file") {
        throw notFoundError(relPath);
      }
      const b64 = await callSaf((b, id) => b.readBase64(id, treeUri, relPath));
      const buffer = base64ToBytes(b64);
      return new File([buffer], name, {
        type: guessMimeType(name),
        lastModified: stat.mtime_ms || Date.now(),
      });
    },
    async createWritable(): Promise<FileSystemWritableFileStream> {
      const chunks: Uint8Array[] = [];
      let closed = false;
      const stream = {
        async write(data: unknown): Promise<void> {
          if (closed) throw new Error("Writable stream is already closed");
          chunks.push(await toUint8Array(data));
        },
        async seek(): Promise<void> {
          // Sequential writes only for vault note/config persistence.
        },
        async truncate(): Promise<void> {
          chunks.length = 0;
        },
        async close(): Promise<void> {
          if (closed) return;
          closed = true;
          let total = 0;
          for (const chunk of chunks) total += chunk.byteLength;
          const merged = new Uint8Array(total);
          let offset = 0;
          for (const chunk of chunks) {
            merged.set(chunk, offset);
            offset += chunk.byteLength;
          }
          const b64 = bytesToBase64(merged);
          const mime = guessMimeType(name);
          await callSaf((b, id) => b.writeBase64(id, treeUri, relPath, b64, mime));
        },
        async abort(): Promise<void> {
          closed = true;
          chunks.length = 0;
        },
      };
      return stream as unknown as FileSystemWritableFileStream;
    },
    async remove(): Promise<void> {
      await callSaf((b, id) => b.deleteEntry(id, treeUri, relPath));
    },
  };
  return handle as unknown as FileSystemFileHandle;
}

/**
 * Wraps an Android Storage Access Framework (SAF) `content://` tree URI in a
 * `FileSystemDirectoryHandle`-compatible adapter so users can choose any real folder on their
 * phone (Documents, SD card, Syncthing folder, etc.) and manage notes + media directly inside it.
 */
export function createAndroidSafDirHandle(treeUri: string, relPath = ""): NativeDirHandle {
  const name = relPath ? baseName(relPath) : baseName(getSafDisplayPath(treeUri)) || "Vault";

  const makeEntry = (entry: SafDirEntry): FileSystemHandle => {
    const childRel = joinRel(relPath, entry.name);
    return entry.kind === "directory"
      ? createAndroidSafDirHandle(treeUri, childRel)
      : createSafFileHandle(treeUri, childRel);
  };

  async function* iterateEntries(): AsyncGenerator<[string, FileSystemHandle], void, unknown> {
    const list = await safListDir(treeUri, relPath);
    for (const entry of list) {
      yield [entry.name, makeEntry(entry)];
    }
  }

  const handle = {
    kind: "directory" as const,
    name,
    __nativeRoot: treeUri,
    __nativeRel: relPath,
    async queryPermission(): Promise<PermissionState> {
      const bridge = getBridge();
      if (!bridge) return "denied";
      return bridge.hasPermission(treeUri) ? "granted" : "prompt";
    },
    async requestPermission(): Promise<PermissionState> {
      const bridge = getBridge();
      if (!bridge) return "denied";
      return bridge.hasPermission(treeUri) ? "granted" : "denied";
    },
    async isSameEntry(other: FileSystemHandle): Promise<boolean> {
      const o = other as { __nativeRoot?: string; __nativeRel?: string };
      return o.__nativeRoot === treeUri && o.__nativeRel === relPath && other.kind === "directory";
    },
    async getDirectoryHandle(
      childName: string,
      options?: FileSystemGetDirectoryOptions,
    ): Promise<FileSystemDirectoryHandle> {
      const childRel = joinRel(relPath, childName);
      if (options?.create) {
        await callSaf((b, id) => b.mkdir(id, treeUri, childRel));
        return createAndroidSafDirHandle(treeUri, childRel);
      }
      const stat = await safStat(treeUri, childRel);
      if (!stat || stat.kind !== "directory") {
        throw notFoundError(childName);
      }
      return createAndroidSafDirHandle(treeUri, childRel);
    },
    async getFileHandle(
      childName: string,
      options?: FileSystemGetFileOptions,
    ): Promise<FileSystemFileHandle> {
      const childRel = joinRel(relPath, childName);
      const stat = await safStat(treeUri, childRel);
      if (stat) {
        if (stat.kind !== "file") {
          throw new DOMException(`Not a file: ${childName}`, "TypeMismatchError");
        }
        return createSafFileHandle(treeUri, childRel);
      }
      if (options?.create) {
        const mime = guessMimeType(childName);
        await callSaf((b, id) => b.writeBase64(id, treeUri, childRel, "", mime));
        return createSafFileHandle(treeUri, childRel);
      }
      throw notFoundError(childName);
    },
    async removeEntry(childName: string): Promise<void> {
      const childRel = joinRel(relPath, childName);
      await callSaf((b, id) => b.deleteEntry(id, treeUri, childRel));
    },
    async remove(): Promise<void> {
      if (!relPath) return;
      await callSaf((b, id) => b.deleteEntry(id, treeUri, relPath));
    },
    entries: iterateEntries,
    async *values(): AsyncGenerator<FileSystemHandle, void, unknown> {
      for await (const [, h] of iterateEntries()) {
        yield h;
      }
    },
    async *keys(): AsyncGenerator<string, void, unknown> {
      for await (const [k] of iterateEntries()) {
        yield k;
      }
    },
    [Symbol.asyncIterator]: iterateEntries,
    async resolve(possibleDescendant: FileSystemHandle): Promise<string[] | null> {
      const o = possibleDescendant as { __nativeRoot?: string; __nativeRel?: string };
      if (o.__nativeRoot !== treeUri || typeof o.__nativeRel !== "string") return null;
      const prefix = relPath ? `${relPath}/` : "";
      if (!o.__nativeRel.startsWith(prefix)) return null;
      const rest = o.__nativeRel.slice(prefix.length);
      return rest ? rest.split("/").filter(Boolean) : [];
    },
  };

  return handle as unknown as NativeDirHandle;
}
