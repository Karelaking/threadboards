"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { PikaIcon } from "@pikaicons/react";
import { PhotoImagePlusIcon } from "@pikaicons/core-free";

import {
  PageCoverPickerPopover,
  PageIconPickerPopover,
  PageIconView,
  PagePropertiesPanel,
} from "@/components/editor/page-customization";
import { BlockTrackerRail } from "@/components/editor/block-tracker-rail";
import { CommentsPanel } from "@/components/editor/comments-panel";
import { VaultMultiLinkDialog } from "@/components/editor/vault-multi-link-dialog";
import { EditorCoverBanner } from "@/components/editor/header/editor-cover-banner";
import {
  combineLeadingHeading,
  formatLastEditedTimestamp,
  formatRelativeEdited,
  splitLeadingHeading,
} from "@/components/editor/header/editor-markdown.utils";
import { EditorTopBar } from "@/components/editor/header/editor-top-bar";
import { useEditorComments } from "@/components/editor/hooks/use-editor-comments";
import { MarkdownSourcePane } from "@/components/editor/source/markdown-source-pane";
import { getOutgoingLinksForFile } from "@/lib/modus-graph";
import { computeAutoPairAction } from "@/lib/auto-pair";
import { extractDocumentStats, parseMarkdownToDocument } from "@/lib/markdown-blocks";
import { stripVaultExtension } from "@/lib/modus-canvas";
import type { DbViewType } from "@/lib/modus-db";
import { getVisiblePageTitle, isPageIdFileName } from "@/lib/modus-routes";
import {
  combineMarkdownFrontmatter,
  getCoverDisplay,
  parsePageProperties,
  parsePageStyle,
  type PageFontPreference,
  type PageStylePatch,
  type PageWidthPreference,
  setMarkdownProperty,
  splitMarkdownFrontmatter,
  updatePageStyle,
} from "@/lib/modus-page-style";
import {
  getAbsoluteVaultPath,
  saveVaultAsset,
  type VaultEditorSettings,
  type VaultFileRecord,
} from "@/lib/modus-vault";
import {
  isVaultIndexNativeAvailable,
  vaultIndexLinks,
  type FileLinksResult,
} from "@/lib/vault-index-native";
import { cn } from "cn";

const BlockNoteSurface = dynamic(
  () => import("@/components/editor/blocknote-surface").then((mod) => mod.BlockNoteSurface),
  {
    ssr: false,
    loading: () => (
      <div className="flex min-h-104 flex-col gap-3 px-8 py-6">
        <div className="h-8 w-2/3 animate-pulse rounded-md bg-surface" />
        <div className="h-4 w-5/6 animate-pulse rounded-md bg-surface/75" />
        <div className="h-4 w-4/6 animate-pulse rounded-md bg-surface/65" />
        <div className="mt-2 h-24 w-full animate-pulse rounded-xl bg-surface/50" />
      </div>
    ),
  },
);

export interface BlockEditorProps {
  file: VaultFileRecord;
  allFiles: VaultFileRecord[];
  folders?: string[];
  settings: VaultEditorSettings;
  saveState: "saved" | "saving" | "dirty" | "error";
  onRetrySave?: () => void;
  onChangeMarkdown: (nextMarkdown: string, sourcePath?: string) => void;
  onTitleChange?: (nextTitle: string, sourcePath?: string) => void;
  onIconChange?: (nextIcon: string | null, sourcePath?: string) => void;
  onTogglePin: () => void;
  onOpenWikiLink: (noteName: string) => void;
  onOpenOrCreateCanvas: (sourceFile: VaultFileRecord) => void;
  onDownloadMarkdown: () => void;
  onOpenHistory?: () => void;
  vaultName?: string;
  onCloseFile?: () => void;
  onImportMarkdown?: () => void;
  onDuplicatePage?: (file: VaultFileRecord) => void;
  onRenameMovePage?: (file: VaultFileRecord) => void;
  onMoveToFolder?: (file: VaultFileRecord, targetFolder: string) => Promise<void> | void;
  /** Open the Move to folder picker once when a freshly created page mounts. */
  autoOpenMoveTo?: boolean;
  onDeletePage?: (file: VaultFileRecord) => void;
  onCreateStandaloneNote?: (title: string, body: string, folder: string) => Promise<string | null>;
  onUpdateExternalFile?: (relPath: string, nextMarkdown: string) => Promise<void> | void;
}

