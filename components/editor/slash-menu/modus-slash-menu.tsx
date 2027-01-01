"use client";

import * as React from "react";
import type { DefaultReactSuggestionItem, SuggestionMenuProps } from "@blocknote/react";

import {
  BG_COLOR_PREVIEW,
  formatShortcutBadge,
  SLASH_SHORT_TAGS,
  TEXT_COLOR_PREVIEW,
} from "@/components/editor/slash-menu/slash-menu.constants";

/**
 * Custom Notion-style `/` Command Palette replacing BlockNote's default SuggestionMenu.
 * Matches matte popover surfaces, grouped sections, right-aligned shortcuts, color swatches,
 * and a pinned `Close menu (esc)` footer.
 */
export const ModusSlashMenu = React.memo(function ModusSlashMenu({
  items,
  selectedIndex,
  onItemClick,
}: SuggestionMenuProps<DefaultReactSuggestionItem>) {
  const listRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (selectedIndex === undefined || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-slash-index="${selectedIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  const groupedSections = React.useMemo(() => {
    const groups: Array<{
      label: string;
      entries: Array<{ item: DefaultReactSuggestionItem; index: number }>;
    }> = [];
    const groupMap = new Map<string, number>();

    items.forEach((item, index) => {
      const groupName = item.group || "Basic blocks";
      let gIdx = groupMap.get(groupName);
      if (gIdx === undefined) {
        gIdx = groups.length;
        groupMap.set(groupName, gIdx);
        groups.push({ label: groupName, entries: [] });
      }
      groups[gIdx].entries.push({ item, index });
    });

    return groups;
  }, [items]);

  const handleCloseMenu = () => {
    const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true });
    document.activeElement?.dispatchEvent(event);
  };

  return (
    <nav
      aria-label="Insert block"
      className="w-79 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg"
    >
      <div
        ref={listRef}
        className="modus-bn-slash-list max-h-[min(64vh,430px)] overflow-y-auto px-1.5 py-1.5"
      >
        {items.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-muted-foreground">
            No matching blocks
          </div>
        ) : (
          groupedSections.map((section, sectionIdx) => (
            <div
              key={section.label}
              className={sectionIdx > 0 ? "mt-1.5 border-t border-border/80 pt-1.5" : ""}
            >
              <div className="px-2 pt-1 pb-1 text-[11px] font-medium text-muted-foreground">
                {section.label}
              </div>
              <div className="flex flex-col gap-0.5">
                {section.entries.map(({ item, index }) => {
                  const isSelected = selectedIndex === index;
                  const shortTag =
                    SLASH_SHORT_TAGS[item.title] ?? item.title.slice(0, 2).toUpperCase();
                  const shortcut = formatShortcutBadge(item.badge);
                  const textColorClass = TEXT_COLOR_PREVIEW[item.title];
                  const bgColorClass = BG_COLOR_PREVIEW[item.title];

                  return (
                    <button
                      key={`${section.label}:${item.title}`}
                      type="button"
                      aria-current={isSelected ? "true" : undefined}
                      data-slash-index={index}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => onItemClick?.(item)}
                      className={`flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple ${
                        isSelected ? "bg-accent text-foreground" : "hover:bg-accent/70"
                      }`}
                    >
                      {textColorClass ? (
                        <span
                          className={`flex size-6 shrink-0 items-center justify-center rounded-md border border-border/70 bg-background/50 text-[13px] font-semibold ${textColorClass}`}
                        >
                          A
                        </span>
                      ) : bgColorClass ? (
                        <span
                          className={`size-6 shrink-0 rounded-md border ${bgColorClass}`}
                          aria-hidden="true"
                        />
                      ) : (
                        <span className="flex size-6 shrink-0 items-center justify-center rounded-md text-[11px] font-semibold text-muted-foreground">
                          {shortTag}
                        </span>
                      )}

                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">
                        {item.title}
                      </span>

                      {shortcut && (
                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground/80">
                          {shortcut}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      <div className="flex items-center justify-between border-t border-border bg-background/35 px-3 py-1.5 text-[12px] text-muted-foreground">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleCloseMenu}
          className="cursor-pointer rounded px-0.5 font-medium hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple"
        >
          Close menu
        </button>
        <span className="font-mono text-[11px] text-muted-foreground/80">esc</span>
      </div>
    </nav>
  );
});
