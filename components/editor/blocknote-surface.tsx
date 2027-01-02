"use client";

import * as React from "react";
import { useTheme } from "next-themes";
import { filterSuggestionItems } from "@blocknote/core";
import { SuggestionMenu } from "@blocknote/core/extensions";
import {
  type DefaultReactSuggestionItem,
  FormattingToolbarController,
  getDefaultReactSlashMenuItems,
  SuggestionMenuController,
  useCreateBlockNote,
} from "@blocknote/react";
import { BlockNoteView } from "@blocknote/shadcn";

import "@blocknote/shadcn/style.css";

import { modusBlockNoteSchema } from "@/components/editor/blocknote-schema";
import {
  buildUpgradedCodeBlock,
  collectRawCodeBlockIds,
  extractPlainBlockText,
  upgradeModusDbCodeBlocks,
} from "@/components/editor/blocknote-upgrades.utils";
import {
  DEFAULT_INLINE_SETTINGS,
  InlineDbHostContext,
  type InlineDbHostContextValue,
} from "@/components/editor/inline-db-host-context";
import { ObsidianDatePickerDialog } from "@/components/editor/obsidian-date-picker-dialog";
import { ModusSlashMenu } from "@/components/editor/slash-menu/modus-slash-menu";
import {
  BASIC_SHORTCUT_BY_TITLE,
  SLASH_COLOR_NAMES,
} from "@/components/editor/slash-menu/slash-menu.constants";
import { ModusFormattingToolbar } from "@/components/editor/toolbar/modus-formatting-toolbar";
import { computeAutoPairAction } from "@/lib/auto-pair";
import {
  createDefaultBookmarkDoc,
  sanitizeHttpUrl,
  serializeBookmarkJson,
} from "@/lib/modus-bookmark";
import {
  createDefaultCalendarDoc,
  type ModusCalendarView,
  serializeCalendarJson,
} from "@/lib/modus-calendar";
import { isCanvasFilePath, serializeInlineExcalidrawJson } from "@/lib/modus-canvas";
import { createDefaultChartDoc, type ModusChartType, serializeChartJson } from "@/lib/modus-chart";
import { formatObsidianDate } from "@/lib/modus-date-formats";
import { createBlankDatabaseDoc, type DbViewType, serializeDatabaseJson } from "@/lib/modus-db";
import type {
  VaultEditorSettings,
  VaultFileRecord,
  VaultFontSize,
  VaultFontStyle,
} from "@/lib/modus-vault";
import { resolveVaultAssetUrl, saveVaultAsset } from "@/lib/modus-vault";

export interface BlockNoteSurfaceProps {
  /** Markdown body (without YAML frontmatter) to load into BlockNote */
  markdownBody: string;
  /** Monotonic revision key bumped when external raw `.md` edits occur in Split mode */
  externalRevision: number;
  fontStyle: VaultFontStyle;
  fontSize: VaultFontSize;
  /** Live vault files for reactive `[[` link autocomplete without manual re-indexing */
  vaultFiles: VaultFileRecord[];
  currentFilePath: string;
  /** Optional editor settings forwarded to inline databases */
  settings?: VaultEditorSettings;
  /** Optional callback for navigating `[[WikiLinks]]` from inline database blocks */
  onOpenWikiLink?: (target: string) => void;
  /** Optional callback to promote inline database rows into standalone `.md` notes */
  onCreateStandaloneNote?: (title: string, body: string, folder: string) => Promise<string | null>;
  /** Optional callback to persist updates to external `.db.md` files (two-way relations / linked DBs) */
  onUpdateExternalFile?: (relPath: string, nextMarkdown: string) => Promise<void> | void;
  /** Optional callback to open or create a linked Excalidraw canvas */
  onOpenOrCreateCanvas?: () => void;
  /** Optional callback to open the Markdown/CSV vault import picker */
  onImportMarkdown?: () => void;
  /** Triggered on user edits inside BlockNote, returning serialized Markdown */
  onChangeBody: (nextMarkdownBody: string) => void;
  /** Whether the editor accepts user edits (false when page is locked) */
  editable?: boolean;
  /** Callback ref allowing the parent Document Outline sidebar to jump to a heading */
  scrollHandlerRef?: React.MutableRefObject<((headingIndex: number, text: string) => void) | null>;
  /** Callback ref allowing toolbar Insert button to open the `/` command palette */
  openSlashMenuRef?: React.MutableRefObject<(() => void) | null>;
  /** Callback ref allowing parent toolbar to insert linked `[[File]]` lines into BlockNote */
  insertLinksTextRef?: React.MutableRefObject<((targets: VaultFileRecord[]) => void) | null>;
  /** Callback ref allowing parent toolbar to insert an inline database into normal `.md` files */
  insertInlineDbRef?: React.MutableRefObject<((initialView?: DbViewType) => void) | null>;
  /** Currently highlighted comment thread ID in the side panel */
  activeCommentId?: string | null;
  /** Set of resolved comment thread IDs (softens their inline highlight) */
  resolvedCommentIds?: Set<string>;
  /** Called when the user selects text and clicks Comment in the formatting toolbar */
  onRequestAddComment?: (input: { threadId: string; quote: string }) => void;
  /** Called when the user clicks an inline comment highlight inside the note */
  onSelectCommentThread?: (threadId: string) => void;
  /** Callback ref allowing parent to unwrap an inline comment highlight back to plain text */
  unwrapCommentAnchorRef?: React.MutableRefObject<((threadId: string) => void) | null>;
}

/**
 * Client-only BlockNote editor surface styled with Threadboard monochrome & brand-purple tokens.
 * Supports inline Notion-style databases directly inside normal `.md` files via `/database`.
 * Loaded dynamically via `next/dynamic(..., { ssr: false })` inside `BlockEditor`.
 */
