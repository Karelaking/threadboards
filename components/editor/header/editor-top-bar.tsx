"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  AlertCircleIcon,
  ArrowLeftIcon,
  ChatIcon,
  CheckTickCircleIcon,
  ClockIcon,
  CopyIcon,
  File02Icon,
  LockCloseIcon,
  RefreshIcon,
  StarIcon,
} from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import { PageIconView } from "@/components/editor/customization/vault-page-glyph";
import { EditorMoveFolderMenu } from "@/components/editor/header/editor-move-folder-menu";
import { EditorOverflowMenu } from "@/components/editor/header/editor-overflow-menu";
import { cn } from "cn";
import type { DbViewType } from "@/lib/modus-db";
import type {
  CoverDisplay,
  PageFontPreference,
  PageStyle,
  PageStylePatch,
  PageWidthPreference,
} from "@/lib/modus-page-style";
import type { VaultFileRecord } from "@/lib/modus-vault";

export interface EditorTopBarProps {
  file: VaultFileRecord;
  vaultName?: string;
  breadcrumbTitle: string;
  isBreadcrumbUntitled: boolean;
  pageStyle: PageStyle;
  coverDisplay: CoverDisplay | null;
  effectiveFont: PageFontPreference;
  effectiveWidth: PageWidthPreference;
  isPageLocked: boolean;
  availableFolders: string[];
  currentFolderLabel: string;
  movingFolder: boolean;
  moveMenuOpen: boolean;
  onMoveMenuOpenChange: (open: boolean, details?: { reason?: string }) => void;
  onSelectTargetFolder: (targetFolder: string) => Promise<void>;
  onMoveToFolder?: (file: VaultFileRecord, targetFolder: string) => Promise<void> | void;
  saveState: "saved" | "saving" | "dirty" | "error";
  editedLabel: string;
  lastEditedTimestamp: string;
  showWordCount: boolean;
  wordCount: number;
  linkCopyState: "idle" | "copied" | "failed";
  contentsCopyState: "idle" | "copied" | "failed";
  copyAnnouncement: string;
  commentsOpen: boolean;
  openCommentCount: number;
  propertiesOpen: boolean;
  viewMode: "blocks" | "split" | "source";
  onRetrySave?: () => void;
  onCloseFile?: () => void;
  onTogglePin: () => void;
  onOpenHistory?: () => void;
  onSetCommentsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onSetPropertiesOpen: (open: boolean) => void;
  onSetViewMode: React.Dispatch<React.SetStateAction<"blocks" | "split" | "source">>;
  onApplyStylePatch: (patch: PageStylePatch) => void;
  onCopyPageLink: () => Promise<void>;
  onCopyPageContents: () => Promise<void>;
  onDuplicatePage?: (file: VaultFileRecord) => void;
  onRenameMovePage?: (file: VaultFileRecord) => void;
  onDeletePage?: (file: VaultFileRecord) => void;
  onOpenCoverPicker: () => void;
  onOpenIconPicker: () => void;
  onStartReposition: () => void;
  onUndo: () => void;
  onImportMarkdown?: () => void;
  onDownloadMarkdown: () => void;
  onOpenSlashMenu: () => void;
  onOpenMultiLink: () => void;
  onInsertInlineDb: (viewType: DbViewType) => void;
  onOpenOrCreateCanvas: (sourceFile: VaultFileRecord) => void;
}

