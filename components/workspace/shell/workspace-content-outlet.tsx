"use client";

import * as React from "react";
import dynamic from "next/dynamic";

import type { NodeHistoryState } from "@/components/history/node-history-panel";
import type { WorkspaceSaveState } from "@/components/workspace/hooks/use-vault-autosave";
import { EmptyCanvasState } from "@/components/workspace/shell/empty-canvas-state";
import { downloadMarkdownFile } from "@/components/workspace/utils/workspace-utils";
import {
  type SettingsSectionId,
  VaultSettingsView,
} from "@/components/workspace/vault-settings-view";
import { VaultWorkspaceSkeleton } from "@/components/workspace/vault-skeleton";
import type { UpdateStatus } from "@/lib/auto-updater";
import {
  createVaultNote,
  type ModusGlobalConfig,
  type ModusVaultConfig,
  saveVaultFile,
  type VaultConnectionState,
  type VaultEditorSettings,
  type VaultFileRecord,
} from "@/lib/modus-vault";

// Code-split heavy route views so opening /home or a note never downloads Excalidraw, Force Graph, or Calendar.
const BlockEditor = dynamic(
  () => import("@/components/editor/block-editor").then((mod) => mod.BlockEditor),
  { ssr: false, loading: () => <VaultWorkspaceSkeleton mode="home" /> },
);
const VaultCanvasEditor = dynamic(
  () => import("@/components/canvas/vault-canvas-editor").then((mod) => mod.VaultCanvasEditor),
  { ssr: false, loading: () => <VaultWorkspaceSkeleton mode="canvas" /> },
);
const VaultDatabaseView = dynamic(
  () => import("@/components/database/vault-database-view").then((mod) => mod.VaultDatabaseView),
  { ssr: false, loading: () => <VaultWorkspaceSkeleton mode="home" /> },
);
const VaultGraphMap = dynamic(
  () => import("@/components/canvas/vault-graph-map").then((mod) => mod.VaultGraphMap),
  { ssr: false, loading: () => <VaultWorkspaceSkeleton mode="map" /> },
);
const VaultLibraryView = dynamic(
  () => import("@/components/workspace/vault-library-view").then((mod) => mod.VaultLibraryView),
  { ssr: false, loading: () => <VaultWorkspaceSkeleton mode="library" /> },
);
const NodeHistoryDiffView = dynamic(
  () => import("@/components/history/node-history-panel").then((mod) => mod.NodeHistoryDiffView),
  { ssr: false },
);

export interface WorkspaceContentOutletProps {
  routeMode: "overview" | "recent" | "canvas" | "map";
  settingsOpen: boolean;
  settingsInitialSection: SettingsSectionId;
  historyOpen: boolean;
  historyRestoreNonce: number;
  nodeHistoryState: NodeHistoryState;
  displayedEditorFile: VaultFileRecord | null;
  activeNotePath: string | null;
  isCanvasActive: boolean;
  isDatabaseActive: boolean;
  showMoveTo: boolean;
  vaultState: VaultConnectionState;
  vaultConfig: ModusVaultConfig;
  globalConfig: ModusGlobalConfig;
  effectiveSettings: VaultEditorSettings;
  saveState: WorkspaceSaveState;
  p2pConnectedCount: number;
  lanSyncRoot: string | null;
  updateStatus: UpdateStatus;
  importInputRef: React.RefObject<HTMLInputElement | null>;
  onCloseSettings: () => void;
  onConfigUpdated: (next: ModusVaultConfig) => void;
  onGlobalConfigUpdated: (next: ModusGlobalConfig) => void;
  onSyncDisk: () => void;
  onOpenOnboarding: () => void;
  onOpenDeviceSync: () => void;
  onCheckForUpdates: () => void;
  onRestartAndUpdate: () => void;
  onHistoryClose: () => void;
  onOpenHistory: () => void;
  onRetrySave: () => void;
  onChangeMarkdown: (nextContent: string, sourcePath?: string) => void;
  onTitleChange: (nextTitle: string, sourcePath?: string) => void;
  onIconChange: (nextIcon: string | null, sourcePath?: string) => void;
  onTogglePin: (file: VaultFileRecord) => void;
  onOpenWikiLink: (target: string) => void;
  onOpenGraphMap: () => void;
  onOpenOrCreateCanvas: (src: VaultFileRecord) => void;
  onDownloadActiveFile: () => void;
  onCloseActiveFile: () => void;
  onDuplicatePage: (target: VaultFileRecord) => void;
  onRenameMovePage: (target: VaultFileRecord) => void;
  onMoveToFolder: (target: VaultFileRecord, folder: string) => Promise<void>;
  onDeletePage: (target: VaultFileRecord) => void;
  onThemeChange: (nextTheme: "light" | "dark" | "system") => void;
  onOpenNote: (path: string) => void;
  onCreateFile: (kind: "note" | "canvas" | "database", folder?: string) => void;
  syncLocalSnapshot: () => Promise<VaultConnectionState | null>;
}

