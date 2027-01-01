"use client";

import * as React from "react";

import type { VaultEditorSettings, VaultFileRecord } from "@/lib/modus-vault";

export interface InlineDbHostContextValue {
  vaultFiles: VaultFileRecord[];
  currentFilePath: string;
  settings: VaultEditorSettings;
  editable: boolean;
  activeCommentId?: string | null;
  resolvedCommentIds?: Set<string>;
  onOpenWikiLink?: (target: string) => void;
  onCreateStandaloneNote?: (title: string, body: string, folder: string) => Promise<string | null>;
  onUpdateExternalFile?: (relPath: string, nextMarkdown: string) => Promise<void> | void;
  onOpenOrCreateCanvas?: () => void;
  onRequestAddComment?: (input: { threadId: string; quote: string }) => void;
  onSelectCommentThread?: (threadId: string) => void;
}

export const DEFAULT_INLINE_SETTINGS: VaultEditorSettings = {
  theme: "system",
  fontStyle: "sans",
  fontSize: "md",
  editorWidth: "wide",
  showWordCount: true,
  showOutline: true,
  showLineNumbers: false,
  autoPairBrackets: true,
  autoSaveMs: 1200,
};

export const InlineDbHostContext = React.createContext<InlineDbHostContextValue>({
  vaultFiles: [],
  currentFilePath: "",
  settings: DEFAULT_INLINE_SETTINGS,
  editable: true,
});
