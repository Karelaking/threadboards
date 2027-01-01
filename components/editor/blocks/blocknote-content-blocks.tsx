"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { createReactBlockSpec } from "@blocknote/react";

import { InlineDbHostContext } from "@/components/editor/inline-db-host-context";
import { createDefaultBookmarkDoc, serializeBookmarkJson } from "@/lib/modus-bookmark";

const ModusCodeBlockView = dynamic(
  () => import("@/components/blocks/modus-code-block").then((mod) => mod.ModusCodeBlockView),
  {
    ssr: false,
    loading: () => (
      <div className="h-24 w-full animate-pulse rounded-xl border border-border bg-surface" />
    ),
  },
);

const ModusBookmarkBlockView = dynamic(
  () =>
    import("@/components/blocks/modus-bookmark-block").then((mod) => mod.ModusBookmarkBlockView),
  {
    ssr: false,
    loading: () => (
      <div className="h-24 w-full animate-pulse rounded-xl border border-border bg-surface" />
    ),
  },
);

const ModusExcalidrawBlockView = dynamic(
  () =>
    import("@/components/blocks/modus-excalidraw-block").then(
      (mod) => mod.ModusExcalidrawBlockView,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-44 w-full animate-pulse rounded-xl border border-border bg-surface" />
    ),
  },
);

const ShadcnCodeBlockRenderer = React.memo(function ShadcnCodeBlockRenderer({
  block,
  editor,
}: {
  block: { id: string; props: { language: string; code: string } };
  editor: {
    updateBlock: (
      target: { id: string },
      update: { type: "modusCodeBlock"; props: { language: string; code: string } },
    ) => void;
  };
}) {
  const hostCtx = React.useContext(InlineDbHostContext);
  const blockId = block.id;
  const handleChange = React.useCallback(
    (next: { language: string; code: string }) => {
      editor.updateBlock({ id: blockId }, { type: "modusCodeBlock", props: next });
    },
    [blockId, editor],
  );
  return (
    <ModusCodeBlockView
      code={block.props.code}
      language={block.props.language}
      editable={hostCtx.editable}
      onChange={handleChange}
    />
  );
});

export const createModusCodeBlock = createReactBlockSpec(
  {
    type: "modusCodeBlock" as const,
    propSchema: { language: { default: "text" }, code: { default: "" } },
    content: "none" as const,
  },
  {
    render: (props) => (
      <ShadcnCodeBlockRenderer
        block={props.block}
        editor={
          props.editor as unknown as {
            updateBlock: (
              target: { id: string },
              update: { type: "modusCodeBlock"; props: { language: string; code: string } },
            ) => void;
          }
        }
      />
    ),
    parse: (element) => {
      if (element.tagName !== "PRE") return undefined;
      const codeEl = element.querySelector("code");
      if (!codeEl) return undefined;
      if (
        codeEl.classList.contains("language-modus-db") ||
        codeEl.classList.contains("language-modus-chart") ||
        codeEl.classList.contains("language-modus-calendar") ||
        codeEl.classList.contains("language-modus-bookmark")
      ) {
        return undefined;
      }
      const langClass = Array.from(codeEl.classList).find((cls) => cls.startsWith("language-"));
      return {
        language: langClass ? langClass.slice("language-".length) : "text",
        code: codeEl.textContent ?? "",
      };
    },
    toExternalHTML: (props) => {
      const lang = (props.block.props.language || "text").trim().toLowerCase();
      const className =
        lang && lang !== "text" && lang !== "plaintext" ? `language-${lang}` : undefined;
      return (
        <pre>
          <code className={className}>{props.block.props.code}</code>
        </pre>
      );
    },
  },
);

