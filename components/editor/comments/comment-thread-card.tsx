"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  ChatIcon,
  CheckTickCircleIcon,
  DeleteDustbin01Icon,
  RefreshIcon,
  SendPlaneHorizontalIcon,
  ThreeDotsMenuHorizontalIcon,
} from "@pikaicons/core-free";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { CommentMessageRow } from "@/components/editor/comments/comment-message-row";
import type { ModusCommentThread } from "@/lib/modus-comments";
import { cn } from "@/lib/utils";

export interface CommentThreadCardProps {
  thread: ModusCommentThread;
  selected: boolean;
  locked: boolean;
  replyValue: string;
  onReplyDraftChange: (value: string) => void;
  onSelect: () => void;
  onJump: () => void;
  onSubmitReply: () => void;
  onEditMessage: (messageId: string, body: string) => void;
  onDeleteMessage: (messageId: string) => void;
  onToggleResolve: () => void;
  onDeleteThread: () => void;
  cardRef: (node: HTMLDivElement | null) => void;
}

export function CommentThreadCard({
  thread,
  selected,
  locked,
  replyValue,
  onReplyDraftChange,
  onSelect,
  onJump,
  onSubmitReply,
  onEditMessage,
  onDeleteMessage,
  onToggleResolve,
  onDeleteThread,
  cardRef,
}: CommentThreadCardProps) {
  return (
    <Card
      ref={cardRef}
      size="sm"
      onClick={onSelect}
      className={cn(
        "transition-colors",
        selected ? "ring-ring" : "hover:bg-muted/30",
        thread.resolved && "opacity-75",
      )}
    >
      <CardHeader className="items-center">
        {thread.quote ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onJump();
                  }}
                  className="line-clamp-2 min-w-0 cursor-pointer rounded-sm border-l-2 border-amber-500/80 bg-accent/60 px-2 py-1 text-left text-xs text-foreground/85 italic transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                />
              }
            >
              &ldquo;{thread.quote}&rdquo;
            </TooltipTrigger>
            <TooltipContent side="left">Jump to highlighted text</TooltipContent>
          </Tooltip>
        ) : (
          <Badge variant="outline" className="font-normal text-muted-foreground">
            Page comment
          </Badge>
        )}

        {!locked && (
          <CardAction className="flex items-center gap-0.5">
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={thread.resolved ? "Reopen thread" : "Resolve thread"}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleResolve();
                    }}
                  />
                }
              >
                <PikaIcon
                  icon={thread.resolved ? RefreshIcon : CheckTickCircleIcon}
                  aria-hidden="true"
                />
              </TooltipTrigger>
              <TooltipContent>{thread.resolved ? "Reopen" : "Resolve"}</TooltipContent>
            </Tooltip>

            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Thread options"
                    onClick={(e) => e.stopPropagation()}
                  />
                }
              >
                <PikaIcon icon={ThreeDotsMenuHorizontalIcon} aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" sideOffset={4} className="w-40">
                <DropdownMenuGroup>
                  {thread.quote && (
                    <DropdownMenuItem
                      onClick={(e) => {
                        e.stopPropagation();
                        onJump();
                      }}
                    >
                      <PikaIcon icon={ChatIcon} aria-hidden="true" />
                      <span>Jump to highlight</span>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleResolve();
                    }}
                  >
                    <PikaIcon
                      icon={thread.resolved ? RefreshIcon : CheckTickCircleIcon}
                      aria-hidden="true"
                    />
                    <span>{thread.resolved ? "Reopen thread" : "Resolve thread"}</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteThread();
                    }}
                  >
                    <PikaIcon icon={DeleteDustbin01Icon} aria-hidden="true" />
                    <span>Delete thread</span>
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </CardAction>
        )}
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        {thread.messages.map((msg) => (
          <CommentMessageRow
            key={msg.id}
            message={msg}
            locked={locked}
            onSaveEdit={(nextBody) => onEditMessage(msg.id, nextBody)}
            onDelete={() => onDeleteMessage(msg.id)}
          />
        ))}
      </CardContent>

      {!locked && !thread.resolved && (
        <CardFooter className="bg-muted/35 p-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSubmitReply();
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full"
          >
            <InputGroup className="h-8 bg-background">
              <InputGroupInput
                type="text"
                value={replyValue}
                onChange={(e) => onReplyDraftChange(e.target.value)}
                placeholder="Reply..."
                aria-label="Reply to comment thread"
                className="text-xs md:text-xs"
              />
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  type="submit"
                  size="icon-xs"
                  variant={replyValue.trim() ? "default" : "ghost"}
                  disabled={!replyValue.trim()}
                  aria-label="Send reply"
                >
                  <PikaIcon icon={SendPlaneHorizontalIcon} aria-hidden="true" />
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
          </form>
        </CardFooter>
      )}
    </Card>
  );
}