function BlockEditorSession({
  file,
  allFiles,
  folders = [],
  settings,
  saveState,
  onRetrySave,
  onChangeMarkdown,
  onTitleChange,
  onIconChange,
  onTogglePin,
  onOpenWikiLink,
  onOpenOrCreateCanvas,
  onDownloadMarkdown,
  onOpenHistory,
  vaultName,
  onCloseFile,
  onImportMarkdown,
  onDuplicatePage,
  onRenameMovePage,
  onMoveToFolder,
  autoOpenMoveTo = false,
  onDeletePage,
  onCreateStandaloneNote,
  onUpdateExternalFile,
}: BlockEditorProps) {
  const initialSplit = React.useMemo(() => splitMarkdownFrontmatter(file.content), [file.content]);
  const initialHeadingSplit = React.useMemo(
    () => splitLeadingHeading(initialSplit.body),
    [initialSplit.body],
  );
  const [frontmatter, setFrontmatter] = React.useState(initialSplit.frontmatter);
  const [titleDraft, setTitleDraft] = React.useState(initialHeadingSplit.title);
  const [bodyDraft, setBodyDraft] = React.useState(initialHeadingSplit.body);
  const [rawSource, setRawSource] = React.useState(file.content);
  const [externalRevision, setExternalRevision] = React.useState(0);
  const [viewMode, setViewMode] = React.useState<"blocks" | "split" | "source">("blocks");
  const [multiLinkOpen, setMultiLinkOpen] = React.useState(false);
  const [iconPickerOpen, setIconPickerOpen] = React.useState(false);
  const [coverPickerOpen, setCoverPickerOpen] = React.useState(false);
  const [linkCopyState, setLinkCopyState] = React.useState<"idle" | "copied" | "failed">("idle");
  const [contentsCopyState, setContentsCopyState] = React.useState<"idle" | "copied" | "failed">(
    "idle",
  );
  const [copyAnnouncement, setCopyAnnouncement] = React.useState("");
  const copyTimersRef = React.useRef<{ link: number | null; contents: number | null }>({
    link: null,
    contents: null,
  });
  const lastCopyMessageRef = React.useRef("");
  const [propertiesOpen, setPropertiesOpen] = React.useState(false);
  const [repositionMode, setRepositionMode] = React.useState(false);
  const [coverUploading, setCoverUploading] = React.useState(false);
  const [coverUploadError, setCoverUploadError] = React.useState<string | null>(null);
  const [iconUploading, setIconUploading] = React.useState(false);
  const [iconUploadError, setIconUploadError] = React.useState<string | null>(null);
  const [movingFolder, setMovingFolder] = React.useState(false);
  const [moveMenuOpen, setMoveMenuOpen] = React.useState(false);
  const autoOpenMoveToAtRef = React.useRef(0);
  const autoOpenMoveToDoneRef = React.useRef(false);

  const availableFolders = React.useMemo(() => {
    const set = new Set<string>();
    for (const f of folders) {
      if (f && f.trim()) set.add(f.trim());
    }
    for (const item of allFiles) {
      if (!item.folder) continue;
      const parts = item.folder.split("/");
      let acc = "";
      for (const part of parts) {
        if (!part) continue;
        acc = acc ? `${acc}/${part}` : part;
        set.add(acc);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allFiles, folders]);

  const currentFolderLabel = file.folder ? (file.folder.split("/").pop() ?? file.folder) : "Root";

  const handleSelectTargetFolder = React.useCallback(
    async (targetFolder: string) => {
      if (!onMoveToFolder || targetFolder === file.folder) {
        setMoveMenuOpen(false);
        return;
      }
      setMoveMenuOpen(false);
      setMovingFolder(true);
      try {
        await onMoveToFolder(file, targetFolder);
      } finally {
        setMovingFolder(false);
      }
    },
    [file, onMoveToFolder],
  );

  const scrollContainerRef = React.useRef<HTMLDivElement | null>(null);
  const editorColumnRef = React.useRef<HTMLDivElement | null>(null);
  const titleInputRef = React.useRef<HTMLTextAreaElement | null>(null);
  const openSlashMenuRef = React.useRef<(() => void) | null>(null);
  const insertLinksTextRef = React.useRef<((targets: VaultFileRecord[]) => void) | null>(null);
  const insertInlineDbRef = React.useRef<((initialView?: DbViewType) => void) | null>(null);
  const filePathRef = React.useRef(file.path);
  const frontmatterRef = React.useRef(frontmatter);
  const titleDraftRef = React.useRef(titleDraft);
  const bodyDraftRef = React.useRef(bodyDraft);
  const rawSourceRef = React.useRef(rawSource);
  const onChangeMarkdownRef = React.useRef(onChangeMarkdown);
  const onTitleChangeRef = React.useRef(onTitleChange);
  const onIconChangeRef = React.useRef(onIconChange);

  React.useEffect(() => {
    filePathRef.current = file.path;
    frontmatterRef.current = frontmatter;
    titleDraftRef.current = titleDraft;
    bodyDraftRef.current = bodyDraft;
    rawSourceRef.current = rawSource;
    onChangeMarkdownRef.current = onChangeMarkdown;
    onTitleChangeRef.current = onTitleChange;
    onIconChangeRef.current = onIconChange;
  }, [
    file.path,
    frontmatter,
    titleDraft,
    bodyDraft,
    rawSource,
    onChangeMarkdown,
    onTitleChange,
    onIconChange,
  ]);

  const applyFrontmatterOnly = React.useCallback((nextRaw: string) => {
    if (nextRaw === rawSourceRef.current) return;
    const nextSplit = splitMarkdownFrontmatter(nextRaw);
    setFrontmatter(nextSplit.frontmatter);
    frontmatterRef.current = nextSplit.frontmatter;
    setRawSource(nextRaw);
    rawSourceRef.current = nextRaw;
    onChangeMarkdownRef.current(nextRaw, filePathRef.current);
  }, []);

  const comments = useEditorComments({
    frontmatter,
    viewMode,
    setViewMode,
    rawSourceRef,
    editorColumnRef,
    applyFrontmatterOnly,
  });

  const deferredBody = React.useDeferredValue(bodyDraft);
  const stats = React.useMemo(() => {
    const parsed = parseMarkdownToDocument(deferredBody);
    return extractDocumentStats(parsed.blocks);
  }, [deferredBody]);

  const handleRawMarkdownChange = React.useCallback((nextRaw: string) => {
    setRawSource(nextRaw);
    rawSourceRef.current = nextRaw;
    const nextSplit = splitMarkdownFrontmatter(nextRaw);
    const nextHeadingSplit = splitLeadingHeading(nextSplit.body);
    setFrontmatter(nextSplit.frontmatter);
    frontmatterRef.current = nextSplit.frontmatter;
    setTitleDraft(nextHeadingSplit.title);
    titleDraftRef.current = nextHeadingSplit.title;
    setBodyDraft(nextHeadingSplit.body);
    bodyDraftRef.current = nextHeadingSplit.body;
    setExternalRevision((n) => n + 1);
    onChangeMarkdownRef.current(nextRaw, filePathRef.current);
    onTitleChangeRef.current?.(nextHeadingSplit.title.trim(), filePathRef.current);
  }, []);

  const handleTitleChange = React.useCallback((nextTitle: string) => {
    const singleLine = nextTitle.replace(/\r?\n/g, " ");
    setTitleDraft(singleLine);
    titleDraftRef.current = singleLine;
    const combinedBody = combineLeadingHeading(singleLine, bodyDraftRef.current);
    const full = combineMarkdownFrontmatter(frontmatterRef.current, combinedBody);
    setRawSource(full);
    rawSourceRef.current = full;
    onChangeMarkdownRef.current(full, filePathRef.current);
    onTitleChangeRef.current?.(singleLine.trim(), filePathRef.current);
  }, []);

  React.useLayoutEffect(() => {
    const el = titleInputRef.current;
    if (!el) return;
    if (typeof CSS !== "undefined" && CSS.supports("field-sizing", "content")) {
      el.style.height = "";
      return;
    }
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [titleDraft, viewMode]);

  React.useEffect(() => {
    const timers = copyTimersRef.current;
    return () => {
      if (timers.link !== null) window.clearTimeout(timers.link);
      if (timers.contents !== null) window.clearTimeout(timers.contents);
    };
  }, []);

  const [nativeLinks, setNativeLinks] = React.useState<{
    path: string;
    result: FileLinksResult;
  } | null>(null);

  React.useEffect(() => {
    if (!isVaultIndexNativeAvailable()) return;
    const absPath = getAbsoluteVaultPath();
    if (!absPath) return;
    let cancelled = false;
    void vaultIndexLinks(absPath, file.path)
      .then((result) => {
        if (!cancelled) setNativeLinks({ path: file.path, result });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [file.path, allFiles.length]);

  const fileByPath = React.useMemo(() => {
    const map = new Map<string, VaultFileRecord>();
    for (const item of allFiles) map.set(item.path, item);
    return map;
  }, [allFiles]);

  const outgoingLinks = React.useMemo(() => {
    const base = getOutgoingLinksForFile(allFiles, file, rawSource);
    if (
      !nativeLinks ||
      nativeLinks.path !== file.path ||
      nativeLinks.result.outgoing.length === 0
    ) {
      return base;
    }
    const seen = new Set(base.map((f) => f.path));
    const merged = base.slice();
    for (const p of nativeLinks.result.outgoing) {
      if (p === file.path || seen.has(p)) continue;
      const target = fileByPath.get(p);
      if (target) {
        seen.add(p);
        merged.push(target);
      }
    }
    return merged;
  }, [allFiles, file, fileByPath, nativeLinks, rawSource]);

  const handleConfirmMultiLinks = React.useCallback(
    (selectedFiles: VaultFileRecord[]) => {
      if (selectedFiles.length === 0) return;
      if (viewMode === "source") {
        const additions = selectedFiles
          .map((f) => `- [[${getVisiblePageTitle(f.title)}]]`)
          .join("\n");
        handleRawMarkdownChange(`${rawSourceRef.current.trimEnd()}\n\n${additions}\n`);
        return;
      }
      insertLinksTextRef.current?.(selectedFiles);
    },
    [handleRawMarkdownChange, viewMode],
  );

  const handleBlockNoteBodyChange = React.useCallback((nextBody: string) => {
    setBodyDraft(nextBody);
    bodyDraftRef.current = nextBody;
    const combinedBody = combineLeadingHeading(titleDraftRef.current, nextBody);
    const full = combineMarkdownFrontmatter(frontmatterRef.current, combinedBody);
    setRawSource(full);
    rawSourceRef.current = full;
    onChangeMarkdownRef.current(full, filePathRef.current);
  }, []);

  const titlePlaceholder = React.useMemo(
    () => (isPageIdFileName(file.path) ? "New page" : stripVaultExtension(file.name) || "New page"),
    [file.name, file.path],
  );
  const breadcrumbTitle = titleDraft.trim() || file.title.trim() || "New page";
  const isBreadcrumbUntitled = !titleDraft.trim() && !file.title.trim();

  const pageStyle = React.useMemo(() => parsePageStyle(frontmatter), [frontmatter]);
  const pageProperties = React.useMemo(() => parsePageProperties(frontmatter), [frontmatter]);
  const coverDisplay = React.useMemo(() => getCoverDisplay(pageStyle.cover), [pageStyle.cover]);
  const effectiveWidth: PageWidthPreference =
    pageStyle.pageWidth ?? (settings.editorWidth === "readable" ? "readable" : "wide");
  const effectiveFont: PageFontPreference = pageStyle.pageFont ?? settings.fontStyle;
  const effectiveFontSize = pageStyle.smallText ? "sm" : settings.fontSize;
  const containerWidthClass = effectiveWidth === "wide" ? "max-w-full" : "max-w-[820px]";
  const isPageLocked = pageStyle.locked;

  const handleSourceKeyDown = React.useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (isPageLocked || !settings.autoPairBrackets) return;
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const value = el.value;
      const action = computeAutoPairAction({
        key: e.key,
        prevChar: start > 0 ? value[start - 1] : "",
        prevPrevChar: start > 1 ? value[start - 2] : "",
        nextChar: end < value.length ? value[end] : "",
        selectedText: value.slice(start, end),
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        isComposing: e.nativeEvent.isComposing,
      });
      if (!action) return;
      e.preventDefault();
      if (action.kind === "skip") {
        el.setSelectionRange(start + 1, start + 1);
        return;
      }
      let nextValue = value;
      let nextStart = start;
      let nextEnd = end;
      if (action.kind === "delete-pair") {
        nextValue = value.slice(0, start - 1) + value.slice(start + 1);
        nextStart = start - 1;
        nextEnd = start - 1;
      } else if (action.kind === "insert-pair") {
        nextValue = value.slice(0, start) + action.text + value.slice(end);
        nextStart = start + action.cursorOffset;
        nextEnd = nextStart;
      } else if (action.kind === "wrap") {
        nextValue = value.slice(0, start) + action.text + value.slice(end);
        nextStart = start + action.selectStartOffset;
        nextEnd = start + action.selectEndOffset;
      }
      handleRawMarkdownChange(nextValue);
      window.requestAnimationFrame(() => el.setSelectionRange(nextStart, nextEnd));
    },
    [handleRawMarkdownChange, isPageLocked, settings.autoPairBrackets],
  );

  React.useEffect(() => {
    if (!autoOpenMoveTo || isPageLocked || autoOpenMoveToDoneRef.current) return;
    const timer = setTimeout(() => {
      autoOpenMoveToDoneRef.current = true;
      autoOpenMoveToAtRef.current = Date.now();
      setMoveMenuOpen(true);
    }, 250);
    return () => clearTimeout(timer);
  }, [autoOpenMoveTo, isPageLocked, file.path]);

  const [prevAutoOpenMoveTo, setPrevAutoOpenMoveTo] = React.useState(autoOpenMoveTo);
  if (prevAutoOpenMoveTo !== autoOpenMoveTo) {
    setPrevAutoOpenMoveTo(autoOpenMoveTo);
    if (!autoOpenMoveTo && moveMenuOpen) setMoveMenuOpen(false);
  }

  const handleMoveMenuOpenChange = React.useCallback(
    (open: boolean, details?: { reason?: string }) => {
      if (
        !open &&
        Date.now() - autoOpenMoveToAtRef.current < 1500 &&
        (details?.reason === "focus-out" || details?.reason === "outside-press")
      ) {
        return;
      }
      setMoveMenuOpen(open);
    },
    [],
  );

  const editedLabel = React.useMemo(() => formatRelativeEdited(file.updatedAt), [file.updatedAt]);
  const lastEditedTimestamp = React.useMemo(
    () => formatLastEditedTimestamp(file.updatedAt),
    [file.updatedAt],
  );

  const reportCopy = React.useCallback((kind: "link" | "contents", ok: boolean) => {
    const setState = kind === "link" ? setLinkCopyState : setContentsCopyState;
    const existing = copyTimersRef.current[kind];
    if (existing !== null) window.clearTimeout(existing);
    setState(ok ? "copied" : "failed");
    let message = ok ? (kind === "link" ? "Link copied" : "Contents copied") : "Copy failed";
    if (message === lastCopyMessageRef.current) message += "\u00A0";
    lastCopyMessageRef.current = message;
    setCopyAnnouncement("");
    requestAnimationFrame(() => setCopyAnnouncement(message));
    copyTimersRef.current[kind] = window.setTimeout(() => {
      setState("idle");
      setCopyAnnouncement("");
      copyTimersRef.current[kind] = null;
    }, 2000);
  }, []);

  const handleCopyPageLink = React.useCallback(async () => {
    if (typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      reportCopy("link", true);
    } catch {
      reportCopy("link", false);
    }
  }, [reportCopy]);

  const handleCopyPageContents = React.useCallback(async () => {
    try {
      await navigator.clipboard.writeText(rawSourceRef.current);
      reportCopy("contents", true);
    } catch {
      reportCopy("contents", false);
    }
  }, [reportCopy]);

  const handleUndoAction = React.useCallback(() => {
    const editable = editorColumnRef.current?.querySelector('.bn-editor [contenteditable="true"]');
    if (editable instanceof HTMLElement) editable.focus();
    try {
      document.execCommand("undo");
    } catch {}
  }, []);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      const target = e.target;
      const isFormControl =
        target instanceof HTMLElement && Boolean(target.closest("input, textarea, select"));
      if (e.altKey && (key === "l" || e.code === "KeyL")) {
        e.preventDefault();
        void handleCopyPageLink();
        return;
      }
      if (e.shiftKey && !e.altKey && (key === "p" || e.code === "KeyP") && onRenameMovePage) {
        e.preventDefault();
        onRenameMovePage(file);
        return;
      }
      if (
        !e.shiftKey &&
        !e.altKey &&
        (key === "d" || e.code === "KeyD") &&
        !isFormControl &&
        onDuplicatePage
      ) {
        e.preventDefault();
        onDuplicatePage(file);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [file, handleCopyPageLink, onDuplicatePage, onRenameMovePage]);

  const applyPageStylePatch = React.useCallback(
    (patch: PageStylePatch) => {
      const nextRaw = updatePageStyle(rawSourceRef.current, patch);
      applyFrontmatterOnly(nextRaw);
      if (patch.icon !== undefined) {
        onIconChangeRef.current?.(parsePageStyle(nextRaw).icon, filePathRef.current);
      }
    },
    [applyFrontmatterOnly],
  );

  const handleSetPageProperty = React.useCallback(
    (key: string, value: string | null) => {
      applyFrontmatterOnly(setMarkdownProperty(rawSourceRef.current, key, value));
    },
    [applyFrontmatterOnly],
  );

  const handleUploadCover = React.useCallback(
    async (uploadFile: File) => {
      if (!uploadFile.type.startsWith("image/")) {
        setCoverUploadError("Choose an image file (PNG, JPG, WebP, GIF, or AVIF).");
        return;
      }
      setCoverUploading(true);
      setCoverUploadError(null);
      try {
        const assetUrl = await saveVaultAsset(uploadFile);
        applyPageStylePatch({ cover: assetUrl, coverPosition: 50 });
        setRepositionMode(false);
        setCoverPickerOpen(false);
      } catch (err) {
        setCoverUploadError(err instanceof Error ? err.message : "Could not save the cover image.");
      } finally {
        setCoverUploading(false);
      }
    },
    [applyPageStylePatch],
  );

  const handleUploadIcon = React.useCallback(
    async (uploadFile: File) => {
      if (!uploadFile.type.startsWith("image/")) {
        setIconUploadError("Choose an image file (PNG, JPG, WebP, GIF, SVG, or AVIF).");
        return;
      }
      setIconUploading(true);
      setIconUploadError(null);
      try {
        const assetUrl = await saveVaultAsset(uploadFile);
        applyPageStylePatch({ icon: assetUrl });
        setIconPickerOpen(false);
      } catch (err) {
        setIconUploadError(err instanceof Error ? err.message : "Could not save the icon image.");
      } finally {
        setIconUploading(false);
      }
    },
    [applyPageStylePatch],
  );

  const iconPickerTrigger = (
    <button
      type="button"
      title={pageStyle.icon ? "Change icon" : "Add icon"}
      className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-brand-purple-soft hover:text-brand-purple focus-visible:outline-2 focus-visible:outline-brand-purple"
    >
      <span
        aria-hidden="true"
        className="inline-flex size-4 items-center justify-center leading-none"
      >
        {pageStyle.icon ? (
          <PageIconView
            icon={pageStyle.icon}
            className="text-sm"
            imageClassName="size-4 object-contain"
          />
        ) : (
          <span className="text-sm leading-none">😀</span>
        )}
      </span>
      <span>{pageStyle.icon ? "Change icon" : "Add icon"}</span>
    </button>
  );

  const coverPickerTrigger = (
    <button
      type="button"
      title={pageStyle.cover ? "Change cover" : "Add cover"}
      className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-brand-purple-soft hover:text-brand-purple focus-visible:outline-2 focus-visible:outline-brand-purple"
    >
      <PikaIcon icon={PhotoImagePlusIcon} className="size-3.5" aria-hidden="true" />
      <span>{pageStyle.cover ? "Change cover" : "Add cover"}</span>
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <EditorTopBar
        file={file}
        vaultName={vaultName}
        breadcrumbTitle={breadcrumbTitle}
        isBreadcrumbUntitled={isBreadcrumbUntitled}
        pageStyle={pageStyle}
        coverDisplay={coverDisplay}
        effectiveFont={effectiveFont}
        effectiveWidth={effectiveWidth}
        isPageLocked={isPageLocked}
        availableFolders={availableFolders}
        currentFolderLabel={currentFolderLabel}
        movingFolder={movingFolder}
        moveMenuOpen={moveMenuOpen}
        onMoveMenuOpenChange={handleMoveMenuOpenChange}
        onSelectTargetFolder={handleSelectTargetFolder}
        onMoveToFolder={onMoveToFolder}
        saveState={saveState}
        editedLabel={editedLabel}
        lastEditedTimestamp={lastEditedTimestamp}
        showWordCount={settings.showWordCount}
        wordCount={stats.wordCount}
        linkCopyState={linkCopyState}
        contentsCopyState={contentsCopyState}
        copyAnnouncement={copyAnnouncement}
        commentsOpen={comments.commentsOpen}
        openCommentCount={comments.openCommentCount}
        propertiesOpen={propertiesOpen}
        viewMode={viewMode}
        onRetrySave={onRetrySave}
        onCloseFile={onCloseFile}
        onTogglePin={onTogglePin}
        onOpenHistory={onOpenHistory}
        onSetCommentsOpen={comments.setCommentsOpen}
        onSetPropertiesOpen={setPropertiesOpen}
        onSetViewMode={setViewMode}
        onApplyStylePatch={applyPageStylePatch}
        onCopyPageLink={handleCopyPageLink}
        onCopyPageContents={handleCopyPageContents}
        onDuplicatePage={onDuplicatePage}
        onRenameMovePage={onRenameMovePage}
        onDeletePage={onDeletePage}
        onOpenCoverPicker={() => setCoverPickerOpen(true)}
        onOpenIconPicker={() => setIconPickerOpen(true)}
        onStartReposition={() => setRepositionMode(true)}
        onUndo={handleUndoAction}
        onImportMarkdown={onImportMarkdown}
        onDownloadMarkdown={onDownloadMarkdown}
        onOpenSlashMenu={() => openSlashMenuRef.current?.()}
        onOpenMultiLink={() => setMultiLinkOpen(true)}
        onInsertInlineDb={(viewType) => insertInlineDbRef.current?.(viewType)}
        onOpenOrCreateCanvas={onOpenOrCreateCanvas}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
          <div ref={scrollContainerRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            {viewMode !== "source" && coverDisplay && (
              <EditorCoverBanner
                coverDisplay={coverDisplay}
                coverPosition={pageStyle.coverPosition}
                repositionMode={repositionMode}
                onSetRepositionMode={setRepositionMode}
                onOpenCoverPicker={() => setCoverPickerOpen(true)}
                onChangePosition={(position) => applyPageStylePatch({ coverPosition: position })}
                onRemoveCover={() => applyPageStylePatch({ cover: null })}
              />
            )}

            <div
              className={cn(
                "group/page-top mx-auto flex w-full flex-1 flex-col px-1.5 pb-10 sm:px-2.5",
                containerWidthClass,
                coverDisplay && viewMode !== "source" ? "pt-0" : "pt-8 sm:pt-12",
              )}
            >
              {viewMode !== "source" && (
                <div
                  className={cn(
                    "relative",
                    (pageStyle.icon || coverDisplay) && "modus-page-decorated",
                  )}
                >
                  <div className="flex items-end justify-between gap-2 px-2 sm:px-3">
                    <div
                      className={cn("min-w-0", coverDisplay && pageStyle.icon ? "-mt-10" : "pt-3")}
                    >
                      {pageStyle.icon ? (
                        <PageIconPickerPopover
                          icon={pageStyle.icon}
                          onSelect={(icon) => applyPageStylePatch({ icon })}
                          onRemove={() => applyPageStylePatch({ icon: null })}
                          onUpload={handleUploadIcon}
                          uploading={iconUploading}
                          uploadError={iconUploadError}
                          open={iconPickerOpen}
                          onOpenChange={(next) => {
                            setIconPickerOpen(next);
                            if (next) setIconUploadError(null);
                          }}
                          trigger={
                            <button
                              type="button"
                              aria-label="Change page icon"
                              title="Change icon"
                              className="relative inline-flex size-20 cursor-pointer items-center justify-center overflow-visible rounded-2xl border border-transparent bg-transparent text-[4.5rem] leading-none transition-colors hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-brand-purple"
                            >
                              <span className="relative z-1 flex size-full items-center justify-center">
                                <PageIconView
                                  icon={pageStyle.icon}
                                  className="text-[4.5rem] leading-none"
                                  imageClassName="size-[4.75rem] rounded-2xl border border-border/70 bg-background object-cover"
                                />
                              </span>
                            </button>
                          }
                          align="start"
                        />
                      ) : (
                        <div className="flex items-center gap-1 opacity-65 transition-opacity focus-within:opacity-100 hover:opacity-100 group-hover/page-top:opacity-100">
                          <PageIconPickerPopover
                            icon={pageStyle.icon}
                            onSelect={(icon) => applyPageStylePatch({ icon })}
                            onRemove={() => applyPageStylePatch({ icon: null })}
                            onUpload={handleUploadIcon}
                            uploading={iconUploading}
                            uploadError={iconUploadError}
                            open={iconPickerOpen}
                            onOpenChange={(next) => {
                              setIconPickerOpen(next);
                              if (next) setIconUploadError(null);
                            }}
                            trigger={iconPickerTrigger}
                            align="start"
                          />
                          <PageCoverPickerPopover
                            cover={pageStyle.cover}
                            coverDisplay={coverDisplay}
                            coverPosition={pageStyle.coverPosition}
                            onSelect={(cover) => {
                              applyPageStylePatch({ cover });
                              setRepositionMode(false);
                            }}
                            onRemove={() => {
                              applyPageStylePatch({ cover: null });
                              setRepositionMode(false);
                            }}
                            onChangePosition={(position) =>
                              applyPageStylePatch({ coverPosition: position })
                            }
                            onUpload={handleUploadCover}
                            uploading={coverUploading}
                            uploadError={coverUploadError}
                            open={coverPickerOpen}
                            onOpenChange={setCoverPickerOpen}
                            trigger={coverPickerTrigger}
                            align="start"
                          />
                        </div>
                      )}
                    </div>
                    {pageStyle.icon && (
                      <div className="mb-1 flex shrink-0 items-center gap-1 opacity-0 transition-opacity focus-within:opacity-100 hover:opacity-100 group-hover/page-top:opacity-100">
                        <PageCoverPickerPopover
                          cover={pageStyle.cover}
                          coverDisplay={coverDisplay}
                          coverPosition={pageStyle.coverPosition}
                          onSelect={(cover) => {
                            applyPageStylePatch({ cover });
                            setRepositionMode(false);
                          }}
                          onRemove={() => {
                            applyPageStylePatch({ cover: null });
                            setRepositionMode(false);
                          }}
                          onChangePosition={(position) =>
                            applyPageStylePatch({ coverPosition: position })
                          }
                          onUpload={handleUploadCover}
                          uploading={coverUploading}
                          uploadError={coverUploadError}
                          open={coverPickerOpen}
                          onOpenChange={setCoverPickerOpen}
                          trigger={coverPickerTrigger}
                          align="end"
                        />
                      </div>
                    )}
                  </div>

                  {propertiesOpen && (
                    <PagePropertiesPanel
                      properties={pageProperties}
                      onSetProperty={handleSetPageProperty}
                      onClose={() => setPropertiesOpen(false)}
                    />
                  )}
                </div>
              )}

              {frontmatter &&
                !propertiesOpen &&
                viewMode !== "source" &&
                pageProperties.length > 0 && (
                  <div className="mx-3 mb-4 flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-surface/50 px-3 py-2 font-mono text-xs text-muted-foreground sm:mx-4">
                    <div className="min-w-0 truncate">
                      <span className="font-semibold text-foreground/80">Properties</span>
                      <span className="text-muted-foreground/70"> · </span>
                      {pageProperties.map((p) => `${p.key}: ${p.value || "…"}`).join(" · ")}
                    </div>
                    <button
                      type="button"
                      onClick={() => setViewMode("source")}
                      className="min-h-6 shrink-0 cursor-pointer rounded px-1 font-sans text-xs font-medium text-foreground/80 underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-brand-purple"
                    >
                      Edit source
                    </button>
                  </div>
                )}

              <div
                ref={editorColumnRef}
                className={cn(
                  "flex-1",
                  viewMode === "split" ? "grid gap-6 lg:grid-cols-2 lg:items-start" : "block",
                )}
              >
                {viewMode !== "source" && (
                  <div className="min-w-0">
                    <div
                      className={cn(
                        "px-2 pt-3 pb-1 sm:px-3",
                        settings.showLineNumbers && "pl-11 sm:pl-11",
                      )}
                    >
                      <textarea
                        ref={titleInputRef}
                        rows={1}
                        value={titleDraft}
                        readOnly={isPageLocked}
                        spellCheck
                        autoCorrect="on"
                        autoCapitalize="sentences"
                        onChange={(e) => handleTitleChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                            const editable = editorColumnRef.current?.querySelector(
                              '.bn-editor [contenteditable="true"]',
                            );
                            if (editable instanceof HTMLElement) editable.focus();
                          }
                        }}
                        placeholder={titlePlaceholder}
                        aria-label="Page title"
                        className={cn(
                          "h-auto min-h-[1.15em] w-full resize-none overflow-hidden bg-transparent text-[clamp(2.1rem,4vw,2.55rem)] leading-[1.15] font-bold tracking-tight text-foreground outline-none field-sizing-content placeholder:text-muted-foreground/38",
                          effectiveFont === "serif"
                            ? "font-serif tracking-[-0.02em]"
                            : effectiveFont === "mono"
                              ? "font-mono tracking-tight"
                              : "font-heading",
                        )}
                      />
                    </div>
                    <BlockNoteSurface
                      markdownBody={bodyDraft}
                      editable={!isPageLocked}
                      externalRevision={externalRevision}
                      fontStyle={effectiveFont}
                      fontSize={effectiveFontSize}
                      vaultFiles={allFiles}
                      currentFilePath={file.path}
                      settings={settings}
                      onOpenWikiLink={onOpenWikiLink}
                      onCreateStandaloneNote={onCreateStandaloneNote}
                      onUpdateExternalFile={onUpdateExternalFile}
                      onOpenOrCreateCanvas={() => onOpenOrCreateCanvas(file)}
                      onImportMarkdown={onImportMarkdown}
                      onChangeBody={handleBlockNoteBodyChange}
                      openSlashMenuRef={openSlashMenuRef}
                      insertLinksTextRef={insertLinksTextRef}
                      insertInlineDbRef={insertInlineDbRef}
                      activeCommentId={comments.activeCommentId}
                      resolvedCommentIds={comments.resolvedCommentIds}
                      onRequestAddComment={comments.handleRequestAddComment}
                      onSelectCommentThread={comments.handleSelectCommentThread}
                      unwrapCommentAnchorRef={comments.unwrapCommentAnchorRef}
                    />
                  </div>
                )}

                {viewMode !== "blocks" && (
                  <MarkdownSourcePane
                    rawSource={rawSource}
                    isPageLocked={isPageLocked}
                    showLineNumbers={settings.showLineNumbers}
                    onChangeRaw={handleRawMarkdownChange}
                    onKeyDown={handleSourceKeyDown}
                  />
                )}
              </div>
            </div>
          </div>

          {settings.showOutline && viewMode !== "source" && !comments.commentsOpen && (
            <BlockTrackerRail
              scrollContainerRef={scrollContainerRef}
              editorRootRef={editorColumnRef}
              contentKey={file.path}
            />
          )}
        </div>

        <CommentsPanel
          open={comments.commentsOpen}
          threads={comments.commentThreads}
          activeThreadId={comments.activeCommentId}
          pendingInline={comments.pendingInlineComment}
          locked={isPageLocked}
          onClose={comments.handleCloseComments}
          onClearPendingInline={comments.handleClearPendingInline}
          onSelectThread={comments.setActiveCommentId}
          onJumpToThread={comments.handleJumpToCommentThread}
          onCreateThread={comments.handleCreateCommentThread}
          onReply={comments.handleReplyComment}
          onEditMessage={comments.handleEditCommentMessage}
          onDeleteMessage={comments.handleDeleteCommentMessage}
          onToggleResolve={comments.handleToggleResolveComment}
          onDeleteThread={comments.handleDeleteCommentThread}
        />
      </div>

      <VaultMultiLinkDialog
        open={multiLinkOpen}
        onOpenChange={setMultiLinkOpen}
        files={allFiles}
        currentFilePath={file.path}
        alreadyLinkedPaths={outgoingLinks.map((f) => f.path)}
        actionLabel="Insert Links"
        onConfirmLinks={handleConfirmMultiLinks}
      />
    </div>
  );
}

/**
 * Keyed by `file.path` so switching Markdown notes creates a clean BlockNote document session
 * without manual state resets inside effects.
 */
export function BlockEditor(props: BlockEditorProps) {
  return <BlockEditorSession key={props.file.path} {...props} />;
}
