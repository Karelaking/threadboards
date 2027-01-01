"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  DeleteDustbin01Icon,
  PencilEditIcon,
  ThreeDotsMenuHorizontalIcon,
} from "@pikaicons/core-free";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { formatCommentTime, type ModusCommentMessage } from "@/lib/modus-comments";

export interface CommentMessageRowProps {
  message: ModusCommentMessage;
  locked: boolean;
  onSaveEdit: (nextBody: string) => void;
  onDelete: () => void;
}

export const CommentMessageRow = React.memo(function CommentMessageRow({
  message,
  locked,
  onSaveEdit,
  onDelete,
}: CommentMessageRowProps) {
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(message.body);
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const initial = (message.author.trim()[0] ?? "Y").toUpperCase();

  React.useEffect(() => {
    if (!editing) return;
    const frame = requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
    return () => cancelAnimationFrame(frame);
  }, [editing]);

  const commitEdit = () => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== message.body) {
      onSaveEdit(trimmed);
    }
    setEditing(false);
  };

  return (
    <div className="group/msg flex items-start gap-2.5">
      <Avatar size="sm" className="mt-0.5">
        <AvatarFallback>{initial}</AvatarFallback>
      </Avatar>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-baseline gap-1.5">
            <span className="truncate text-xs font-medium text-foreground">{message.author}</span>
            <time
              dateTime={message.createdAt}
              className="shrink-0 text-[11px] text-muted-foreground"
            >
              {formatCommentTime(message.createdAt)}
            </time>
            {message.updatedAt && (
              <span className="shrink-0 text-[11px] text-muted-foreground">(edited)</span>
            )}
          </div>

          {!locked && !editing && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Comment actions"
                    className="opacity-0 transition-opacity group-hover/msg:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100 [@media(hover:none)]:opacity-100"
                    onClick={(e) => e.stopPropagation()}
                  />
                }
              >
                <PikaIcon icon={ThreeDotsMenuHorizontalIcon} aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" sideOffset={4} className="w-36">
                <DropdownMenuGroup>
                  <DropdownMenuItem
                    onClick={(e) => {
                      e.stopPropagation();
                      setDraft(message.body);
                      setEditing(true);
                    }}
                  >
                    <PikaIcon icon={PencilEditIcon} aria-hidden="true" />
                    <span>Edit</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete();
                    }}
                  >
                    <PikaIcon icon={DeleteDustbin01Icon} aria-hidden="true" />
                    <span>Delete</span>
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        {editing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              commitEdit();
            }}
            onClick={(e) => e.stopPropagation()}
            className="flex flex-col gap-2"
          >
            <Textarea
              ref={textareaRef}
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  commitEdit();
                } else if (e.key === "Escape") {
                  e.stopPropagation();
                  setEditing(false);
                  setDraft(message.body);
                }
              }}
              aria-label="Edit comment message"
              className="min-h-14 text-[13px]"
            />
            <div className="flex items-center justify-end gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => {
                  setEditing(false);
                  setDraft(message.body);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" size="xs" disabled={!draft.trim()}>
                Save
              </Button>
            </div>
          </form>
        ) : (
          <p className="wrap-break-word whitespace-pre-wrap text-[13px] leading-relaxed text-foreground/90">
            {message.body}
          </p>
        )}
      </div>
    </div>
  );
});
