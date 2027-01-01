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

export const ENVELOPE_MAGIC = [0x54, 0x42, 0x56, 0x48]; // "TBVH"
export const ENVELOPE_VERSION = 1;
export const ENVELOPE_HEADER_BYTES = 4 + 1 + 1 + 12; // magic, version, compression mode, IV
export const GCM_TAG_BYTES = 16;
export const SHA256_HEX_RE = /^[a-f0-9]{64}$/;
export const HKDF_INFO = "ThreadboardLocalVersionHistory:v1";
export const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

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

export interface NodeVersionIndex {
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
