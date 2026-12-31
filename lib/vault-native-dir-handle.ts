"use client";

import { invoke } from "@tauri-apps/api/core";

export interface AppVaultEntry {
  id: string;
  name: string;
  path: string;
}

interface NativeDirEntry {
  name: string;
  kind: "file" | "directory";
}

interface NativeStatResult {
  kind: "file" | "directory";
  size: number;
  mtime_ms: number;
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
  if (lower.endsWith(".csv")) return "text/csv";
  return "application/octet-stream";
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

export async function listNativeAppVaults(): Promise<AppVaultEntry[]> {
  return invoke<AppVaultEntry[]>("vault_list_app_vaults");
}

export async function createNativeAppVault(
  name?: string,
  options?: { unique?: boolean },
): Promise<AppVaultEntry> {
  return invoke<AppVaultEntry>("vault_create_app_vault", {
    name: name?.trim() || null,
    unique: options?.unique ?? false,
  });
}

interface NativeHandleMeta {
  __nativeRoot: string;
  __nativeRel: string;
}

export type NativeDirHandle = FileSystemDirectoryHandle &
  NativeHandleMeta & {
    queryPermission(descriptor?: { mode?: "read" | "readwrite" }): Promise<PermissionState>;
    requestPermission(descriptor?: { mode?: "read" | "readwrite" }): Promise<PermissionState>;
    isSameEntry(other: FileSystemHandle): Promise<boolean>;
    remove(options?: { recursive?: boolean }): Promise<void>;
  };

function createNativeFileHandle(root: string, relPath: string): FileSystemFileHandle {
  const name = baseName(relPath);
  const handle = {
    kind: "file" as const,
    name,
    __nativeRoot: root,
    __nativeRel: relPath,
    async queryPermission(): Promise<PermissionState> {
      return "granted";
    },
    async requestPermission(): Promise<PermissionState> {
      return "granted";
    },
    async isSameEntry(other: FileSystemHandle): Promise<boolean> {
      const o = other as Partial<NativeHandleMeta>;
      return o.__nativeRoot === root && o.__nativeRel === relPath && other.kind === "file";
    },
    async getFile(): Promise<File> {
      const stat = await invoke<NativeStatResult | null>("vault_stat_native", {
        root,
        relPath,
      });
      if (!stat || stat.kind !== "file") {
        throw notFoundError(relPath);
      }
      const bytes = await invoke<number[]>("vault_read_bytes_native", {
        root,
        relPath,
      });
      const buffer = new Uint8Array(bytes);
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
          await invoke("vault_write_bytes_native", {
            root,
            relPath,
            bytes: Array.from(merged),
          });
        },
        async abort(): Promise<void> {
          closed = true;
          chunks.length = 0;
        },
      };
      return stream as unknown as FileSystemWritableFileStream;
    },
    async remove(): Promise<void> {
      await invoke("vault_delete_entry_native", {
        root,
        relPath,
        encryptHistory: false,
      });
    },
  };
  return handle as unknown as FileSystemFileHandle;
}

/**
 * Wraps a real local disk folder exposed by Rust commands in a FileSystemDirectoryHandle-compatible
 * adapter so the entire vault engine works identically on Android & iOS without `showDirectoryPicker`.
 */
export function createNativeDirHandle(root: string, relPath = ""): NativeDirHandle {
  const name = relPath ? baseName(relPath) : baseName(root) || "Vault";

  const makeEntry = (entry: NativeDirEntry): FileSystemHandle => {
    const childRel = joinRel(relPath, entry.name);
    return entry.kind === "directory"
      ? createNativeDirHandle(root, childRel)
      : createNativeFileHandle(root, childRel);
  };

  async function* iterateEntries(): AsyncGenerator<[string, FileSystemHandle], void, unknown> {
    const list = await invoke<NativeDirEntry[]>("vault_list_dir_native", {
      root,
      relPath,
    });
    for (const entry of list) {
      yield [entry.name, makeEntry(entry)];
    }
  }

  const handle = {
    kind: "directory" as const,
    name,
    __nativeRoot: root,
    __nativeRel: relPath,
    async queryPermission(): Promise<PermissionState> {
      return "granted";
    },
    async requestPermission(): Promise<PermissionState> {
      return "granted";
    },
    async isSameEntry(other: FileSystemHandle): Promise<boolean> {
      const o = other as Partial<NativeHandleMeta>;
      return o.__nativeRoot === root && o.__nativeRel === relPath && other.kind === "directory";
    },
    async getDirectoryHandle(
      childName: string,
      options?: FileSystemGetDirectoryOptions,
    ): Promise<FileSystemDirectoryHandle> {
      const childRel = joinRel(relPath, childName);
      if (options?.create) {
        await invoke("vault_mkdir_native", { root, relPath: childRel });
        return createNativeDirHandle(root, childRel);
      }
      const stat = await invoke<NativeStatResult | null>("vault_stat_native", {
        root,
        relPath: childRel,
      });
      if (!stat || stat.kind !== "directory") {
        throw notFoundError(childName);
      }
      return createNativeDirHandle(root, childRel);
    },
    async getFileHandle(
      childName: string,
      options?: FileSystemGetFileOptions,
    ): Promise<FileSystemFileHandle> {
      const childRel = joinRel(relPath, childName);
      const stat = await invoke<NativeStatResult | null>("vault_stat_native", {
        root,
        relPath: childRel,
      });
      if (stat) {
        if (stat.kind !== "file") {
          throw new DOMException(`Not a file: ${childName}`, "TypeMismatchError");
        }
        return createNativeFileHandle(root, childRel);
      }
      if (options?.create) {
        await invoke("vault_write_bytes_native", {
          root,
          relPath: childRel,
          bytes: [],
        });
        return createNativeFileHandle(root, childRel);
      }
      throw notFoundError(childName);
    },
    async removeEntry(childName: string): Promise<void> {
      const childRel = joinRel(relPath, childName);
      await invoke("vault_delete_entry_native", {
        root,
        relPath: childRel,
        encryptHistory: false,
      });
    },
    async remove(): Promise<void> {
      if (!relPath) return;
      await invoke("vault_delete_entry_native", {
        root,
        relPath,
        encryptHistory: false,
      });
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
      const o = possibleDescendant as Partial<NativeHandleMeta>;
      if (o.__nativeRoot !== root || typeof o.__nativeRel !== "string") return null;
      const prefix = relPath ? `${relPath}/` : "";
      if (!o.__nativeRel.startsWith(prefix)) return null;
      const rest = o.__nativeRel.slice(prefix.length);
      return rest ? rest.split("/").filter(Boolean) : [];
    },
  };

  return handle as unknown as NativeDirHandle;
}

export function getNativeRootFromHandle(handle: unknown): string | null {
  if (!handle || typeof handle !== "object") return null;
  const candidate = (handle as Partial<NativeHandleMeta>).__nativeRoot;
  return typeof candidate === "string" && candidate.length > 0 ? candidate : null;
}
