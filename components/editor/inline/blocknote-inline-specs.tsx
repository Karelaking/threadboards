"use client";

import * as React from "react";
import { createReactInlineContentSpec } from "@blocknote/react";

import { ModusInlineCitationView } from "@/components/blocks/modus-inline-citation";
import { InlineDbHostContext } from "@/components/editor/inline-db-host-context";
import { ModusPageLinkChip } from "@/components/editor/modus-page-link";
import { buildCitationHref, parseCitationHref } from "@/lib/modus-citation";
import { buildCommentHref, parseCommentHref } from "@/lib/modus-comments";

export const WIKI_LINK_INLINE_RE = /\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g;

function ModusCitationRenderer(props: {
  inlineContent: {
    props: { text: string; label: string; title: string; note: string; url: string };
  };
  updateInlineContent: (update: {
    type: "modusCitation";
    props: { text: string; label: string; title: string; note: string; url: string };
  }) => void;
  editor: {
    prosemirrorView?: {
      state: {
        tr: {
          replaceWith: (from: number, to: number, content: unknown) => unknown;
          delete: (from: number, to: number) => unknown;
        };
        schema: { text: (value: string) => unknown };
      };
      dispatch: (tr: unknown) => void;
    };
  };
  node: { nodeSize: number };
  getPos: () => number | undefined;
}) {
  const hostCtx = React.useContext(InlineDbHostContext);

  const handleUpdate = React.useCallback(
    (next: { text: string; label: string; title: string; note: string; url: string }) => {
      props.updateInlineContent({ type: "modusCitation", props: next });
    },
    [props],
  );

  const handleUnwrap = React.useCallback(() => {
    const view = props.editor.prosemirrorView;
    const pos = typeof props.getPos === "function" ? props.getPos() : undefined;
    if (!view || typeof pos !== "number") return;
    const plain = props.inlineContent.props.text;
    const tr = plain
      ? view.state.tr.replaceWith(pos, pos + props.node.nodeSize, view.state.schema.text(plain))
      : view.state.tr.delete(pos, pos + props.node.nodeSize);
    view.dispatch(tr);
  }, [props]);

  return (
    <ModusInlineCitationView
      value={props.inlineContent.props}
      editable={hostCtx.editable}
      onUpdate={handleUpdate}
      onUnwrap={handleUnwrap}
    />
  );
}

export const createModusCitationInlineContent = createReactInlineContentSpec(
  {
    type: "modusCitation" as const,
    propSchema: {
      text: { default: "" },
      label: { default: "" },
      title: { default: "" },
      note: { default: "" },
      url: { default: "" },
    },
    content: "none" as const,
  },
  {
    render: (props) => (
      <ModusCitationRenderer
        inlineContent={props.inlineContent}
        updateInlineContent={props.updateInlineContent}
        editor={props.editor as unknown as Parameters<typeof ModusCitationRenderer>[0]["editor"]}
        node={props.node}
        getPos={props.getPos}
      />
    ),
    parse: (element) => {
      if (element.tagName !== "A") return undefined;
      const data = parseCitationHref(element.getAttribute("href"));
      if (!data) return undefined;
      return {
        text: element.textContent ?? "",
        label: data.label,
        title: data.title,
        note: data.note,
        url: data.url,
      };
    },
    toExternalHTML: (props) => {
      const p = props.inlineContent.props;
      return (
        <a
          href={buildCitationHref({
            label: p.label,
            title: p.title,
            note: p.note,
            url: p.url,
          })}
        >
          {p.text || p.title || "citation"}
        </a>
      );
    },
  },
);

function ModusPageLinkRenderer({ target, label }: { target: string; label: string }) {
  const hostCtx = React.useContext(InlineDbHostContext);
  return (
    <ModusPageLinkChip
      target={target}
      label={label}
      vaultFiles={hostCtx.vaultFiles}
      onOpenWikiLink={hostCtx.onOpenWikiLink}
    />
  );
}

export const createModusPageLinkInlineContent = createReactInlineContentSpec(
  {
    type: "modusPageLink" as const,
    propSchema: {
      target: { default: "" },
      label: { default: "" },
    },
    content: "none" as const,
  },
  {
    render: (props) => (
      <ModusPageLinkRenderer
        target={props.inlineContent.props.target}
        label={props.inlineContent.props.label}
      />
    ),
    parse: (element) => {
      const target = element.getAttribute("data-modus-page-link");
      if (!target) return undefined;
      return {
        target,
        label: element.getAttribute("data-modus-page-label") ?? "",
      };
    },
    toExternalHTML: (props) => {
      const { target, label } = props.inlineContent.props;
      const raw = label ? `[[${target}|${label}]]` : `[[${target}]]`;
      return (
        <span data-modus-page-link={target} data-modus-page-label={label || undefined}>
          {raw}
        </span>
      );
    },
  },
);

function ModusCommentRenderer({
  inlineContent,
}: {
  inlineContent: { type: "modusComment"; props: { text: string; threadId: string } };
}) {
  const hostCtx = React.useContext(InlineDbHostContext);
  const threadId = inlineContent.props.threadId;
  const isActive = Boolean(threadId && hostCtx.activeCommentId === threadId);
  const isResolved = Boolean(threadId && hostCtx.resolvedCommentIds?.has(threadId));

  return (
    <button
      type="button"
      data-modus-comment-id={threadId}
      data-active={isActive ? "true" : undefined}
      data-resolved={isResolved ? "true" : undefined}
      title={isResolved ? "Resolved comment" : "View comment"}
      onClick={(e) => {
        e.stopPropagation();
        if (threadId) hostCtx.onSelectCommentThread?.(threadId);
      }}
      className="modus-comment-highlight"
    >
      {inlineContent.props.text || "comment"}
    </button>
  );
}

export const createModusCommentInlineContent = createReactInlineContentSpec(
  {
    type: "modusComment" as const,
    propSchema: {
      text: { default: "" },
      threadId: { default: "" },
    },
    content: "none" as const,
  },
  {
    render: (props) => <ModusCommentRenderer inlineContent={props.inlineContent} />,
    parse: (element) => {
      if (element.tagName !== "A") return undefined;
      const threadId = parseCommentHref(element.getAttribute("href"));
      if (!threadId) return undefined;
      return { text: element.textContent ?? "", threadId };
    },
    toExternalHTML: (props) => {
      const p = props.inlineContent.props;
      return <a href={buildCommentHref(p.threadId)}>{p.text || "comment"}</a>;
    },
  },
);