export const BlockNoteSurface = React.memo(function BlockNoteSurface({
  markdownBody,
  externalRevision,
  fontStyle,
  fontSize,
  vaultFiles,
  currentFilePath,
  settings,
  onOpenWikiLink,
  onCreateStandaloneNote,
  onUpdateExternalFile,
  onOpenOrCreateCanvas,
  onImportMarkdown,
  onChangeBody,
  editable = true,
  scrollHandlerRef,
  openSlashMenuRef,
  insertLinksTextRef,
  insertInlineDbRef,
  activeCommentId,
  resolvedCommentIds,
  onRequestAddComment,
  onSelectCommentThread,
  unwrapCommentAnchorRef,
}: BlockNoteSurfaceProps) {
  const { resolvedTheme } = useTheme();
  const editor = useCreateBlockNote({
    schema: modusBlockNoteSchema,
    domAttributes: {
      editor: {
        "aria-label": "Page content editor",
        spellcheck: "true",
        autocorrect: "on",
        autocapitalize: "sentences",
      },
    },
    placeholders: {
      default: "Press / to insert blocks",
      heading: "Heading",
    },
    uploadFile: async (file) => saveVaultAsset(file),
    resolveFileUrl: async (url) => resolveVaultAssetUrl(url),
  });
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const suppressNextChangeRef = React.useRef(false);
  const hasHydratedRef = React.useRef(false);
  const loadFailedRef = React.useRef(false);
  const userInteractedRef = React.useRef(false);
  const hydrationTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const upgradeRafRef = React.useRef<number | null>(null);
  const a11yRafRef = React.useRef<number | null>(null);
  const upgradingCodeRef = React.useRef(false);
  const lastLoadedRevisionRef = React.useRef<number>(-1);
  const lastBodyRef = React.useRef<string>(markdownBody);
  const [parseWarning, setParseWarning] = React.useState(false);
  const [datePickerNowMs, setDatePickerNowMs] = React.useState<number | null>(null);

  const markUserInteracted = React.useCallback(() => {
    userInteractedRef.current = true;
  }, []);

  const scheduleA11ySync = React.useCallback(() => {
    if (a11yRafRef.current !== null) return;
    a11yRafRef.current = requestAnimationFrame(() => {
      a11yRafRef.current = null;
      const root = containerRef.current;
      if (!root) return;

      const tiptapEl = root.querySelector<HTMLElement>(".tiptap");
      if (
        tiptapEl &&
        !tiptapEl.getAttribute("aria-label") &&
        !tiptapEl.getAttribute("aria-labelledby")
      ) {
        tiptapEl.setAttribute("aria-label", "Page content editor");
      }

      for (const checkbox of root.querySelectorAll<HTMLInputElement>(
        '.bn-block-content[data-content-type="checkListItem"] input[type="checkbox"]',
      )) {
        const blockContent = checkbox.closest(".bn-block-content");
        const rawText =
          blockContent
            ?.querySelector(".bn-inline-content")
            ?.textContent?.replace(/\s+/g, " ")
            .trim() ?? "";
        const nextLabel = rawText
          ? `Toggle to-do: ${rawText.length > 80 ? `${rawText.slice(0, 79)}…` : rawText}`
          : "Toggle to-do item";
        if (checkbox.getAttribute("aria-label") !== nextLabel) {
          checkbox.setAttribute("aria-label", nextLabel);
        }
      }

      for (const img of root.querySelectorAll("img")) {
        if (!img.hasAttribute("loading")) img.setAttribute("loading", "lazy");
        if (!img.hasAttribute("decoding")) img.setAttribute("decoding", "async");
      }
      for (const codeEl of root.querySelectorAll(".tiptap code, .tiptap pre")) {
        if (codeEl.getAttribute("spellcheck") !== "false") {
          codeEl.setAttribute("spellcheck", "false");
        }
      }
    });
  }, []);

  React.useEffect(() => {
    return () => {
      if (upgradeRafRef.current !== null) {
        cancelAnimationFrame(upgradeRafRef.current);
        upgradeRafRef.current = null;
      }
      if (a11yRafRef.current !== null) {
        cancelAnimationFrame(a11yRafRef.current);
        a11yRafRef.current = null;
      }
    };
  }, []);

  const hostCtxValue = React.useMemo<InlineDbHostContextValue>(
    () => ({
      vaultFiles,
      currentFilePath,
      settings: settings ?? DEFAULT_INLINE_SETTINGS,
      editable,
      activeCommentId,
      resolvedCommentIds,
      onOpenWikiLink,
      onCreateStandaloneNote,
      onUpdateExternalFile,
      onOpenOrCreateCanvas,
      onRequestAddComment,
      onSelectCommentThread,
    }),
    [
      activeCommentId,
      currentFilePath,
      editable,
      onCreateStandaloneNote,
      onOpenOrCreateCanvas,
      onOpenWikiLink,
      onRequestAddComment,
      onSelectCommentThread,
      onUpdateExternalFile,
      resolvedCommentIds,
      settings,
      vaultFiles,
    ],
  );

  // ProseMirror cancels `mousedown` on editor DOM to manage text selection. That also
  // suppresses native checkbox activation (no `click`/`change` event), so to-do check
  // buttons never toggle on a real pointer click. Stop the event in the capture phase
  // before it reaches ProseMirror's bubble listener, while keeping default browser
  // checkbox behavior and BlockNote's own `change` handler intact.
  // Media attributes are synced once on mount (never via a MutationObserver),
  // since writing attributes into ProseMirror's DOM can trigger continuous redraws.
  React.useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const onChecklistMouseDownCapture = (event: MouseEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLInputElement &&
        target.type === "checkbox" &&
        target.closest('[data-content-type="checkListItem"]')
      ) {
        event.stopPropagation();
      }
    };

    root.addEventListener("mousedown", onChecklistMouseDownCapture, true);
    scheduleA11ySync();

    return () => {
      root.removeEventListener("mousedown", onChecklistMouseDownCapture, true);
    };
  }, [editor, scheduleA11ySync]);

  // Sync Markdown into BlockNote cleanly on mount or external Raw `.md` updates without firing onChange.
  // Strict Mode runs effect -> cleanup -> effect, so hydration unlocking must always reschedule if not yet unlocked.
  React.useEffect(() => {
    const needsLoad = lastLoadedRevisionRef.current !== externalRevision;

    if (needsLoad) {
      lastLoadedRevisionRef.current = externalRevision;
      lastBodyRef.current = markdownBody;
      hasHydratedRef.current = false;
      loadFailedRef.current = false;
      userInteractedRef.current = false;
      queueMicrotask(() => setParseWarning(false));

      const hasSourceContent = markdownBody.trim().length > 0;
      let parsed: ReturnType<typeof upgradeModusDbCodeBlocks>;
      try {
        parsed = upgradeModusDbCodeBlocks(editor.tryParseMarkdownToBlocks(markdownBody));
      } catch (err) {
        console.error(
          "[BlockNoteSurface] Failed to parse Markdown; refusing to overwrite note.",
          err,
        );
        loadFailedRef.current = true;
        queueMicrotask(() => setParseWarning(true));
        return;
      }

      if (hasSourceContent && parsed.length === 0) {
        console.error("[BlockNoteSurface] Parser returned empty blocks for non-empty note.");
        loadFailedRef.current = true;
        queueMicrotask(() => setParseWarning(true));
        return;
      }

      const targetBlocks =
        parsed.length > 0 ? parsed : [{ type: "paragraph" as const, content: "" }];

      suppressNextChangeRef.current = true;
      try {
        editor.replaceBlocks(
          editor.document,
          targetBlocks as unknown as Parameters<typeof editor.replaceBlocks>[1],
        );
      } catch (err) {
        console.error("[BlockNoteSurface] Failed to load blocks into editor.", err);
        loadFailedRef.current = true;
        queueMicrotask(() => setParseWarning(true));
        suppressNextChangeRef.current = false;
        return;
      }
    }

    if (loadFailedRef.current || hasHydratedRef.current) return;

    if (hydrationTimerRef.current !== null) {
      clearTimeout(hydrationTimerRef.current);
    }
    hydrationTimerRef.current = setTimeout(() => {
      suppressNextChangeRef.current = false;
      hasHydratedRef.current = true;
      hydrationTimerRef.current = null;
      scheduleA11ySync();
    }, 0);

    return () => {
      if (hydrationTimerRef.current !== null) {
        clearTimeout(hydrationTimerRef.current);
        hydrationTimerRef.current = null;
      }
    };
  }, [editor, externalRevision, markdownBody, scheduleA11ySync]);

  // Register heading scroll handler for the sticky right Document Outline sidebar
  React.useEffect(() => {
    if (!scrollHandlerRef) return;
    scrollHandlerRef.current = (headingIndex: number, text: string) => {
      const root = containerRef.current;
      if (!root) return;
      const headings = Array.from(root.querySelectorAll('[data-content-type="heading"]'));
      const target =
        headings[headingIndex] ??
        headings.find((el) => el.textContent?.trim() === text.trim()) ??
        null;
      if (target instanceof HTMLElement) {
        const prefersReducedMotion =
          typeof window !== "undefined" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target.scrollIntoView({
          behavior: prefersReducedMotion ? "auto" : "smooth",
          block: "center",
        });
      }
    };
    return () => {
      scrollHandlerRef.current = null;
    };
  }, [scrollHandlerRef]);

  // Expose toolbar command trigger to open BlockNote's `/` palette from anywhere
  React.useEffect(() => {
    if (!openSlashMenuRef) return;
    openSlashMenuRef.current = () => {
      editor.focus();
      editor.getExtension(SuggestionMenu)?.openSuggestionMenu("/", {
        deleteTriggerCharacter: false,
        ignoreQueryLength: true,
      });
    };
    return () => {
      openSlashMenuRef.current = null;
    };
  }, [editor, openSlashMenuRef]);

  const insertInlineDatabaseBlock = React.useCallback(
    (
      initialView: DbViewType = "table",
      replaceCurrentEmpty = false,
      options?: { chartKind?: "bar" | "hbar" | "line" | "donut" },
    ) => {
      const doc = createBlankDatabaseDoc("Database", initialView);
      if (initialView === "chart" && options?.chartKind) {
        const chartView = doc.views.find((v) => v.type === "chart");
        if (chartView) {
          chartView.chart = {
            ...(chartView.chart ?? { xProp: "title", agg: "count" }),
            kind: options.chartKind,
          };
        }
      }
      const dbJson = serializeDatabaseJson(doc);
      const newBlock = {
        type: "modusDatabase" as const,
        props: { dbJson },
      };

      const cursorBlock = editor.getTextCursorPosition().block;
      if (
        replaceCurrentEmpty &&
        cursorBlock &&
        extractPlainBlockText(cursorBlock.content).trim() === ""
      ) {
        editor.replaceBlocks([cursorBlock], [newBlock]);
        return;
      }

      const anchor = cursorBlock ?? editor.document[editor.document.length - 1];
      if (anchor) {
        editor.insertBlocks([newBlock], anchor, "after");
      } else {
        editor.replaceBlocks(editor.document, [newBlock]);
      }
    },
    [editor],
  );

  React.useEffect(() => {
    if (!insertInlineDbRef) return;
    insertInlineDbRef.current = (initialView?: DbViewType) => {
      editor.focus();
      insertInlineDatabaseBlock(initialView ?? "table", false);
    };
    return () => {
      insertInlineDbRef.current = null;
    };
  }, [editor, insertInlineDatabaseBlock, insertInlineDbRef]);

  React.useEffect(() => {
    if (!unwrapCommentAnchorRef) return;
    unwrapCommentAnchorRef.current = (threadId: string) => {
      const view = editor.prosemirrorView;
      if (!view) return;
      const targets: Array<{ from: number; to: number; text: string }> = [];
      view.state.doc.descendants((node, pos) => {
        if (node.type.name === "modusComment" && node.attrs?.threadId === threadId) {
          targets.push({
            from: pos,
            to: pos + node.nodeSize,
            text: typeof node.attrs?.text === "string" ? node.attrs.text : "",
          });
        }
      });
      if (targets.length === 0) return;
      let tr = view.state.tr;
      for (let i = targets.length - 1; i >= 0; i--) {
        const target = targets[i];
        tr = target.text
          ? tr.replaceWith(target.from, target.to, view.state.schema.text(target.text))
          : tr.delete(target.from, target.to);
      }
      view.dispatch(tr);
    };
    return () => {
      unwrapCommentAnchorRef.current = null;
    };
  }, [editor, unwrapCommentAnchorRef]);

  // Expose multi-file link insertion helper from toolbar Link Files dialog
  React.useEffect(() => {
    if (!insertLinksTextRef) return;
    insertLinksTextRef.current = (targets: VaultFileRecord[]) => {
      if (targets.length === 0) return;
      editor.focus();
      const inlineLinks = targets.flatMap((file, index) => [
        ...(index > 0 ? [{ type: "text" as const, text: " ", styles: {} }] : []),
        {
          type: "modusPageLink" as const,
          props: { target: file.title, label: "" },
        },
      ]);
      const lastBlock = editor.document[editor.document.length - 1];
      if (lastBlock) {
        editor.insertBlocks([{ type: "paragraph", content: inlineLinks }], lastBlock, "after");
      } else {
        editor.insertInlineContent(inlineLinks);
      }
    };
    return () => {
      insertLinksTextRef.current = null;
    };
  }, [editor, insertLinksTextRef]);

  const insertMarkdownSnippet = React.useCallback(
    (snippet: string) => {
      const parsed = upgradeModusDbCodeBlocks(editor.tryParseMarkdownToBlocks(snippet));
      const blocks =
        parsed.length > 0 ? parsed : [{ type: "paragraph" as const, content: snippet }];
      const cursorBlock = editor.getTextCursorPosition().block;
      const anchor = cursorBlock ?? editor.document[editor.document.length - 1];
      if (cursorBlock && extractPlainBlockText(cursorBlock.content).trim() === "") {
        editor.replaceBlocks(
          [cursorBlock],
          blocks as unknown as Parameters<typeof editor.replaceBlocks>[1],
        );
      } else if (anchor) {
        editor.insertBlocks(
          blocks as unknown as Parameters<typeof editor.insertBlocks>[0],
          anchor,
          "after",
        );
      }
    },
    [editor],
  );

  const insertChartBlock = React.useCallback(
    (chartType: ModusChartType = "bar", replaceCurrentEmpty = false) => {
      const chartJson = serializeChartJson(createDefaultChartDoc(chartType));
      const newBlock = {
        type: "modusChart" as const,
        props: { chartJson },
      };

      const cursorBlock = editor.getTextCursorPosition().block;
      if (
        replaceCurrentEmpty &&
        cursorBlock &&
        extractPlainBlockText(cursorBlock.content).trim() === ""
      ) {
        editor.replaceBlocks([cursorBlock], [newBlock]);
        return;
      }

      const anchor = cursorBlock ?? editor.document[editor.document.length - 1];
      if (anchor) {
        editor.insertBlocks([newBlock], anchor, "after");
      } else {
        editor.replaceBlocks(editor.document, [newBlock]);
      }
    },
    [editor],
  );

  const insertCalendarBlock = React.useCallback(
    (defaultView: ModusCalendarView = "dayGridMonth", replaceCurrentEmpty = false) => {
      const calendarJson = serializeCalendarJson(createDefaultCalendarDoc(defaultView));
      const newBlock = {
        type: "modusCalendar" as const,
        props: { calendarJson },
      };

      const cursorBlock = editor.getTextCursorPosition().block;
      if (
        replaceCurrentEmpty &&
        cursorBlock &&
        extractPlainBlockText(cursorBlock.content).trim() === ""
      ) {
        editor.replaceBlocks([cursorBlock], [newBlock]);
        return;
      }

      const anchor = cursorBlock ?? editor.document[editor.document.length - 1];
      if (anchor) {
        editor.insertBlocks([newBlock], anchor, "after");
      } else {
        editor.replaceBlocks(editor.document, [newBlock]);
      }
    },
    [editor],
  );

  const insertCodeBlock = React.useCallback(
    (language: string, body = "") => {
      const cursorBlock = editor.getTextCursorPosition().block;
      const codeBlock = {
        type: "modusCodeBlock" as const,
        props: { language: language || "text", code: body },
      };
      if (cursorBlock && extractPlainBlockText(cursorBlock.content).trim() === "") {
        editor.replaceBlocks([cursorBlock], [codeBlock] as unknown as Parameters<
          typeof editor.replaceBlocks
        >[1]);
      } else if (cursorBlock) {
        editor.insertBlocks(
          [codeBlock] as unknown as Parameters<typeof editor.insertBlocks>[0],
          cursorBlock,
          "after",
        );
      }
    },
    [editor],
  );

  const insertExcalidrawBlock = React.useCallback(() => {
    const sceneJson = serializeInlineExcalidrawJson({
      elements: [],
      appState: { viewBackgroundColor: "#ffffff" },
      files: {},
    });
    const cursorBlock = editor.getTextCursorPosition().block;
    const drawBlock = {
      type: "modusExcalidraw" as const,
      props: { sceneJson },
    };
    if (cursorBlock && extractPlainBlockText(cursorBlock.content).trim() === "") {
      editor.replaceBlocks([cursorBlock], [drawBlock] as unknown as Parameters<
        typeof editor.replaceBlocks
      >[1]);
    } else if (cursorBlock) {
      editor.insertBlocks(
        [drawBlock] as unknown as Parameters<typeof editor.insertBlocks>[0],
        cursorBlock,
        "after",
      );
    }
  }, [editor]);

  const insertLinkCardBlock = React.useCallback(
    (label: string, urlPlaceholder = "https://") => {
      const rawUrl =
        typeof window !== "undefined" ? window.prompt(`Paste ${label} URL`, urlPlaceholder) : null;
      const safeUrl = sanitizeHttpUrl(rawUrl);
      if (!safeUrl) return;
      const bookmarkJson = serializeBookmarkJson(createDefaultBookmarkDoc(safeUrl, label));
      const cursorBlock = editor.getTextCursorPosition().block;
      const bookmarkBlock = {
        type: "modusBookmark" as const,
        props: { bookmarkJson },
      };
      if (cursorBlock && extractPlainBlockText(cursorBlock.content).trim() === "") {
        editor.replaceBlocks([cursorBlock], [bookmarkBlock] as unknown as Parameters<
          typeof editor.replaceBlocks
        >[1]);
      } else if (cursorBlock) {
        editor.insertBlocks(
          [bookmarkBlock] as unknown as Parameters<typeof editor.insertBlocks>[0],
          cursorBlock,
          "after",
        );
      }
    },
    [editor],
  );

  const insertTableOfContents = React.useCallback(() => {
    const headings = editor.document
      .filter((b) => b.type === "heading")
      .map((b) => ({
        level: Number((b.props as { level?: number } | undefined)?.level ?? 1),
        text: extractPlainBlockText(b.content).trim(),
      }))
      .filter((h) => h.text.length > 0);
    if (headings.length === 0) {
      insertMarkdownSnippet("**Table of contents**\n\n- Add headings to populate this outline.\n");
      return;
    }
    const md = [
      "**Table of contents**",
      "",
      ...headings.map((h) => `${"  ".repeat(Math.max(0, h.level - 1))}- ${h.text}`),
    ].join("\n");
    insertMarkdownSnippet(md);
  }, [editor, insertMarkdownSnippet]);

  const insertColumnsScaffold = React.useCallback(
    (count: number) => {
      const headers = Array.from({ length: count }, (_, i) => `Column ${i + 1}`).join(" | ");
      const sep = Array.from({ length: count }, () => "---").join(" | ");
      const row = Array.from({ length: count }, () => " ").join(" | ");
      insertMarkdownSnippet(`| ${headers} |\n| ${sep} |\n| ${row} |\n`);
    },
    [insertMarkdownSnippet],
  );

  const getAllSlashItems = React.useCallback(
    async (query: string): Promise<DefaultReactSuggestionItem[]> => {
      const defaults = getDefaultReactSlashMenuItems(editor);
      const basicShortcutByTitle = BASIC_SHORTCUT_BY_TITLE;

      const normalizedDefaults = defaults.map((item) => {
        if (item.title === "Paragraph") {
          return { ...item, title: "Text", group: "Basic blocks", badge: undefined };
        }
        if (item.title === "Bullet List") {
          return { ...item, title: "Bulleted list", group: "Basic blocks", badge: "-" };
        }
        if (item.title === "Numbered List") {
          return { ...item, title: "Numbered list", group: "Basic blocks", badge: "1." };
        }
        if (item.title === "Check List") {
          return { ...item, title: "To-do list", group: "Basic blocks", badge: "[]" };
        }
        if (item.title === "Toggle List") {
          return { ...item, title: "Toggle list", group: "Basic blocks", badge: ">" };
        }
        if (item.title === "Code Block") {
          return {
            ...item,
            title: "Code",
            group: "Media",
            badge: undefined,
            onItemClick: () => insertCodeBlock("typescript", ""),
          };
        }
        if (item.title.startsWith("Toggle Heading")) {
          return {
            ...item,
            group: "Advanced blocks",
            badge: basicShortcutByTitle[item.title] ?? item.badge,
          };
        }
        if (
          [
            "Heading 1",
            "Heading 2",
            "Heading 3",
            "Heading 4",
            "Quote",
            "Table",
            "Divider",
          ].includes(item.title)
        ) {
          return {
            ...item,
            group: "Basic blocks",
            badge: basicShortcutByTitle[item.title] || undefined,
          };
        }
        if (["Image", "Video", "Audio", "File"].includes(item.title)) {
          return { ...item, group: "Media", badge: undefined };
        }
        if (item.title === "Emoji") {
          return { ...item, group: "Inline", badge: undefined };
        }
        return { ...item, badge: undefined };
      });

      const extraBasicItems: DefaultReactSuggestionItem[] = [
        ...(onCreateStandaloneNote
          ? [
              {
                title: "Page",
                subtext: "Create a linked sub-page inside this vault",
                aliases: ["page", "subpage", "new page", "note"],
                group: "Basic blocks",
                onItemClick: () => {
                  const rawTitle =
                    typeof window !== "undefined" ? window.prompt("New page title", "") : "";
                  if (rawTitle === null) return;
                  const cleanTitle = rawTitle.trim();
                  const folder = currentFilePath.includes("/")
                    ? currentFilePath.slice(0, currentFilePath.lastIndexOf("/"))
                    : "";
                  void onCreateStandaloneNote(cleanTitle, "", folder).then((createdPath) => {
                    if (!createdPath) return;
                    const label = cleanTitle || "New page";
                    editor.insertInlineContent([
                      { type: "text", text: `[[${label}]] `, styles: {} },
                    ]);
                  });
                },
              } satisfies DefaultReactSuggestionItem,
            ]
          : []),
        {
          title: "Callout",
          subtext: "Highlight an important note or tip",
          aliases: ["callout", "note", "info", "tip", "alert", "banner"],
          group: "Basic blocks",
          onItemClick: () => insertMarkdownSnippet("> [!NOTE] Write your callout here\n"),
        },
        {
          title: "Link to page",
          subtext: "Link to another note or canvas via [[WikiLinks]]",
          aliases: ["link", "wikilink", "note", "backlink", "page", "[["],
          group: "Basic blocks",
          onItemClick: () => {
            editor.getExtension(SuggestionMenu)?.openSuggestionMenu("[", {
              deleteTriggerCharacter: false,
              ignoreQueryLength: true,
            });
          },
        },
      ];

      const extraMediaItems: DefaultReactSuggestionItem[] = [
        {
          title: "Web bookmark",
          subtext: "Save a clean link card in Markdown",
          aliases: ["bookmark", "web", "url", "link card"],
          group: "Media",
          onItemClick: () => insertLinkCardBlock("Bookmark"),
        },
      ];

      const calendarItems: DefaultReactSuggestionItem[] = [
        {
          title: "Calendar",
          subtext: "Standalone month calendar with events — no database needed",
          aliases: ["calendar", "schedule", "events", "planner", "month", "agenda", "dates"],
          group: "Calendar",
          onItemClick: () => insertCalendarBlock("dayGridMonth", true),
        },
        {
          title: "Week calendar",
          subtext: "Standalone week time-grid planner inside this note",
          aliases: ["week", "weekly", "calendar", "schedule", "planner", "time"],
          group: "Calendar",
          onItemClick: () => insertCalendarBlock("timeGridWeek", true),
        },
      ];

      const chartItems: DefaultReactSuggestionItem[] = [
        {
          title: "Bar chart",
          aliases: ["chart", "bar", "column", "graph", "shadcn", "analytics"],
          group: "Charts",
          onItemClick: () => insertChartBlock("bar", true),
        },
        {
          title: "Horizontal bar",
          aliases: ["chart", "horizontal", "hbar", "bar", "graph", "shadcn"],
          group: "Charts",
          onItemClick: () => insertChartBlock("horizontalBar", true),
        },
        {
          title: "Line chart",
          aliases: ["chart", "line", "trend", "graph", "shadcn"],
          group: "Charts",
          onItemClick: () => insertChartBlock("line", true),
        },
        {
          title: "Area chart",
          aliases: ["chart", "area", "trend", "graph", "shadcn"],
          group: "Charts",
          onItemClick: () => insertChartBlock("area", true),
        },
        {
          title: "Pie chart",
          aliases: ["chart", "pie", "slice", "distribution", "shadcn"],
          group: "Charts",
          onItemClick: () => insertChartBlock("pie", true),
        },
        {
          title: "Donut chart",
          aliases: ["chart", "donut", "ring", "pie", "shadcn"],
          group: "Charts",
          onItemClick: () => insertChartBlock("donut", true),
        },
        {
          title: "Radar chart",
          aliases: ["chart", "radar", "spider", "web", "shadcn"],
          group: "Charts",
          onItemClick: () => insertChartBlock("radar", true),
        },
      ];

      const databaseItems: DefaultReactSuggestionItem[] = [
        {
          title: "Table view",
          aliases: ["table", "database", "db", "grid", "spreadsheet"],
          group: "Database",
          onItemClick: () => insertInlineDatabaseBlock("table", true),
        },
        {
          title: "Board view",
          aliases: ["board", "kanban", "status", "db"],
          group: "Database",
          onItemClick: () => insertInlineDatabaseBlock("board", true),
        },
        {
          title: "Gallery view",
          aliases: ["gallery", "cards", "grid", "db"],
          group: "Database",
          onItemClick: () => insertInlineDatabaseBlock("gallery", true),
        },
        {
          title: "List view",
          aliases: ["list", "database", "db"],
          group: "Database",
          onItemClick: () => insertInlineDatabaseBlock("list", true),
        },
        {
          title: "Feed view",
          aliases: ["feed", "updates", "stream", "db"],
          group: "Database",
          onItemClick: () => insertInlineDatabaseBlock("feed", true),
        },
        {
          title: "Calendar view",
          aliases: ["calendar", "schedule", "events", "db"],
          group: "Database",
          onItemClick: () => insertInlineDatabaseBlock("calendar", true),
        },
        {
          title: "Timeline view",
          aliases: ["timeline", "gantt", "roadmap", "db"],
          group: "Database",
          onItemClick: () => insertInlineDatabaseBlock("timeline", true),
        },
        {
          title: "DB vertical bar chart",
          aliases: ["db bar chart", "database chart", "vertical", "graph", "analytics"],
          group: "Database",
          onItemClick: () => insertInlineDatabaseBlock("chart", true, { chartKind: "bar" }),
        },
        {
          title: "DB horizontal bar chart",
          aliases: ["db horizontal bar", "database chart", "graph"],
          group: "Database",
          onItemClick: () => insertInlineDatabaseBlock("chart", true, { chartKind: "hbar" }),
        },
        {
          title: "DB line chart",
          aliases: ["db line chart", "database chart", "trend", "graph"],
          group: "Database",
          onItemClick: () => insertInlineDatabaseBlock("chart", true, { chartKind: "line" }),
        },
        {
          title: "DB donut chart",
          aliases: ["db donut", "database chart", "pie", "ring"],
          group: "Database",
          onItemClick: () => insertInlineDatabaseBlock("chart", true, { chartKind: "donut" }),
        },
        {
          title: "Form",
          subtext: "Create an editable form inside this note and publish a Tally share link",
          aliases: ["form", "survey", "input", "db", "tally", "shareable form"],
          group: "Database",
          onItemClick: () => insertInlineDatabaseBlock("form", true),
        },
        {
          title: "Database - Inline",
          aliases: ["database", "inline database", "db", "collection"],
          group: "Database",
          onItemClick: () => insertInlineDatabaseBlock("table", true),
        },
        ...(onCreateStandaloneNote
          ? [
              {
                title: "Database - Full page",
                aliases: ["full page database", "db page", "new database"],
                group: "Database",
                onItemClick: () => {
                  const rawTitle =
                    typeof window !== "undefined" ? window.prompt("Database name", "Database") : "";
                  const cleanTitle = (rawTitle ?? "").trim();
                  if (!cleanTitle) return;
                  const folder = currentFilePath.includes("/")
                    ? currentFilePath.slice(0, currentFilePath.lastIndexOf("/"))
                    : "";
                  const dbBody = `# ${cleanTitle}\n\n\`\`\`modus-db\n${serializeDatabaseJson(createBlankDatabaseDoc(cleanTitle, "table"))}\n\`\`\`\n`;
                  void onCreateStandaloneNote(cleanTitle, dbBody, folder).then((createdPath) => {
                    if (!createdPath) return;
                    editor.insertInlineContent([
                      { type: "text", text: `[[${cleanTitle}]] `, styles: {} },
                    ]);
                  });
                },
              } satisfies DefaultReactSuggestionItem,
            ]
          : []),
      ];

      const advancedItems: DefaultReactSuggestionItem[] = [
        {
          title: "Table of contents",
          aliases: ["toc", "table of contents", "outline", "headings"],
          group: "Advanced blocks",
          onItemClick: insertTableOfContents,
        },
        {
          title: "Block equation",
          aliases: ["equation", "math", "latex", "katex", "$$"],
          group: "Advanced blocks",
          onItemClick: () => insertCodeBlock("latex", "$$\nE = mc^2\n$$"),
        },
        {
          title: "2 columns",
          aliases: ["2 columns", "columns", "two columns", "layout"],
          group: "Advanced blocks",
          onItemClick: () => insertColumnsScaffold(2),
        },
        {
          title: "3 columns",
          aliases: ["3 columns", "columns", "three columns", "layout"],
          group: "Advanced blocks",
          onItemClick: () => insertColumnsScaffold(3),
        },
        {
          title: "4 columns",
          aliases: ["4 columns", "columns", "four columns", "layout"],
          group: "Advanced blocks",
          onItemClick: () => insertColumnsScaffold(4),
        },
        {
          title: "5 columns",
          aliases: ["5 columns", "columns", "five columns", "layout"],
          group: "Advanced blocks",
          onItemClick: () => insertColumnsScaffold(5),
        },
        {
          title: "Code - Mermaid",
          aliases: ["mermaid", "diagram", "flowchart", "sequence"],
          group: "Advanced blocks",
          onItemClick: () =>
            insertCodeBlock("mermaid", "flowchart LR\n  A[Idea] --> B[Draft] --> C[Ship]"),
        },
        {
          title: "Code - HTML",
          aliases: ["html", "embed", "markup"],
          group: "Advanced blocks",
          onItemClick: () => insertCodeBlock("html", "<div>\n  \n</div>"),
        },
      ];

      const inlineItems: DefaultReactSuggestionItem[] = [
        {
          title: "Mention a page",
          aliases: ["mention", "page", "link", "@", "[["],
          group: "Inline",
          onItemClick: () => {
            editor.getExtension(SuggestionMenu)?.openSuggestionMenu("[", {
              deleteTriggerCharacter: false,
              ignoreQueryLength: true,
            });
          },
        },
        {
          title: "Date or reminder",
          aliases: [
            "date",
            "date format",
            "reminder",
            "time",
            "obsidian",
            "tomorrow",
            "natural date",
          ],
          group: "Inline",
          onItemClick: () => setDatePickerNowMs(Date.now()),
        },
        {
          title: "Today (daily note)",
          aliases: ["today", "daily note", "iso date"],
          group: "Inline",
          onItemClick: () => {
            editor.insertInlineContent([
              {
                type: "text",
                text: `${formatObsidianDate(new Date(), "YYYY-MM-DD")} `,
                styles: {},
              },
            ]);
          },
        },
        {
          title: "Now (date & time)",
          aliases: ["now", "datetime", "timestamp"],
          group: "Inline",
          onItemClick: () => {
            editor.insertInlineContent([
              {
                type: "text",
                text: `${formatObsidianDate(new Date(), "YYYY-MM-DD HH:mm")} `,
                styles: {},
              },
            ]);
          },
        },
        {
          title: "Reminder line (@date)",
          aliases: ["reminder line", "alert", "at"],
          group: "Inline",
          onItemClick: () => {
            const now = new Date();
            editor.insertInlineContent([
              {
                type: "text",
                text: `@${formatObsidianDate(now, "YYYY-MM-DD")} 18:00 `,
                styles: {},
              },
            ]);
          },
        },
        {
          title: "Due date (Tasks)",
          aliases: ["due", "deadline", "tasks", "todo"],
          group: "Inline",
          onItemClick: () => {
            editor.insertInlineContent([
              {
                type: "text",
                text: `📅 ${formatObsidianDate(new Date(), "YYYY-MM-DD")}`,
                styles: {},
              },
            ]);
          },
        },
        {
          title: "Inline equation",
          aliases: ["inline equation", "math", "formula", "latex", "$"],
          group: "Inline",
          onItemClick: () => {
            editor.insertInlineContent([{ type: "text", text: "$x + y$ ", styles: {} }]);
          },
        },
        {
          title: "Inline citation",
          aliases: [
            "citation",
            "cite",
            "reference",
            "footnote",
            "tooltip",
            "info",
            "note",
            "source",
          ],
          group: "Inline",
          onItemClick: () => {
            editor.insertInlineContent([
              {
                type: "modusCitation",
                props: {
                  text: "term",
                  label: "",
                  title: "",
                  note: "",
                  url: "",
                },
              },
              { type: "text", text: " ", styles: {} },
            ]);
          },
        },
      ];

      const embedServices: Array<{ title: string; placeholder: string; aliases: string[] }> = [
        { title: "Embed", placeholder: "https://", aliases: ["embed", "iframe", "url"] },
        { title: "PDF", placeholder: "https://example.com/document.pdf", aliases: ["pdf", "doc"] },
        {
          title: "GitHub Gist",
          placeholder: "https://gist.github.com/",
          aliases: ["github", "gist"],
        },
        { title: "Tweet", placeholder: "https://x.com/", aliases: ["tweet", "twitter", "x"] },
        {
          title: "Google Maps",
          placeholder: "https://maps.google.com/",
          aliases: ["maps", "location"],
        },
        {
          title: "Figma",
          placeholder: "https://www.figma.com/file/",
          aliases: ["figma", "design"],
        },
        { title: "CodePen", placeholder: "https://codepen.io/", aliases: ["codepen", "pen"] },
        { title: "Loom", placeholder: "https://www.loom.com/share/", aliases: ["loom", "video"] },
        {
          title: "YouTube",
          placeholder: "https://www.youtube.com/watch?v=",
          aliases: ["youtube", "video"],
        },
        { title: "Replit", placeholder: "https://replit.com/", aliases: ["replit", "code"] },
        {
          title: "Miro",
          placeholder: "https://miro.com/app/board/",
          aliases: ["miro", "whiteboard"],
        },
        { title: "Linear", placeholder: "https://linear.app/", aliases: ["linear", "issue"] },
      ];

      const embedItems: DefaultReactSuggestionItem[] = [
        {
          title: "Excalidraw block",
          subtext: "Add an inbuilt Excalidraw drawing block in this note",
          aliases: ["excalidraw", "draw", "sketch", "canvas", "whiteboard", "inbuilt", "block"],
          group: "Embeds",
          onItemClick: () => insertExcalidrawBlock(),
        },
        {
          title: "Excalidraw link",
          subtext: "Embed an external Excalidraw link card",
          aliases: ["excalidraw", "excalidraw link", "external", "url", "whiteboard"],
          group: "Embeds",
          onItemClick: () => insertLinkCardBlock("Excalidraw", "https://excalidraw.com/"),
        },
        ...embedServices.map((svc) => ({
          title: svc.title,
          aliases: svc.aliases,
          group: "Embeds",
          onItemClick: () => insertLinkCardBlock(svc.title, svc.placeholder),
        })),
      ];

      const importItems: DefaultReactSuggestionItem[] = [
        ...(onImportMarkdown
          ? [
              {
                title: "Text and Markdown",
                aliases: ["import", "markdown", "md", "text"],
                group: "Import",
                onItemClick: () => onImportMarkdown(),
              } satisfies DefaultReactSuggestionItem,
            ]
          : []),
        {
          title: "CSV",
          aliases: ["csv", "spreadsheet", "table", "import"],
          group: "Import",
          onItemClick: () => insertInlineDatabaseBlock("table", true),
        },
      ];

      const textColorItems: DefaultReactSuggestionItem[] = SLASH_COLOR_NAMES.map((c) => ({
        title: `${c.label} text`,
        aliases: [c.label.toLowerCase(), `${c.label.toLowerCase()} text`, "color", "text color"],
        group: "Text color",
        onItemClick: () => {
          editor.focus();
          editor.toggleStyles({ textColor: c.key });
        },
      }));

      const bgColorItems: DefaultReactSuggestionItem[] = SLASH_COLOR_NAMES.map((c) => ({
        title: `${c.label} background`,
        aliases: [c.label.toLowerCase(), `${c.label.toLowerCase()} background`, "bg", "highlight"],
        group: "Background color",
        onItemClick: () => {
          editor.focus();
          editor.toggleStyles({ backgroundColor: c.key });
        },
      }));

      const ordered = [
        ...normalizedDefaults.filter((i) => i.group === "Basic blocks"),
        ...extraBasicItems,
        ...normalizedDefaults.filter((i) => i.group === "Media"),
        ...extraMediaItems,
        ...calendarItems,
        ...chartItems,
        ...databaseItems,
        ...normalizedDefaults.filter((i) => i.group === "Advanced blocks"),
        ...advancedItems,
        ...inlineItems,
        ...normalizedDefaults.filter((i) => i.group === "Inline"),
        ...embedItems,
        ...importItems,
        ...textColorItems,
        ...bgColorItems,
      ];

      return filterSuggestionItems(ordered, query);
    },
    [
      currentFilePath,
      editor,
      insertCalendarBlock,
      insertChartBlock,
      insertCodeBlock,
      insertColumnsScaffold,
      insertExcalidrawBlock,
      insertInlineDatabaseBlock,
      insertLinkCardBlock,
      insertMarkdownSnippet,
      insertTableOfContents,
      onCreateStandaloneNote,
      onImportMarkdown,
      onOpenOrCreateCanvas,
    ],
  );

  // Reactive autocomplete for `[` or `[[` powered automatically by `vaultFiles`
  const getWikiLinkItems = React.useCallback(
    async (query: string): Promise<DefaultReactSuggestionItem[]> => {
      const clean = query.replace(/^\[+/, "").trim().toLowerCase();
      return vaultFiles
        .filter((file) => file.path !== currentFilePath)
        .filter((file) => {
          if (!clean) return true;
          return (
            file.title.toLowerCase().includes(clean) ||
            file.path.toLowerCase().includes(clean) ||
            file.folder.toLowerCase().includes(clean)
          );
        })
        .slice(0, 24)
        .map((file) => {
          const isCanvas = isCanvasFilePath(file.path);
          return {
            title: file.title,
            subtext: `${isCanvas ? "Canvas" : "Page"} · ${file.folder || "Vault root"}`,
            badge: isCanvas ? "CANVAS" : "PAGE",
            group: isCanvas ? "Canvases" : "Pages",
            onItemClick: () => {
              editor.insertInlineContent([
                {
                  type: "modusPageLink",
                  props: { target: file.title, label: "" },
                },
                { type: "text", text: " ", styles: {} },
              ]);
            },
          };
        });
    },
    [editor, vaultFiles, currentFilePath],
  );

  const handleEditorChange = React.useCallback(
    (bnEditor: typeof editor) => {
      if (suppressNextChangeRef.current || !hasHydratedRef.current || loadFailedRef.current) {
        return;
      }
      // Defer upgrading pasted/typed native codeBlock nodes outside ProseMirror's dispatch phase
      if (!upgradingCodeRef.current) {
        const rawIds = collectRawCodeBlockIds(bnEditor.document as unknown[]);
        if (rawIds && rawIds.length > 0) {
          upgradingCodeRef.current = true;
          upgradeRafRef.current = requestAnimationFrame(() => {
            upgradeRafRef.current = null;
            try {
              for (const id of rawIds) {
                const live = bnEditor.getBlock(id) as
                  | {
                      id: string;
                      type?: string;
                      props?: Record<string, unknown>;
                      content?: unknown;
                    }
                  | undefined;
                if (!live || live.type !== "codeBlock") continue;
                const language =
                  typeof live.props?.language === "string" ? live.props.language : "text";
                const raw = extractPlainBlockText(live.content);
                bnEditor.replaceBlocks([{ id: live.id }], [
                  buildUpgradedCodeBlock(language, raw),
                ] as unknown as Parameters<typeof bnEditor.replaceBlocks>[1]);
              }
            } catch (err) {
              console.error("[BlockNoteSurface] Deferred codeBlock upgrade failed.", err);
            } finally {
              upgradingCodeRef.current = false;
            }
          });
        }
      }
      let nextMarkdown: string;
      try {
        nextMarkdown = bnEditor.blocksToMarkdownLossy(bnEditor.document);
      } catch (err) {
        console.error("[BlockNoteSurface] Failed to serialize blocks to Markdown.", err);
        return;
      }
      if (
        !userInteractedRef.current &&
        lastBodyRef.current.trim().length > 0 &&
        nextMarkdown.trim().length === 0
      ) {
        return;
      }
      if (nextMarkdown === lastBodyRef.current) return;
      lastBodyRef.current = nextMarkdown;
      scheduleA11ySync();
      onChangeBody(nextMarkdown);
    },
    [onChangeBody, scheduleA11ySync],
  );

  const fontClass =
    fontStyle === "mono" ? "font-mono" : fontStyle === "serif" ? "font-serif" : "font-sans";
  const sizeClass =
    fontSize === "sm" ? "modus-bn-sm" : fontSize === "lg" ? "modus-bn-lg" : "modus-bn-md";
  const lineNumbersClass = settings?.showLineNumbers ? "modus-show-line-numbers" : "";

  const handleAutoPairKeyDown = React.useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      markUserInteracted();
      if (!editable || parseWarning || !(settings?.autoPairBrackets ?? true)) return;
      // Ignore keys inside embedded inputs/textareas (tables, bookmarks, dialogs, etc.).
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable === false)
      ) {
        return;
      }
      // Keep the `[[` suggestion menu working seamlessly when open.
      if (
        e.key === "[" &&
        containerRef.current?.closest("body")?.querySelector(".bn-suggestion-menu")
      ) {
        return;
      }
      const pmView = (
        editor as unknown as {
          prosemirrorView?: {
            state: {
              doc: {
                textBetween: (from: number, to: number, leaf?: string) => string;
                content: { size: number };
              };
              selection: {
                from: number;
                to: number;
                empty: boolean;
                constructor: { create: (doc: unknown, from: number, to?: number) => unknown };
              };
              tr: {
                insertText: (text: string, from: number, to: number) => unknown;
                delete: (from: number, to: number) => unknown;
                setSelection: (sel: unknown) => unknown;
                doc: unknown;
              };
            };
            dispatch: (tr: unknown) => void;
          };
        }
      ).prosemirrorView;
      if (!pmView) return;

      const { state } = pmView;
      const { from, to } = state.selection;
      const maxSize = state.doc.content.size;
      const safeText = (a: number, b: number, leaf = "") => {
        if (a < 0 || b > maxSize || a >= b) return "";
        try {
          return state.doc.textBetween(a, b, leaf);
        } catch {
          return "";
        }
      };
      const prevChar = safeText(from - 1, from);
      const prevPrevChar = safeText(from - 2, from - 1);
      const nextChar = safeText(to, to + 1);
      const selectedText = from < to ? safeText(from, to, "\n") : "";

      const action = computeAutoPairAction({
        key: e.key,
        prevChar,
        prevPrevChar,
        nextChar,
        selectedText,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        isComposing: e.nativeEvent.isComposing,
      });
      if (!action) return;

      e.preventDefault();
      e.stopPropagation();

      if (action.kind === "skip") {
        const tr = state.tr;
        tr.setSelection(state.selection.constructor.create(state.doc, from + 1, from + 1));
        pmView.dispatch(tr);
        return;
      }

      if (action.kind === "delete-pair") {
        const tr = state.tr;
        tr.delete(from - 1, from + 1);
        pmView.dispatch(tr);
        return;
      }

      if (action.kind === "insert-pair") {
        const tr = state.tr;
        tr.insertText(action.text, from, to);
        const pos = from + action.cursorOffset;
        tr.setSelection(state.selection.constructor.create(tr.doc, pos, pos));
        pmView.dispatch(tr);
        return;
      }

      if (action.kind === "wrap") {
        const tr = state.tr;
        tr.insertText(action.text, from, to);
        tr.setSelection(
          state.selection.constructor.create(
            tr.doc,
            from + action.selectStartOffset,
            from + action.selectEndOffset,
          ),
        );
        pmView.dispatch(tr);
      }
    },
    [editable, editor, markUserInteracted, parseWarning, settings?.autoPairBrackets],
  );

  return (
    <InlineDbHostContext.Provider value={hostCtxValue}>
      <div
        ref={containerRef}
        onKeyDownCapture={handleAutoPairKeyDown}
        onPasteCapture={markUserInteracted}
        onInputCapture={markUserInteracted}
        onDropCapture={markUserInteracted}
        onPointerDownCapture={markUserInteracted}
        className={`modus-blocknote ${fontClass} ${sizeClass} ${lineNumbersClass} min-h-104 w-full`}
      >
        {parseWarning && (
          <div
            role="alert"
            className="mx-3 mb-3 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-foreground sm:mx-4"
          >
            Could not safely render this note in block view. Your original Markdown has been kept
            intact — switch to Split or Raw Markdown mode to view or edit it.
          </div>
        )}
        <BlockNoteView
          editor={editor}
          editable={editable && !parseWarning}
          slashMenu={false}
          formattingToolbar={false}
          theme={resolvedTheme === "dark" ? "dark" : "light"}
          onChange={handleEditorChange}
        >
          <FormattingToolbarController formattingToolbar={ModusFormattingToolbar} />
          <SuggestionMenuController
            triggerCharacter="/"
            getItems={getAllSlashItems}
            suggestionMenuComponent={ModusSlashMenu}
          />
          <SuggestionMenuController
            triggerCharacter="["
            getItems={getWikiLinkItems}
            suggestionMenuComponent={ModusSlashMenu}
          />
        </BlockNoteView>
        <ObsidianDatePickerDialog
          open={datePickerNowMs !== null}
          nowMs={datePickerNowMs ?? 0}
          onOpenChange={(next) => setDatePickerNowMs(next ? Date.now() : null)}
          onInsert={(text) => {
            editor.focus();
            editor.insertInlineContent([{ type: "text", text, styles: {} }]);
          }}
        />
      </div>
    </InlineDbHostContext.Provider>
  );
});