const ShadcnBookmarkBlockRenderer = React.memo(function ShadcnBookmarkBlockRenderer({
  block,
  editor,
}: {
  block: { id: string; props: { bookmarkJson: string } };
  editor: {
    updateBlock: (
      target: { id: string },
      update: { type: "modusBookmark"; props: { bookmarkJson: string } },
    ) => void;
    removeBlocks: (targets: Array<{ id: string }>) => void;
  };
}) {
  const hostCtx = React.useContext(InlineDbHostContext);
  const blockId = block.id;
  const handleChange = React.useCallback(
    (nextBookmarkJson: string) => {
      editor.updateBlock(
        { id: blockId },
        { type: "modusBookmark", props: { bookmarkJson: nextBookmarkJson } },
      );
    },
    [blockId, editor],
  );
  const handleRemove = React.useCallback(() => {
    editor.removeBlocks([{ id: blockId }]);
  }, [blockId, editor]);
  return (
    <ModusBookmarkBlockView
      bookmarkJson={block.props.bookmarkJson}
      editable={hostCtx.editable}
      onChange={handleChange}
      onRemove={handleRemove}
    />
  );
});

export const createModusBookmarkBlock = createReactBlockSpec(
  {
    type: "modusBookmark" as const,
    propSchema: { bookmarkJson: { default: "" } },
    content: "none" as const,
  },
  {
    render: (props) => (
      <ShadcnBookmarkBlockRenderer
        block={props.block}
        editor={
          props.editor as unknown as {
            updateBlock: (
              target: { id: string },
              update: { type: "modusBookmark"; props: { bookmarkJson: string } },
            ) => void;
            removeBlocks: (targets: Array<{ id: string }>) => void;
          }
        }
      />
    ),
    parse: (element) => {
      if (element.tagName === "PRE") {
        const code = element.querySelector("code.language-modus-bookmark");
        if (code?.textContent) return { bookmarkJson: code.textContent.trim() };
      }
      if (element.hasAttribute("data-modus-bookmark")) {
        return { bookmarkJson: element.getAttribute("data-modus-bookmark") ?? "" };
      }
      return undefined;
    },
    toExternalHTML: (props) => {
      const json =
        props.block.props.bookmarkJson || serializeBookmarkJson(createDefaultBookmarkDoc(""));
      return (
        <pre>
          <code className="language-modus-bookmark">{json}</code>
        </pre>
      );
    },
  },
);

const ShadcnExcalidrawBlockRenderer = React.memo(function ShadcnExcalidrawBlockRenderer({
  block,
  editor,
}: {
  block: { id: string; props: { sceneJson: string } };
  editor: {
    updateBlock: (
      target: { id: string },
      update: { type: "modusExcalidraw"; props: { sceneJson: string } },
    ) => void;
    removeBlocks: (targets: Array<{ id: string }>) => void;
  };
}) {
  const hostCtx = React.useContext(InlineDbHostContext);
  const blockId = block.id;
  const handleChange = React.useCallback(
    (nextSceneJson: string) => {
      editor.updateBlock(
        { id: blockId },
        { type: "modusExcalidraw", props: { sceneJson: nextSceneJson } },
      );
    },
    [blockId, editor],
  );
  const handleRemove = React.useCallback(() => {
    editor.removeBlocks([{ id: blockId }]);
  }, [blockId, editor]);
  return (
    <ModusExcalidrawBlockView
      sceneJson={block.props.sceneJson}
      editable={hostCtx.editable}
      onChange={handleChange}
      onOpenLinkedTarget={hostCtx.onOpenWikiLink}
      onOpenFullCanvas={hostCtx.onOpenOrCreateCanvas}
      onRemove={handleRemove}
    />
  );
});

export const createModusExcalidrawBlock = createReactBlockSpec(
  {
    type: "modusExcalidraw" as const,
    propSchema: { sceneJson: { default: "" } },
    content: "none" as const,
  },
  {
    render: (props) => (
      <ShadcnExcalidrawBlockRenderer
        block={props.block}
        editor={
          props.editor as unknown as {
            updateBlock: (
              target: { id: string },
              update: { type: "modusExcalidraw"; props: { sceneJson: string } },
            ) => void;
            removeBlocks: (targets: Array<{ id: string }>) => void;
          }
        }
      />
    ),
    parse: (element) => {
      if (element.tagName === "PRE") {
        const code = element.querySelector("code.language-modus-excalidraw");
        if (code?.textContent) return { sceneJson: code.textContent.trim() };
      }
      return undefined;
    },
    toExternalHTML: (props) => (
      <pre>
        <code className="language-modus-excalidraw">{props.block.props.sceneJson.trim()}</code>
      </pre>
    ),
  },
);
