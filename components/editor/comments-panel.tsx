"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { ChatIcon, MultipleCrossCancelIcon } from "@pikaicons/core-free";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  CommentComposer,
  type PendingInlineComment,
} from "@/components/editor/comments/comment-composer";
import { CommentThreadCard } from "@/components/editor/comments/comment-thread-card";
import type { ModusCommentThread } from "@/lib/modus-comments";

export type { PendingInlineComment };

export interface CommentsPanelProps {
  open: boolean;
  threads: ModusCommentThread[];
  activeThreadId: string | null;
  pendingInline: PendingInlineComment | null;
  locked: boolean;
  onClose: () => void;
  onClearPendingInline: () => void;
  onSelectThread: (threadId: string) => void;
  onJumpToThread: (threadId: string) => void;
  onCreateThread: (body: string, pending?: PendingInlineComment | null) => void;
  onReply: (threadId: string, body: string) => void;
  onEditMessage: (threadId: string, messageId: string, body: string) => void;
  onDeleteMessage: (threadId: string, messageId: string) => void;
  onToggleResolve: (threadId: string) => void;
  onDeleteThread: (threadId: string) => void;
}

function useIsDesktop(): boolean {
  return React.useSyncExternalStore(
    (onStoreChange) => {
      if (typeof window === "undefined") return () => {};
      const mq = window.matchMedia("(min-width: 64rem)");
      mq.addEventListener("change", onStoreChange);
      return () => mq.removeEventListener("change", onStoreChange);
    },
    () => (typeof window !== "undefined" ? window.matchMedia("(min-width: 64rem)").matches : true),
    () => true,
  );
}

/**
 * Refined Notion-style Comments sidebar built with project shadcn/ui primitives:
 * docked panel on desktop (`lg+`), accessible Sheet drawer on mobile/tablet.
 */
