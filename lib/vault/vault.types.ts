export type VaultStorageMode = "filesystem";

export type VaultThemePreference = "system" | "light" | "dark";
export type VaultFontStyle = "sans" | "serif" | "mono";
export type VaultFontSize = "sm" | "md" | "lg";
export type VaultEditorWidth = "readable" | "wide";

export interface VaultEditorSettings {
  theme: VaultThemePreference;
  fontStyle: VaultFontStyle;
  fontSize: VaultFontSize;
  editorWidth: VaultEditorWidth;
  showWordCount: boolean;
  showOutline: boolean;
  showLineNumbers: boolean;
  autoPairBrackets: boolean;
  autoSaveMs: number;
}

export interface VaultRecentEntry {
  path: string;
  title: string;
  updatedAt: string;
  blockCount: number;
  wordCount: number;
}

export interface ModusVaultConfig {
  schemaVersion: 1;
  managedBy: "modus-web";
  vaultId?: string;
  vaultName: string;
  vaultPath: string;
  storageMode: VaultStorageMode;
  createdAt: string;
  updatedAt: string;
  seededDefaults?: boolean;
  deletedDefaultPaths?: string[];
  defaults: VaultEditorSettings;
  overrides: Partial<VaultEditorSettings>;
  pinnedPaths: string[];
  recentFiles: VaultRecentEntry[];
}

export interface SavedVaultSummary {
  id: string;
  vaultName: string;
  vaultPath: string;
  lastOpenedAt: string;
  permission: PermissionState;
}

export interface VaultFileRecord {
  path: string;
  name: string;
  title: string;
  icon?: string | null;
  folder: string;
  content: string;
  updatedAt: string;
  size: number;
  wordCount: number;
  blockCount: number;
  pinned: boolean;
}

export interface VaultTreeNode {
  kind: "folder" | "file";
  name: string;
  path: string;
  children?: VaultTreeNode[];
  file?: VaultFileRecord;
}

export const CONFIG_DIR_NAME = ".threadboard";
export const LEGACY_CONFIG_DIR_NAME = ".modus";
export const CONFIG_FILE_NAME = "config.json";
export const CONFIG_DISPLAY_PATH = ".threadboard/config.json";
export const MAP_FILE_NAME = "map.json";
export const MAP_DISPLAY_PATH = ".threadboard/map.json";
export const GLOBAL_CONFIG_STORAGE_KEY = "modus:global-config:v1";

export const MAX_NOTE_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_CANVAS_FILE_BYTES = 25 * 1024 * 1024;
export const MAP_PERSIST_DEBOUNCE_MS = 1200;
export const ALLOWED_MANAGED_FILES = new Set([CONFIG_FILE_NAME, MAP_FILE_NAME]);

export type UiLanguage = "system" | "en";

export interface ModusGlobalConfig {
  schemaVersion: 1;
  onboardingCompleted: boolean;
  onboardingDismissedAt: string | null;
  lastActiveVaultId: string | null;
  confirmBeforeDelete: boolean;
  rememberVaultCacheInBrowser: boolean;
  autoCheckUpdates: boolean;
  uiLanguage: UiLanguage;
  updatedAt: string;
}

export const DEFAULT_GLOBAL_CONFIG: ModusGlobalConfig = {
  schemaVersion: 1,
  onboardingCompleted: false,
  onboardingDismissedAt: null,
  lastActiveVaultId: null,
  confirmBeforeDelete: true,
  rememberVaultCacheInBrowser: true,
  autoCheckUpdates: true,
  uiLanguage: "system",
  updatedAt: new Date(0).toISOString(),
};
