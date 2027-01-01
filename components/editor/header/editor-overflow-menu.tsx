"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  AlertCircleIcon,
  ArrowRightIcon,
  ChatIcon,
  CheckTickCircleIcon,
  ClipboardCheckIcon,
  ClockIcon,
  CopyIcon,
  DeleteDustbin01Icon,
  LinkChainHorizontalIcon,
  LockCloseIcon,
  LockOpenIcon,
  SearchIcon,
  ThreeDotsMenuHorizontalIcon,
} from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EditorMoreSubmenu } from "@/components/editor/header/editor-more-submenu";
import { EditorStyleSubmenu } from "@/components/editor/header/editor-style-submenu";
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

export interface EditorOverflowMenuProps {
  file: VaultFileRecord;
  vaultName?: string;
  lastEditedTimestamp: string;
  showWordCount: boolean;
  wordCount: number;
  linkCopyState: "idle" | "copied" | "failed";
  contentsCopyState: "idle" | "copied" | "failed";
  commentsOpen: boolean;
  openCommentCount: number;
  viewMode: "blocks" | "split" | "source";
  pageStyle: PageStyle;
  coverDisplay: CoverDisplay | null;
  effectiveFont: PageFontPreference;
  effectiveWidth: PageWidthPreference;
  isPageLocked: boolean;
  propertiesOpen: boolean;
  onSetPropertiesOpen: (open: boolean) => void;
  onSetCommentsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onSetViewMode: React.Dispatch<React.SetStateAction<"blocks" | "split" | "source">>;
  onApplyStylePatch: (patch: PageStylePatch) => void;
  onCopyPageLink: () => Promise<void>;
  onCopyPageContents: () => Promise<void>;
  onDuplicatePage?: (file: VaultFileRecord) => void;
  onRenameMovePage?: (file: VaultFileRecord) => void;
  onDeletePage?: (file: VaultFileRecord) => void;
  onOpenHistory?: () => void;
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

export function EditorOverflowMenu({
  file,
  vaultName,
  lastEditedTimestamp,
  showWordCount,
  wordCount,
  linkCopyState,
  contentsCopyState,
  commentsOpen,
  openCommentCount,
  viewMode,
  pageStyle,
  coverDisplay,
  effectiveFont,
  effectiveWidth,
  isPageLocked,
  propertiesOpen,
  onSetPropertiesOpen,
  onSetCommentsOpen,
  onSetViewMode,
  onApplyStylePatch,
  onCopyPageLink,
  onCopyPageContents,
  onDuplicatePage,
  onRenameMovePage,
  onDeletePage,
  onOpenHistory,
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
}: EditorOverflowMenuProps) {
  const [open, setOpen] = React.useState(false);
  const [menuSearch, setMenuSearch] = React.useState("");
  const normalizedQuery = menuSearch.trim().toLowerCase();
  const matches = (...terms: string[]) =>
    !normalizedQuery || terms.some((t) => t.toLowerCase().includes(normalizedQuery));

  const closeMenu = () => setOpen(false);

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setMenuSearch("");
      }}
    >
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title="Page actions, appearance, and layout"
            aria-label="Page actions"
            className="size-7 rounded-md text-muted-foreground hover:bg-accent hover:text-foreground pointer-coarse:min-h-10 pointer-coarse:min-w-10"
          />
        }
      >
        <PikaIcon icon={ThreeDotsMenuHorizontalIcon} className="size-4" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={6}
        className="w-68 gap-0 rounded-xl border border-border bg-popover p-1.5 shadow-lg"
      >
        <div
          className="relative mb-1.5 px-0.5"
          onKeyDown={(e) => {
            if (e.key !== "Escape") e.stopPropagation();
          }}
        >
          <PikaIcon
            icon={SearchIcon}
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={menuSearch}
            onChange={(e) => setMenuSearch(e.target.value)}
            placeholder="Search actions..."
            aria-label="Search page actions"
            className="h-8 w-full rounded-lg border border-border bg-background/60 pr-2.5 pl-8 text-[13px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
          />
        </div>

        {matches("copy link", "url", "share") && (
          <DropdownMenuItem
            className="h-8 justify-between rounded-md px-2 text-[13px]"
            onClick={() => {
              closeMenu();
              void onCopyPageLink();
            }}
          >
            <span className="flex items-center gap-2.5">
              <PikaIcon
                icon={
                  linkCopyState === "copied"
                    ? CheckTickCircleIcon
                    : linkCopyState === "failed"
                      ? AlertCircleIcon
                      : LinkChainHorizontalIcon
                }
                className={cn(
                  "size-4 text-muted-foreground",
                  linkCopyState === "copied" && "text-success",
                  linkCopyState === "failed" && "text-destructive",
                )}
                aria-hidden="true"
              />
              <span>
                {linkCopyState === "copied"
                  ? "Link copied"
                  : linkCopyState === "failed"
                    ? "Copy failed"
                    : "Copy link"}
              </span>
            </span>
            <span className="text-[11px] text-muted-foreground/80">Ctrl+Alt+L</span>
          </DropdownMenuItem>
        )}

        {matches("copy page contents", "markdown", "copy text") && (
          <DropdownMenuItem
            className="h-8 rounded-md px-2 text-[13px]"
            onClick={() => {
              closeMenu();
              void onCopyPageContents();
            }}
          >
            <span className="flex items-center gap-2.5">
              <PikaIcon
                icon={
                  contentsCopyState === "copied"
                    ? CheckTickCircleIcon
                    : contentsCopyState === "failed"
                      ? AlertCircleIcon
                      : ClipboardCheckIcon
                }
                className={cn(
                  "size-4 text-muted-foreground",
                  contentsCopyState === "copied" && "text-success",
                  contentsCopyState === "failed" && "text-destructive",
                )}
                aria-hidden="true"
              />
              <span>
                {contentsCopyState === "copied"
                  ? "Contents copied"
                  : contentsCopyState === "failed"
                    ? "Copy failed"
                    : "Copy page contents"}
              </span>
            </span>
          </DropdownMenuItem>
        )}

        {onDuplicatePage && matches("duplicate", "clone", "copy page") && (
          <DropdownMenuItem
            className="h-8 justify-between rounded-md px-2 text-[13px]"
            onClick={() => {
              closeMenu();
              onDuplicatePage(file);
            }}
          >
            <span className="flex items-center gap-2.5">
              <PikaIcon
                icon={CopyIcon}
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <span>Duplicate</span>
            </span>
            <span className="text-[11px] text-muted-foreground/80">Ctrl+D</span>
          </DropdownMenuItem>
        )}

        {onRenameMovePage && matches("move to", "rename", "folder") && (
          <DropdownMenuItem
            className="h-8 justify-between rounded-md px-2 text-[13px]"
            onClick={() => {
              closeMenu();
              onRenameMovePage(file);
            }}
          >
            <span className="flex items-center gap-2.5">
              <PikaIcon
                icon={ArrowRightIcon}
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <span>Move to</span>
            </span>
            <span className="text-[11px] text-muted-foreground/80">Ctrl+⇧+P</span>
          </DropdownMenuItem>
        )}

        {matches("comments", "discuss", "feedback", "annotation") && (
          <DropdownMenuItem
            className="h-8 justify-between rounded-md px-2 text-[13px]"
            onClick={() => {
              closeMenu();
              onSetCommentsOpen((v) => !v);
            }}
          >
            <span className="flex items-center gap-2.5">
              <PikaIcon
                icon={ChatIcon}
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <span>{commentsOpen ? "Hide comments" : "Comments"}</span>
            </span>
            {openCommentCount > 0 && (
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {openCommentCount}
              </span>
            )}
          </DropdownMenuItem>
        )}

        {matches("view", "split", "source", "blocks", "markdown") && (
          <DropdownMenuItem
            className="h-8 justify-between rounded-md px-2 text-[13px]"
            onClick={() => {
              closeMenu();
              onSetViewMode((m) =>
                m === "blocks" ? "split" : m === "split" ? "source" : "blocks",
              );
            }}
          >
            <span className="flex items-center gap-2.5">
              <PikaIcon
                icon={ClockIcon}
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <span>Switch view mode</span>
            </span>
            <span className="text-[11px] text-muted-foreground/80 capitalize">{viewMode}</span>
          </DropdownMenuItem>
        )}

        {matches("history", "version", "snapshot", "restore", "backup") && (
          <DropdownMenuItem
            className="h-8 justify-between rounded-md px-2 text-[13px]"
            onClick={() => {
              closeMenu();
              onOpenHistory?.();
            }}
          >
            <span className="flex items-center gap-2.5">
              <PikaIcon
                icon={ClockIcon}
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <span>Version history</span>
            </span>
          </DropdownMenuItem>
        )}

        <DropdownMenuSeparator className="my-1.5" />

        {matches(
          "appearance",
          "layout",
          "font",
          "serif",
          "mono",
          "small text",
          "full width",
          "table of contents",
          "cover",
          "icon",
          "properties",
        ) && (
          <EditorStyleSubmenu
            pageStyle={pageStyle}
            coverDisplay={coverDisplay}
            effectiveFont={effectiveFont}
            effectiveWidth={effectiveWidth}
            propertiesOpen={propertiesOpen}
            onSetPropertiesOpen={onSetPropertiesOpen}
            onApplyStylePatch={onApplyStylePatch}
            onCloseParentMenu={closeMenu}
            onOpenCoverPicker={onOpenCoverPicker}
            onOpenIconPicker={onOpenIconPicker}
            onStartReposition={onStartReposition}
          />
        )}

        <DropdownMenuSeparator className="my-1.5" />

        {matches("lock", "read only", "unlock") && (
          <DropdownMenuCheckboxItem
            closeOnClick={false}
            checked={isPageLocked}
            onCheckedChange={(checked) => onApplyStylePatch({ locked: Boolean(checked) })}
            className="h-8 rounded-md px-2 pr-8 text-[13px]"
          >
            <PikaIcon
              icon={isPageLocked ? LockCloseIcon : LockOpenIcon}
              className="size-4 text-muted-foreground"
              aria-hidden="true"
            />
            <span>Lock page</span>
          </DropdownMenuCheckboxItem>
        )}

        {onDeletePage && matches("delete", "trash", "remove") && (
          <DropdownMenuItem
            variant="destructive"
            className="h-8 rounded-md px-2 text-[13px]"
            onClick={() => {
              closeMenu();
              onDeletePage(file);
            }}
          >
            <PikaIcon icon={DeleteDustbin01Icon} className="size-4" aria-hidden="true" />
            <span>Move to Trash</span>
          </DropdownMenuItem>
        )}

        <DropdownMenuSeparator className="my-1.5" />

        {matches(
          "more",
          "undo",
          "import",
          "export",
          "blocks",
          "split",
          "source",
          "canvas",
          "database",
          "link",
          "insert",
        ) && (
          <EditorMoreSubmenu
            file={file}
            viewMode={viewMode}
            onSetViewMode={onSetViewMode}
            onCloseParentMenu={closeMenu}
            onUndo={onUndo}
            onImportMarkdown={onImportMarkdown}
            onDownloadMarkdown={onDownloadMarkdown}
            onOpenSlashMenu={onOpenSlashMenu}
            onOpenMultiLink={onOpenMultiLink}
            onInsertInlineDb={onInsertInlineDb}
            onOpenOrCreateCanvas={onOpenOrCreateCanvas}
          />
        )}

        <DropdownMenuSeparator className="my-1.5" />

        <div className="flex flex-col gap-0.5 px-2 py-1 text-[11.5px] leading-snug text-muted-foreground">
          <p className="font-medium text-muted-foreground">Last edited</p>
          <p className="truncate text-foreground/75">{vaultName || "Local vault"}</p>
          <p>{lastEditedTimestamp}</p>
          {showWordCount && <p className="tabular-nums">{wordCount} words</p>}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
