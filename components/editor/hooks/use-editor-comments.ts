"use client";

import * as React from "react";

import type { PendingInlineComment } from "@/components/editor/comments-panel";
import {
  addCommentReply,
  addCommentThread,
  deleteCommentMessage,
  deleteCommentThread,
  parseComments,
  saveComments,
  toggleResolveThread,
  updateCommentMessage,
  type ModusCommentThread,
} from "@/lib/modus-comments";

export interface UseEditorCommentsOptions {
  frontmatter: string;
  viewMode: "blocks" | "split" | "source";
  setViewMode: React.Dispatch<React.SetStateAction<"blocks" | "split" | "source">>;
  rawSourceRef: React.RefObject<string>;
  editorColumnRef: React.RefObject<HTMLDivElement | null>;
  applyFrontmatterOnly: (nextRaw: string) => void;
}

export function useEditorComments({
  frontmatter,
  viewMode,
  setViewMode,
  rawSourceRef,
  editorColumnRef,
  applyFrontmatterOnly,
}: UseEditorCommentsOptions) {
  const [commentsOpen, setCommentsOpen] = React.useState(false);
  const [activeCommentId, setActiveCommentId] = React.useState<string | null>(null);
  const [pendingInlineComment, setPendingInlineComment] =
    React.useState<PendingInlineComment | null>(null);
  const unwrapCommentAnchorRef = React.useRef<((threadId: string) => void) | null>(null);
  const commentPulseTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (commentPulseTimerRef.current !== null) {
        window.clearTimeout(commentPulseTimerRef.current);
      }
    };
  }, []);

  const commentThreads = React.useMemo(() => parseComments(frontmatter), [frontmatter]);
  const openCommentCount = React.useMemo(
    () => commentThreads.filter((t) => !t.resolved).length,
    [commentThreads],
  );
  const resolvedCommentIds = React.useMemo(() => {
    const ids = new Set<string>();
    for (const thread of commentThreads) {
      if (thread.resolved) ids.add(thread.id);
    }
    return ids;
  }, [commentThreads]);

  const applyCommentThreads = React.useCallback(
    (nextThreads: ModusCommentThread[]) => {
      applyFrontmatterOnly(saveComments(rawSourceRef.current, nextThreads));
    },
    [applyFrontmatterOnly, rawSourceRef],
  );

  const handleRequestAddComment = React.useCallback((input: PendingInlineComment) => {
    setPendingInlineComment(input);
    setActiveCommentId(null);
    setCommentsOpen(true);
  }, []);

  const handleSelectCommentThread = React.useCallback((threadId: string) => {
    setActiveCommentId(threadId);
    setCommentsOpen(true);
  }, []);

  const handleJumpToCommentThread = React.useCallback(
    (threadId: string) => {
      setActiveCommentId(threadId);
      if (viewMode === "source") setViewMode("blocks");
      const target = editorColumnRef.current?.querySelector(
        `[data-modus-comment-id="${threadId}"]`,
      );
      if (target instanceof HTMLElement) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        target.dataset.pulse = "true";
        if (commentPulseTimerRef.current !== null) {
          window.clearTimeout(commentPulseTimerRef.current);
        }
        commentPulseTimerRef.current = window.setTimeout(() => {
          delete target.dataset.pulse;
        }, 950);
      }
    },
    [editorColumnRef, setViewMode, viewMode],
  );

  const handleCreateCommentThread = React.useCallback(
    (body: string, pending?: PendingInlineComment | null) => {
      const result = addCommentThread(commentThreads, {
        id: pending?.threadId,
        quote: pending?.quote,
        body,
      });
      if (!result) return;
      applyCommentThreads(result.threads);
      setActiveCommentId(result.created.id);
      setPendingInlineComment(null);
    },
    [applyCommentThreads, commentThreads],
  );

  const handleClearPendingInline = React.useCallback(() => {
    if (pendingInlineComment) {
      unwrapCommentAnchorRef.current?.(pendingInlineComment.threadId);
    }
    setPendingInlineComment(null);
  }, [pendingInlineComment]);

  const handleReplyComment = React.useCallback(
    (threadId: string, body: string) => {
      applyCommentThreads(addCommentReply(commentThreads, threadId, body));
    },
    [applyCommentThreads, commentThreads],
  );

  const handleEditCommentMessage = React.useCallback(
    (threadId: string, messageId: string, body: string) => {
      applyCommentThreads(updateCommentMessage(commentThreads, threadId, messageId, body));
    },
    [applyCommentThreads, commentThreads],
  );

  const handleDeleteCommentMessage = React.useCallback(
    (threadId: string, messageId: string) => {
      const result = deleteCommentMessage(commentThreads, threadId, messageId);
      applyCommentThreads(result.threads);
      if (result.removedThread) {
        unwrapCommentAnchorRef.current?.(threadId);
        if (activeCommentId === threadId) setActiveCommentId(null);
      }
    },
    [activeCommentId, applyCommentThreads, commentThreads],
  );

  const handleToggleResolveComment = React.useCallback(
    (threadId: string) => {
      applyCommentThreads(toggleResolveThread(commentThreads, threadId));
    },
    [applyCommentThreads, commentThreads],
  );

  const handleDeleteCommentThread = React.useCallback(
    (threadId: string) => {
      applyCommentThreads(deleteCommentThread(commentThreads, threadId));
      unwrapCommentAnchorRef.current?.(threadId);
      if (activeCommentId === threadId) setActiveCommentId(null);
    },
    [activeCommentId, applyCommentThreads, commentThreads],
  );

  const handleCloseComments = React.useCallback(() => {
    if (pendingInlineComment) {
      unwrapCommentAnchorRef.current?.(pendingInlineComment.threadId);
      setPendingInlineComment(null);
    }
    setCommentsOpen(false);
  }, [pendingInlineComment]);

  return {
    commentsOpen,
    setCommentsOpen,
    activeCommentId,
    setActiveCommentId,
    pendingInlineComment,
    unwrapCommentAnchorRef,
    commentThreads,
    openCommentCount,
    resolvedCommentIds,
    handleRequestAddComment,
    handleSelectCommentThread,
    handleJumpToCommentThread,
    handleCreateCommentThread,
    handleClearPendingInline,
    handleReplyComment,
    handleEditCommentMessage,
    handleDeleteCommentMessage,
    handleToggleResolveComment,
    handleDeleteCommentThread,
    handleCloseComments,
  };
}
