"use client";

import { BlockNoteSchema, defaultBlockSpecs, defaultInlineContentSpecs } from "@blocknote/core";

import {
  createModusBookmarkBlock,
  createModusCodeBlock,
  createModusExcalidrawBlock,
} from "@/components/editor/blocks/blocknote-content-blocks";
import {
  createModusCalendarBlock,
  createModusChartBlock,
  createModusDatabaseBlock,
} from "@/components/editor/blocks/blocknote-data-blocks";
import {
  createModusCitationInlineContent,
  createModusCommentInlineContent,
  createModusPageLinkInlineContent,
} from "@/components/editor/inline/blocknote-inline-specs";

export const modusBlockNoteSchema = BlockNoteSchema.create({
  blockSpecs: {
    ...defaultBlockSpecs,
    modusDatabase: createModusDatabaseBlock(),
    modusChart: createModusChartBlock(),
    modusCalendar: createModusCalendarBlock(),
    modusCodeBlock: createModusCodeBlock(),
    modusBookmark: createModusBookmarkBlock(),
    modusExcalidraw: createModusExcalidrawBlock(),
  },
  inlineContentSpecs: {
    ...defaultInlineContentSpecs,
    modusCitation: createModusCitationInlineContent,
    modusComment: createModusCommentInlineContent,
    modusPageLink: createModusPageLinkInlineContent,
  },
});