/** Switches cleanly between dynamically loaded workspace routes and full-page overlays. */
export const WorkspaceContentOutlet = React.memo(function WorkspaceContentOutlet({
  routeMode,
  settingsOpen,
  settingsInitialSection,
  historyOpen,
  historyRestoreNonce,
  nodeHistoryState,
  displayedEditorFile,
  activeNotePath,
  isCanvasActive,
  isDatabaseActive,
  showMoveTo,
  vaultState,
  vaultConfig,
  globalConfig,
  effectiveSettings,
  saveState,
  p2pConnectedCount,
  lanSyncRoot,
  updateStatus,
  importInputRef,
  onCloseSettings,
  onConfigUpdated,
  onGlobalConfigUpdated,
  onSyncDisk,
  onOpenOnboarding,
  onOpenDeviceSync,
  onCheckForUpdates,
  onRestartAndUpdate,
  onHistoryClose,
  onOpenHistory,
  onRetrySave,
  onChangeMarkdown,
  onTitleChange,
  onIconChange,
  onTogglePin,
  onOpenWikiLink,
  onOpenGraphMap,
  onOpenOrCreateCanvas,
  onDownloadActiveFile,
  onCloseActiveFile,
  onDuplicatePage,
  onRenameMovePage,
  onMoveToFolder,
  onDeletePage,
  onThemeChange,
  onOpenNote,
  onCreateFile,
  syncLocalSnapshot,
}: WorkspaceContentOutletProps) {
  const handleCreateStandaloneNote = React.useCallback(
    async (title: string, body: string, folder: string) => {
      try {
        const created = await createVaultNote(folder, title, body, { kind: "note" });
        await syncLocalSnapshot();
        return created;
      } catch {
        return null;
      }
    },
    [syncLocalSnapshot],
  );

  const handleUpdateExternalFile = React.useCallback(
    async (relPath: string, nextMarkdown: string) => {
      await saveVaultFile(relPath, nextMarkdown, { requestPermission: true });
      await syncLocalSnapshot();
    },
    [syncLocalSnapshot],
  );

  if (settingsOpen) {
    return (
      <VaultSettingsView
        key={settingsInitialSection}
        initialSection={settingsInitialSection}
        config={vaultConfig}
        globalConfig={globalConfig}
        vaultState={vaultState}
        onBack={onCloseSettings}
        onConfigUpdated={onConfigUpdated}
        onGlobalConfigUpdated={onGlobalConfigUpdated}
        onSyncDisk={onSyncDisk}
        onOpenOnboarding={onOpenOnboarding}
        p2pConnectedCount={p2pConnectedCount}
        lanSyncRoot={lanSyncRoot}
        onOpenDeviceSync={onOpenDeviceSync}
        updateStatus={updateStatus}
        onCheckForUpdates={onCheckForUpdates}
        onRestartAndUpdate={onRestartAndUpdate}
      />
    );
  }

  if (historyOpen && displayedEditorFile) {
    return (
      <NodeHistoryDiffView
        state={nodeHistoryState}
        filePath={displayedEditorFile.path}
        fileTitle={displayedEditorFile.title}
        onClose={onHistoryClose}
      />
    );
  }

  if (displayedEditorFile) {
    if (isCanvasActive) {
      return (
        <VaultCanvasEditor
          key={`canvas:${displayedEditorFile.path}:${historyRestoreNonce}`}
          file={displayedEditorFile}
          allFiles={vaultState.files}
          folders={vaultState.folders}
          saveState={saveState}
          onRetrySave={onRetrySave}
          onChangeMarkdown={onChangeMarkdown}
          onTogglePin={() => onTogglePin(displayedEditorFile)}
          onOpenWikiLink={onOpenWikiLink}
          onOpenGraphMap={onOpenGraphMap}
          onDownloadMarkdown={onDownloadActiveFile}
          onOpenHistory={onOpenHistory}
          onCloseFile={onCloseActiveFile}
          onTitleChange={onTitleChange}
          onDuplicatePage={onDuplicatePage}
          onRenameMovePage={onRenameMovePage}
          onMoveToFolder={onMoveToFolder}
          onDeletePage={onDeletePage}
          onToggleTheme={onThemeChange}
        />
      );
    }
    if (isDatabaseActive) {
      return (
        <VaultDatabaseView
          key={`db:${displayedEditorFile.path}:${historyRestoreNonce}`}
          file={displayedEditorFile}
          allFiles={vaultState.files}
          settings={effectiveSettings}
          saveState={saveState}
          onRetrySave={onRetrySave}
          onChangeMarkdown={onChangeMarkdown}
          onTogglePin={() => onTogglePin(displayedEditorFile)}
          onOpenWikiLink={onOpenWikiLink}
          onDownloadMarkdown={onDownloadActiveFile}
          onOpenHistory={onOpenHistory}
          onCloseFile={onCloseActiveFile}
          onCreateStandaloneNote={handleCreateStandaloneNote}
          onUpdateExternalFile={handleUpdateExternalFile}
        />
      );
    }
    return (
      <BlockEditor
        key={`note:${displayedEditorFile.path}:${historyRestoreNonce}`}
        file={displayedEditorFile}
        allFiles={vaultState.files}
        folders={vaultState.folders}
        settings={effectiveSettings}
        saveState={saveState}
        onRetrySave={onRetrySave}
        onChangeMarkdown={onChangeMarkdown}
        onTitleChange={onTitleChange}
        onIconChange={onIconChange}
        onTogglePin={() => onTogglePin(displayedEditorFile)}
        onOpenWikiLink={onOpenWikiLink}
        onOpenOrCreateCanvas={onOpenOrCreateCanvas}
        vaultName={vaultState.vaultName}
        onDownloadMarkdown={onDownloadActiveFile}
        onOpenHistory={onOpenHistory}
        onCloseFile={onCloseActiveFile}
        onImportMarkdown={() => importInputRef.current?.click()}
        onDuplicatePage={onDuplicatePage}
        onRenameMovePage={onRenameMovePage}
        onMoveToFolder={onMoveToFolder}
        autoOpenMoveTo={showMoveTo}
        onDeletePage={onDeletePage}
        onCreateStandaloneNote={handleCreateStandaloneNote}
        onUpdateExternalFile={handleUpdateExternalFile}
      />
    );
  }

  if (routeMode === "map") {
    return (
      <VaultGraphMap
        vaultName={vaultState.vaultName}
        files={vaultState.files}
        activeNotePath={activeNotePath}
        onOpenFile={onOpenNote}
        onNewPage={() => onCreateFile("note")}
        onNewCanvas={() => onCreateFile("canvas")}
      />
    );
  }

  if (routeMode === "canvas") {
    return (
      <EmptyCanvasState
        vaultName={vaultState.vaultName}
        onCreateCanvas={() => onCreateFile("canvas")}
        onOpenGraphMap={onOpenGraphMap}
      />
    );
  }

  return (
    <VaultLibraryView
      mode={routeMode === "overview" ? "home" : "library"}
      files={vaultState.files}
      folders={vaultState.folders}
      recentEntries={vaultConfig.recentFiles}
      onOpenNote={onOpenNote}
      onNewPage={(folder = "") => onCreateFile("note", folder)}
      onToggleFavorite={onTogglePin}
      onRenameMove={onRenameMovePage}
      onExportFile={downloadMarkdownFile}
      onDeleteNote={onDeletePage}
    />
  );
});
