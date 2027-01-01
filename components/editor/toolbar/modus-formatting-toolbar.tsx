"use client";

import * as React from "react";
import {
  FormattingToolbar,
  getFormattingToolbarItems,
  useBlockNoteEditor,
  useComponentsContext,
} from "@blocknote/react";

import type { modusBlockNoteSchema } from "@/components/editor/blocknote-schema";
import { InlineDbHostContext } from "@/components/editor/inline-db-host-context";
import { createCommentThreadId } from "@/lib/modus-comments";

function CiteToolbarButton() {
  const editor = useBlockNoteEditor<
    typeof modusBlockNoteSchema.blockSchema,
    typeof modusBlockNoteSchema.inlineContentSchema,
    typeof modusBlockNoteSchema.styleSchema
  >();
  const Components = useComponentsContext();
  if (!Components) return null;

  return (
    <Components.FormattingToolbar.Button
      mainTooltip="Add inline citation (extra info on hover)"
      onClick={() => {
        const selected = editor.getSelectedText().trim();
        if (!selected) return;
        editor.insertInlineContent([
          {
            type: "modusCitation",
            props: { text: selected, label: "", title: "", note: "", url: "" },
          },
        ]);
      }}
    >
      Cite
    </Components.FormattingToolbar.Button>
  );
}

function CommentToolbarButton() {
  const editor = useBlockNoteEditor<
    typeof modusBlockNoteSchema.blockSchema,
    typeof modusBlockNoteSchema.inlineContentSchema,
    typeof modusBlockNoteSchema.styleSchema
  >();
  const hostCtx = React.useContext(InlineDbHostContext);
  const Components = useComponentsContext();
  if (!Components || !hostCtx.onRequestAddComment || !hostCtx.editable) return null;

  return (
    <Components.FormattingToolbar.Button
      mainTooltip="Add comment on selection"
      onClick={() => {
        const selected = editor.getSelectedText().trim();
        if (!selected) return;
        const threadId = createCommentThreadId();
        editor.insertInlineContent([
          {
            type: "modusComment",
            props: { text: selected, threadId },
          },
        ]);
        hostCtx.onRequestAddComment?.({ threadId, quote: selected });
      }}
    >
      Comment
    </Components.FormattingToolbar.Button>
  );
}

export function ModusFormattingToolbar() {
  return (
    <FormattingToolbar>
      {getFormattingToolbarItems()}
      <CiteToolbarButton key="citeButton" />
      <CommentToolbarButton key="commentButton" />
    </FormattingToolbar>
  );
}
