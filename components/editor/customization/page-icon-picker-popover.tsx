"use client";

import * as React from "react";

import { cn } from "cn";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { IconEmojiTab } from "@/components/editor/customization/icon-emoji-tab";
import { IconUploadTab } from "@/components/editor/customization/icon-upload-tab";
import {
  EMOJI_CATEGORIES,
  extractFirstEmojiGrapheme,
  isPureEmojiInput,
  RANDOM_EMOJI_POOL,
  readRecentEmojis,
  recordRecentEmoji,
  searchEmojiEntries,
  type EmojiEntry,
} from "@/lib/modus-emoji";
import { sanitizePageIcon } from "@/lib/modus-page-style";

export interface PageIconPickerPopoverProps {
  icon: string | null;
  onSelect: (icon: string) => void;
  onRemove: () => void;
  onUpload: (file: File) => Promise<void>;
  uploading: boolean;
  uploadError: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: React.ReactElement;
  align?: "start" | "center" | "end";
}

export function PageIconPickerPopover({
  icon,
  onSelect,
  onRemove,
  onUpload,
  uploading,
  uploadError,
  open,
  onOpenChange,
  trigger,
  align = "start",
}: PageIconPickerPopoverProps) {
  const [activeTab, setActiveTab] = React.useState<"emoji" | "upload">("emoji");
  const [query, setQuery] = React.useState("");
  const [customIconError, setCustomIconError] = React.useState<string | null>(null);
  const [categoryId, setCategoryId] = React.useState<string>(EMOJI_CATEGORIES[0].id);
  const [recentEmojis, setRecentEmojis] = React.useState<string[]>(() => readRecentEmojis());
  const osShortcut = React.useSyncExternalStore(
    () => () => {},
    () => (/mac|iphone|ipad/i.test(navigator.userAgent) ? "⌃⌘Space" : "Win + ."),
    () => "Win + .",
  );
  const searchInputRef = React.useRef<HTMLInputElement | null>(null);
  const scrollRef = React.useRef<HTMLDivElement | null>(null);

  const [prevOpen, setPrevOpen] = React.useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setRecentEmojis(readRecentEmojis());
      setCustomIconError(null);
    } else {
      setQuery("");
      setActiveTab("emoji");
    }
  }

  const selectIconAndRemember = React.useCallback(
    (value: string) => {
      const cleaned = sanitizePageIcon(value.trim());
      if (!cleaned) {
        setCustomIconError("Enter a valid emoji, symbol, or image URL.");
        return;
      }
      setCustomIconError(null);
      if (isPureEmojiInput(cleaned)) {
        setRecentEmojis(recordRecentEmoji(cleaned));
      }
      onSelect(cleaned);
      setQuery("");
      onOpenChange(false);
    },
    [onOpenChange, onSelect],
  );

  const searchResults: readonly EmojiEntry[] = React.useMemo(() => {
    if (!query.trim()) return [];
    return searchEmojiEntries(query).slice(0, 120);
  }, [query]);

  const handlePickRandom = () => {
    const next = RANDOM_EMOJI_POOL[Math.floor(Math.random() * RANDOM_EMOJI_POOL.length)];
    if (next) selectIconAndRemember(next);
  };

  const handleFilterChange = (raw: string) => {
    setCustomIconError(null);
    if (isPureEmojiInput(raw)) {
      const grapheme = extractFirstEmojiGrapheme(raw);
      if (grapheme) {
        selectIconAndRemember(grapheme);
        return;
      }
    }
    setQuery(raw);
  };

  const scrollToCategory = (id: string) => {
    setCategoryId(id);
    setQuery("");
    const el = scrollRef.current?.querySelector(`[data-emoji-cat="${id}"]`);
    if (el instanceof HTMLElement) {
      const prefersReducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({
        block: "start",
        behavior: prefersReducedMotion ? "auto" : "smooth",
      });
    }
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger render={trigger} />
      <PopoverContent
        align={align}
        sideOffset={8}
        className="w-[min(25rem,calc(100vw-2rem))] gap-0 overflow-hidden rounded-xl border border-border bg-popover p-0 text-popover-foreground shadow-lg"
      >
        <div className="flex items-center justify-between border-b border-border px-3">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setActiveTab("emoji")}
              className={cn(
                "cursor-pointer border-b-2 py-2.5 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple",
                activeTab === "emoji"
                  ? "border-foreground text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              Emoji
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("upload")}
              className={cn(
                "cursor-pointer border-b-2 py-2.5 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple",
                activeTab === "upload"
                  ? "border-foreground text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              Upload
            </button>
          </div>
          {icon && (
            <button
              type="button"
              onClick={() => {
                onRemove();
                onOpenChange(false);
              }}
              aria-label="Remove page icon"
              className="cursor-pointer rounded px-1.5 py-1 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-destructive focus-visible:outline-2 focus-visible:outline-brand-purple"
            >
              Remove
            </button>
          )}
        </div>

        {activeTab === "emoji" ? (
          <IconEmojiTab
            icon={icon}
            query={query}
            customIconError={customIconError}
            categoryId={categoryId}
            recentEmojis={recentEmojis}
            searchResults={searchResults}
            osShortcut={osShortcut}
            searchInputRef={searchInputRef}
            scrollRef={scrollRef}
            onFilterChange={handleFilterChange}
            onSelectIcon={selectIconAndRemember}
            onPickRandom={handlePickRandom}
            onScrollToCategory={scrollToCategory}
          />
        ) : (
          <IconUploadTab
            query={query}
            customIconError={customIconError}
            uploading={uploading}
            uploadError={uploadError}
            onQueryChange={setQuery}
            onClearError={() => setCustomIconError(null)}
            onUpload={onUpload}
            onSelectIcon={selectIconAndRemember}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}
