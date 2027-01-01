"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { MultipleCrossCancelIcon, SendPlaneHorizontalIcon } from "@pikaicons/core-free";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";

export interface PendingInlineComment {
  threadId: string;
  quote: string;
}

export interface CommentComposerProps {
  value: string;
  pendingInline: PendingInlineComment | null;
  composerRef: React.RefObject<HTMLTextAreaElement | null>;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onClearPendingInline: () => void;
}

export function CommentComposer({
  value,
  pendingInline,
  composerRef,
  onChange,
  onSubmit,
  onClearPendingInline,
}: CommentComposerProps) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      className="flex shrink-0 flex-col gap-2.5 bg-muted/25 p-3.5"
    >
      {pendingInline && (
        <div className="flex items-start justify-between gap-2 rounded-md border-l-2 border-amber-500/80 bg-accent/60 px-2.5 py-1.5 text-xs text-foreground/85">
          <span className="line-clamp-2 italic">&ldquo;{pendingInline.quote}&rdquo;</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Cancel inline quote"
            onClick={onClearPendingInline}
            className="shrink-0"
          >
            <PikaIcon icon={MultipleCrossCancelIcon} aria-hidden="true" />
          </Button>
        </div>
      )}

      <div className="flex items-start gap-2.5">
        <Avatar size="sm" className="mt-1">
          <AvatarFallback>Y</AvatarFallback>
        </Avatar>
        <InputGroup className="flex-1 bg-background">
          <InputGroupTextarea
            ref={composerRef}
            rows={2}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                onSubmit();
              }
            }}
            placeholder={pendingInline ? "Comment on selected text..." : "Add a comment..."}
            aria-label="Write a comment"
            className="min-h-14 text-[13px] md:text-[13px]"
          />
          <InputGroupAddon align="block-end" className="justify-between border-t">
            <span className="flex items-center gap-1 text-[11px] font-normal text-muted-foreground">
              <Kbd>Enter</Kbd>
              <span>to post</span>
            </span>
            <InputGroupButton type="submit" variant="default" size="xs" disabled={!value.trim()}>
              <PikaIcon
                icon={SendPlaneHorizontalIcon}
                data-icon="inline-start"
                aria-hidden="true"
              />
              <span>Post</span>
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      </div>
    </form>
  );
}
