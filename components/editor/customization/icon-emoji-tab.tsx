"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { RefreshIcon, SearchIcon } from "@pikaicons/core-free";

import { cn } from "cn";
import { Input } from "@/components/ui/input";
import { EMOJI_CATEGORIES, type EmojiEntry } from "@/lib/modus-emoji";

export interface IconEmojiTabProps {
  icon: string | null;
  query: string;
  customIconError: string | null;
  categoryId: string;
  recentEmojis: string[];
  searchResults: readonly EmojiEntry[];
  osShortcut: string;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onFilterChange: (raw: string) => void;
  onSelectIcon: (value: string) => void;
  onPickRandom: () => void;
  onScrollToCategory: (id: string) => void;
}

export function IconEmojiTab({
  icon,
  query,
  customIconError,
  categoryId,
  recentEmojis,
  searchResults,
  osShortcut,
  searchInputRef,
  scrollRef,
  onFilterChange,
  onSelectIcon,
  onPickRandom,
  onScrollToCategory,
}: IconEmojiTabProps) {
  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-1.5 px-3 pt-3 pb-2">
        <div className="relative min-w-0 flex-1">
          <PikaIcon
            icon={SearchIcon}
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            ref={searchInputRef}
            autoFocus
            value={query}
            onChange={(e) => onFilterChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && query.trim()) {
                e.preventDefault();
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                onSelectIcon(query);
              }
            }}
            placeholder={`Filter or press ${osShortcut}…`}
            aria-label="Filter emojis or insert any native system emoji"
            className="h-8 bg-background/60 pl-8 text-[13px]"
          />
        </div>
        <button
          type="button"
          onClick={onPickRandom}
          title="Pick a random emoji"
          aria-label="Pick a random emoji"
          className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border bg-background/50 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple"
        >
          <PikaIcon icon={RefreshIcon} className="size-3.5" aria-hidden="true" />
        </button>
      </div>

      {customIconError && (
        <p className="px-3 pb-1.5 text-[11px] text-destructive">{customIconError}</p>
      )}

      <div ref={scrollRef} className="max-h-72 overflow-y-auto px-3 pb-2">
        {query.trim() ? (
          <div className="space-y-2 py-1">
            <p className="text-[11px] font-medium text-muted-foreground">Search results</p>
            {searchResults.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                No match for “{query.trim()}”. Press{" "}
                <kbd className="rounded border border-border bg-surface px-1 py-0.5 font-mono text-[11px]">
                  {osShortcut}
                </kbd>{" "}
                to insert any system emoji.
              </p>
            ) : (
              <div className="grid grid-cols-9 gap-0.5">
                {searchResults.map((entry) => (
                  <button
                    key={`${entry.char}-${entry.name}`}
                    type="button"
                    title={entry.name}
                    aria-label={entry.name}
                    onClick={() => onSelectIcon(entry.char)}
                    className={cn(
                      "modus-page-icon-glyph flex size-8 cursor-pointer items-center justify-center rounded-md text-[21px] transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-brand-purple",
                      icon === entry.char && "bg-brand-purple-soft ring-1 ring-brand-purple/40",
                    )}
                  >
                    {entry.char}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => onSelectIcon(query)}
              className="w-full cursor-pointer rounded-md border border-border/80 py-1.5 text-[12px] font-medium text-foreground/85 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-brand-purple"
            >
              Use “{query.trim()}” as page icon
            </button>
          </div>
        ) : (
          <div className="space-y-3 py-1">
            {recentEmojis.length > 0 && (
              <section data-emoji-cat="recent">
                <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">Recent</p>
                <div className="grid grid-cols-9 gap-0.5">
                  {recentEmojis.map((char) => (
                    <button
                      key={`recent-${char}`}
                      type="button"
                      aria-label={`Use ${char}`}
                      onClick={() => onSelectIcon(char)}
                      className={cn(
                        "modus-page-icon-glyph flex size-8 cursor-pointer items-center justify-center rounded-md text-[21px] transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-brand-purple",
                        icon === char && "bg-brand-purple-soft ring-1 ring-brand-purple/40",
                      )}
                    >
                      {char}
                    </button>
                  ))}
                </div>
              </section>
            )}

            {EMOJI_CATEGORIES.map((category) => (
              <section key={category.id} data-emoji-cat={category.id}>
                <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">
                  {category.label}
                </p>
                <div className="grid grid-cols-9 gap-0.5">
                  {category.entries.map((entry) => (
                    <button
                      key={`${category.id}-${entry.char}`}
                      type="button"
                      title={entry.name}
                      aria-label={entry.name}
                      onClick={() => onSelectIcon(entry.char)}
                      className={cn(
                        "modus-page-icon-glyph flex size-8 cursor-pointer items-center justify-center rounded-md text-[21px] transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-brand-purple",
                        icon === entry.char && "bg-brand-purple-soft ring-1 ring-brand-purple/40",
                      )}
                    >
                      {entry.char}
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-1 border-t border-border bg-background/35 px-2 py-1.5">
        <div className="flex items-center gap-0.5 overflow-x-auto">
          {recentEmojis.length > 0 && (
            <button
              type="button"
              title="Recent"
              aria-label="Recent emojis"
              onClick={() => onScrollToCategory("recent")}
              className={cn(
                "flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-sm transition-colors hover:bg-accent",
                categoryId === "recent" && "bg-accent",
              )}
            >
              🕒
            </button>
          )}
          {EMOJI_CATEGORIES.map((category) => (
            <button
              key={`rail-${category.id}`}
              type="button"
              title={category.label}
              aria-label={category.label}
              onClick={() => onScrollToCategory(category.id)}
              className={cn(
                "modus-page-icon-glyph flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-sm transition-colors hover:bg-accent",
                categoryId === category.id && "bg-accent",
              )}
            >
              {category.icon}
            </button>
          ))}
        </div>
        <button
          type="button"
          title={`Focus input and press ${osShortcut} for every native system emoji`}
          onClick={() => searchInputRef.current?.focus()}
          className="shrink-0 cursor-pointer rounded px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          {osShortcut}
        </button>
      </div>
    </div>
  );
}