export function CommentsPanel({
  open,
  threads,
  activeThreadId,
  pendingInline,
  locked,
  onClose,
  onClearPendingInline,
  onSelectThread,
  onJumpToThread,
  onCreateThread,
  onReply,
  onEditMessage,
  onDeleteMessage,
  onToggleResolve,
  onDeleteThread,
}: CommentsPanelProps) {
  const isDesktop = useIsDesktop();
  const [filter, setFilter] = React.useState<"open" | "resolved">("open");
  const [newComment, setNewComment] = React.useState("");
  const [replyDrafts, setReplyDrafts] = React.useState<Record<string, string>>({});
  const [announcement, setAnnouncement] = React.useState("");
  const composerRef = React.useRef<HTMLTextAreaElement | null>(null);
  const threadRefs = React.useRef<Record<string, HTMLDivElement | null>>({});

  const openThreads = React.useMemo(() => threads.filter((t) => !t.resolved), [threads]);
  const resolvedThreads = React.useMemo(() => threads.filter((t) => t.resolved), [threads]);

  React.useEffect(() => {
    if (!open || !activeThreadId) return;
    const match = threads.find((t) => t.id === activeThreadId);
    if (!match) return;
    const nextFilter = match.resolved ? "resolved" : "open";
    const frame = requestAnimationFrame(() => {
      setFilter(nextFilter);
      threadRefs.current[activeThreadId]?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [activeThreadId, open, threads]);

  React.useEffect(() => {
    if (!open || !pendingInline) return;
    const frame = requestAnimationFrame(() => {
      setFilter("open");
      composerRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open, pendingInline]);

  React.useEffect(() => {
    if (!open || !isDesktop) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isDesktop, onClose, open]);

  const submitNewComment = () => {
    const trimmed = newComment.trim();
    if (!trimmed) return;
    onCreateThread(trimmed, pendingInline);
    setNewComment("");
    setFilter("open");
    setAnnouncement("Comment posted");
  };

  const submitReply = (threadId: string) => {
    const trimmed = (replyDrafts[threadId] ?? "").trim();
    if (!trimmed) return;
    onReply(threadId, trimmed);
    setReplyDrafts((prev) => ({ ...prev, [threadId]: "" }));
    setAnnouncement("Reply added");
  };

  const renderThreadList = (list: ModusCommentThread[], mode: "open" | "resolved") => {
    if (list.length === 0) {
      return (
        <Empty className="min-h-56 border border-dashed border-border/80 bg-muted/20 p-6">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <PikaIcon icon={ChatIcon} aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>{mode === "open" ? "No open comments" : "No resolved comments"}</EmptyTitle>
            <EmptyDescription>
              {mode === "open"
                ? "Select text in the note and click Comment, or add a page comment above."
                : "Resolved threads stay saved inside this note's Markdown frontmatter."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      );
    }

    return (
      <div className="flex flex-col gap-3">
        {list.map((thread) => (
          <CommentThreadCard
            key={thread.id}
            thread={thread}
            selected={thread.id === activeThreadId}
            locked={locked}
            replyValue={replyDrafts[thread.id] ?? ""}
            onReplyDraftChange={(val) => setReplyDrafts((prev) => ({ ...prev, [thread.id]: val }))}
            onSelect={() => onSelectThread(thread.id)}
            onJump={() => onJumpToThread(thread.id)}
            onSubmitReply={() => submitReply(thread.id)}
            onEditMessage={(msgId, body) => onEditMessage(thread.id, msgId, body)}
            onDeleteMessage={(msgId) => onDeleteMessage(thread.id, msgId)}
            onToggleResolve={() => {
              onToggleResolve(thread.id);
              setAnnouncement(thread.resolved ? "Thread reopened" : "Thread resolved");
            }}
            onDeleteThread={() => {
              onDeleteThread(thread.id);
              setAnnouncement("Thread deleted");
            }}
            cardRef={(node) => {
              threadRefs.current[thread.id] = node;
            }}
          />
        ))}
      </div>
    );
  };

  const panelBody = (
    <TooltipProvider delay={250}>
      <div className="flex min-h-0 flex-1 flex-col">
        <span role="status" aria-live="polite" className="sr-only">
          {announcement}
        </span>

        {!locked && (
          <>
            <CommentComposer
              value={newComment}
              pendingInline={pendingInline}
              composerRef={composerRef}
              onChange={setNewComment}
              onSubmit={submitNewComment}
              onClearPendingInline={onClearPendingInline}
            />
            <Separator />
          </>
        )}

        <Tabs
          value={filter}
          onValueChange={(val) => setFilter(val as "open" | "resolved")}
          className="flex min-h-0 flex-1 flex-col gap-0"
        >
          <div className="flex shrink-0 items-center px-3.5 pt-2.5 pb-2">
            <TabsList className="w-full">
              <TabsTrigger value="open" className="text-xs">
                <span>Open</span>
                {openThreads.length > 0 && (
                  <Badge
                    variant="secondary"
                    className="h-4.5 min-w-4.5 px-1.5 font-mono text-[11px]"
                  >
                    {openThreads.length}
                  </Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="resolved" className="text-xs">
                <span>Resolved</span>
                {resolvedThreads.length > 0 && (
                  <Badge
                    variant="secondary"
                    className="h-4.5 min-w-4.5 px-1.5 font-mono text-[11px]"
                  >
                    {resolvedThreads.length}
                  </Badge>
                )}
              </TabsTrigger>
            </TabsList>
          </div>

          <ScrollArea className="min-h-0 flex-1">
            <div className="px-3.5 pt-1 pb-4">
              <TabsContent value="open">{renderThreadList(openThreads, "open")}</TabsContent>
              <TabsContent value="resolved">
                {renderThreadList(resolvedThreads, "resolved")}
              </TabsContent>
            </div>
          </ScrollArea>
        </Tabs>
      </div>
    </TooltipProvider>
  );

  if (!isDesktop) {
    return (
      <Sheet
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) onClose();
        }}
      >
        <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-sm">
          <SheetHeader className="border-b px-4 py-3">
            <div className="flex items-center gap-2 pr-8">
              <PikaIcon
                icon={ChatIcon}
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <SheetTitle className="text-sm font-semibold">Comments</SheetTitle>
              {openThreads.length > 0 && (
                <Badge variant="secondary" className="font-mono text-[11px]">
                  {openThreads.length} open
                </Badge>
              )}
            </div>
            <SheetDescription className="sr-only">
              View, add, reply to, and resolve comments saved inside this note.
            </SheetDescription>
          </SheetHeader>
          {panelBody}
        </SheetContent>
      </Sheet>
    );
  }

  if (!open) return null;

  return (
    <aside
      aria-label="Page comments"
      className="flex w-84 shrink-0 flex-col border-l border-border bg-background"
    >
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <PikaIcon icon={ChatIcon} className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2 className="truncate text-[13px] font-semibold text-foreground">Comments</h2>
          {openThreads.length > 0 && (
            <Badge variant="secondary" className="font-mono text-[11px]">
              {openThreads.length}
            </Badge>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Close comments"
          onClick={onClose}
        >
          <PikaIcon icon={MultipleCrossCancelIcon} aria-hidden="true" />
        </Button>
      </div>
      <Separator />
      {panelBody}
    </aside>
  );
}