export function EditorTopBar({
  file,
  vaultName,
  breadcrumbTitle,
  isBreadcrumbUntitled,
  pageStyle,
  coverDisplay,
  effectiveFont,
  effectiveWidth,
  isPageLocked,
  availableFolders,
  currentFolderLabel,
  movingFolder,
  moveMenuOpen,
  onMoveMenuOpenChange,
  onSelectTargetFolder,
  onMoveToFolder,
  saveState,
  editedLabel,
  lastEditedTimestamp,
  showWordCount,
  wordCount,
  linkCopyState,
  contentsCopyState,
  copyAnnouncement,
  commentsOpen,
  openCommentCount,
  propertiesOpen,
  viewMode,
  onRetrySave,
  onCloseFile,
  onTogglePin,
  onOpenHistory,
  onSetCommentsOpen,
  onSetPropertiesOpen,
  onSetViewMode,
  onApplyStylePatch,
  onCopyPageLink,
  onCopyPageContents,
  onDuplicatePage,
  onRenameMovePage,
  onDeletePage,
  onOpenCoverPicker,
  onOpenIconPicker,
  onStartReposition,
  onUndo,
  onImportMarkdown,
  onDownloadMarkdown,
  onOpenSlashMenu,
  onOpenMultiLink,
  onInsertInlineDb,
  onOpenOrCreateCanvas,
}: EditorTopBarProps) {
  const linkLabel =
    linkCopyState === "copied"
      ? "Copied"
      : linkCopyState === "failed"
        ? "Copy failed"
        : "Copy link";

  return (
    <div className="sticky top-0 z-30 shrink-0 border-b border-border/80 bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur supports-backdrop-filter:bg-background/85 md:border-transparent md:pt-0">
      <div className="flex h-11 items-center justify-between gap-2 px-2 sm:px-3">
        <div className="flex min-w-0 items-center gap-1 text-[13px] md:gap-1.5">
          {onCloseFile && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Back to Home"
              title="Close page (Back to Home)"
              onClick={onCloseFile}
              className="size-9 shrink-0 rounded-md text-muted-foreground hover:bg-accent hover:text-foreground md:size-7"
            >
              <PikaIcon icon={ArrowLeftIcon} className="size-4" aria-hidden="true" />
            </Button>
          )}

          <div className="hidden min-w-0 items-center gap-1.5 md:flex">
            <span className="inline-flex size-5 shrink-0 items-center justify-center text-foreground/80">
              {pageStyle.icon ? (
                <PageIconView
                  icon={pageStyle.icon}
                  className="text-[15px]"
                  imageClassName="size-4 rounded object-contain"
                />
              ) : (
                <PikaIcon
                  icon={File02Icon}
                  className="size-3.5 text-muted-foreground"
                  aria-hidden="true"
                />
              )}
            </span>
            <h1
              id="workspace-content"
              tabIndex={-1}
              className={cn(
                "min-w-0 max-w-60 truncate text-[13px] font-medium outline-none",
                isBreadcrumbUntitled ? "text-muted-foreground" : "text-foreground",
              )}
            >
              {breadcrumbTitle}
            </h1>
          </div>

          {onMoveToFolder ? (
            <EditorMoveFolderMenu
              file={file}
              availableFolders={availableFolders}
              currentFolderLabel={currentFolderLabel}
              isPageLocked={isPageLocked}
              movingFolder={movingFolder}
              open={moveMenuOpen}
              onOpenChange={onMoveMenuOpenChange}
              onSelectFolder={onSelectTargetFolder}
              onRenameMovePage={onRenameMovePage}
            />
          ) : (
            <span
              className="hidden shrink-0 items-center rounded-md px-1.5 py-0.5 text-[12px] text-muted-foreground lg:inline-flex"
              title={file.folder ? `Folder: ${file.folder}` : "Stored locally on disk"}
            >
              {file.folder ? file.folder : "Local"}
            </span>
          )}

          {isPageLocked && (
            <span
              className="hidden shrink-0 items-center gap-1 rounded-md bg-accent px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground sm:inline-flex"
              title="Page is locked"
            >
              <PikaIcon icon={LockCloseIcon} className="size-3" aria-hidden="true" />
              <span>Locked</span>
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-1" aria-label="Page tools">
          <span
            className="hidden shrink-0 items-center gap-1.5 px-1.5 text-[12px] text-muted-foreground sm:inline-flex"
            aria-live="polite"
          >
            {saveState === "saved" && <span>{editedLabel}</span>}
            {saveState === "saving" && (
              <>
                <PikaIcon
                  icon={RefreshIcon}
                  className="size-3 animate-spin text-muted-foreground"
                  aria-hidden="true"
                />
                <span>Saving…</span>
              </>
            )}
            {saveState === "dirty" && <span>Unsaved</span>}
            {saveState === "error" && (
              <span className="inline-flex items-center gap-1 text-destructive">
                <PikaIcon icon={AlertCircleIcon} className="size-3.5" aria-hidden="true" />
                <span>Save failed</span>
                {onRetrySave && (
                  <button
                    type="button"
                    onClick={onRetrySave}
                    className="ml-0.5 cursor-pointer rounded px-1 font-medium underline underline-offset-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple"
                  >
                    Retry
                  </button>
                )}
              </span>
            )}
          </span>

          <div className="flex items-center gap-0.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void onCopyPageLink()}
              title="Copy page link"
              className="h-7 gap-1.5 rounded-md px-2 text-[12px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground pointer-coarse:min-h-10"
            >
              <PikaIcon
                icon={
                  linkCopyState === "copied"
                    ? CheckTickCircleIcon
                    : linkCopyState === "failed"
                      ? AlertCircleIcon
                      : CopyIcon
                }
                className={cn(
                  "size-3.5",
                  linkCopyState === "copied" && "text-success",
                  linkCopyState === "failed" && "text-destructive",
                )}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">{linkLabel}</span>
              <span className="sr-only sm:hidden">{linkLabel}</span>
            </Button>
            <output aria-live="polite" className="sr-only">
              {copyAnnouncement}
            </output>

            {onOpenHistory && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Version history"
                title="Version history"
                onClick={onOpenHistory}
                className="text-muted-foreground hover:text-foreground pointer-coarse:min-h-10"
              >
                <PikaIcon icon={ClockIcon} className="size-4" aria-hidden="true" />
              </Button>
            )}

            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-pressed={commentsOpen}
              aria-label={
                openCommentCount > 0
                  ? `${openCommentCount} open ${openCommentCount === 1 ? "comment" : "comments"}`
                  : "Comments"
              }
              title="Comments"
              onClick={() => onSetCommentsOpen((v) => !v)}
              className={cn(
                "h-7 gap-1 rounded-md px-2 text-[12px] font-medium pointer-coarse:min-h-10",
                commentsOpen
                  ? "bg-accent text-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <PikaIcon icon={ChatIcon} className="size-3.5" aria-hidden="true" />
              {openCommentCount > 0 && (
                <span className="font-mono text-[11px] tabular-nums">{openCommentCount}</span>
              )}
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-pressed={file.pinned}
              aria-label={file.pinned ? "Remove from favorites" : "Add to favorites"}
              title={file.pinned ? "Remove from favorites" : "Add to favorites"}
              onClick={onTogglePin}
              className={cn(
                "size-7 rounded-md pointer-coarse:min-h-10 pointer-coarse:min-w-10",
                file.pinned
                  ? "text-amber-500 hover:bg-amber-500/10 hover:text-amber-500"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <PikaIcon icon={StarIcon} className="size-4" aria-hidden="true" />
            </Button>

            <EditorOverflowMenu
              file={file}
              vaultName={vaultName}
              lastEditedTimestamp={lastEditedTimestamp}
              showWordCount={showWordCount}
              wordCount={wordCount}
              linkCopyState={linkCopyState}
              contentsCopyState={contentsCopyState}
              commentsOpen={commentsOpen}
              openCommentCount={openCommentCount}
              viewMode={viewMode}
              pageStyle={pageStyle}
              coverDisplay={coverDisplay}
              effectiveFont={effectiveFont}
              effectiveWidth={effectiveWidth}
              isPageLocked={isPageLocked}
              propertiesOpen={propertiesOpen}
              onSetPropertiesOpen={onSetPropertiesOpen}
              onSetCommentsOpen={onSetCommentsOpen}
              onSetViewMode={onSetViewMode}
              onApplyStylePatch={onApplyStylePatch}
              onCopyPageLink={onCopyPageLink}
              onCopyPageContents={onCopyPageContents}
              onDuplicatePage={onDuplicatePage}
              onRenameMovePage={onRenameMovePage}
              onDeletePage={onDeletePage}
              onOpenHistory={onOpenHistory}
              onOpenCoverPicker={onOpenCoverPicker}
              onOpenIconPicker={onOpenIconPicker}
              onStartReposition={onStartReposition}
              onUndo={onUndo}
              onImportMarkdown={onImportMarkdown}
              onDownloadMarkdown={onDownloadMarkdown}
              onOpenSlashMenu={onOpenSlashMenu}
              onOpenMultiLink={onOpenMultiLink}
              onInsertInlineDb={onInsertInlineDb}
              onOpenOrCreateCanvas={onOpenOrCreateCanvas}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
