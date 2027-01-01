"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { DeleteDustbin01Icon, PaintBrushIcon, PhotoImagePlusIcon } from "@pikaicons/core-free";

import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "cn";
import type {
  CoverDisplay,
  PageFontPreference,
  PageStyle,
  PageStylePatch,
  PageWidthPreference,
} from "@/lib/modus-page-style";

export interface EditorStyleSubmenuProps {
  pageStyle: PageStyle;
  coverDisplay: CoverDisplay | null;
  effectiveFont: PageFontPreference;
  effectiveWidth: PageWidthPreference;
  propertiesOpen: boolean;
  onSetPropertiesOpen: (open: boolean) => void;
  onApplyStylePatch: (patch: PageStylePatch) => void;
  onCloseParentMenu: () => void;
  onOpenCoverPicker: () => void;
  onOpenIconPicker: () => void;
  onStartReposition: () => void;
}

export function EditorStyleSubmenu({
  pageStyle,
  coverDisplay,
  effectiveFont,
  effectiveWidth,
  propertiesOpen,
  onSetPropertiesOpen,
  onApplyStylePatch,
  onCloseParentMenu,
  onOpenCoverPicker,
  onOpenIconPicker,
  onStartReposition,
}: EditorStyleSubmenuProps): React.ReactElement {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger className="h-8 rounded-md px-2 text-[13px]">
        <span className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="inline-flex w-4 justify-center text-[13px] font-medium text-muted-foreground"
          >
            Aa
          </span>
          <span>Appearance &amp; layout</span>
        </span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent
        sideOffset={6}
        className="w-66 rounded-xl border border-border bg-popover p-2.5 shadow-lg"
      >
        <div className="mb-2 text-[12px] font-medium text-muted-foreground">Font style</div>
        <div className="grid grid-cols-3 gap-1.5 pb-2.5">
          {(
            [
              { id: "sans", label: "Default", className: "font-sans" },
              { id: "serif", label: "Serif", className: "font-serif" },
              { id: "mono", label: "Mono", className: "font-mono" },
            ] as const
          ).map((fontOpt) => {
            const active = effectiveFont === fontOpt.id;
            return (
              <button
                key={fontOpt.id}
                type="button"
                onClick={() => onApplyStylePatch({ pageFont: fontOpt.id })}
                className={cn(
                  "flex cursor-pointer flex-col items-center justify-center rounded-lg py-2 transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple",
                  active
                    ? "bg-brand-purple-soft text-brand-purple"
                    : "text-foreground/85 hover:bg-accent",
                )}
              >
                <span className={cn("text-[22px] leading-tight font-medium", fontOpt.className)}>
                  Ag
                </span>
                <span
                  className={cn(
                    "mt-0.5 text-[11px]",
                    active ? "font-medium text-brand-purple" : "text-muted-foreground",
                  )}
                >
                  {fontOpt.label}
                </span>
              </button>
            );
          })}
        </div>

        <DropdownMenuSeparator className="my-1" />

        <div className="mt-1.5 mb-1.5 px-1 text-[12px] font-medium text-muted-foreground">
          Appearance
        </div>
        <div className="flex flex-col gap-0.5">
          <DropdownMenuCheckboxItem
            closeOnClick={false}
            checked={pageStyle.smallText}
            onCheckedChange={(checked) => onApplyStylePatch({ smallText: Boolean(checked) })}
            className="h-8 rounded-md px-1.5 pr-8 text-[13px]"
          >
            <span
              aria-hidden="true"
              className="inline-flex w-4 justify-center text-[11px] font-medium text-muted-foreground"
            >
              A↓
            </span>
            <span>Small text</span>
          </DropdownMenuCheckboxItem>

          <DropdownMenuCheckboxItem
            closeOnClick={false}
            checked={effectiveWidth === "wide"}
            onCheckedChange={(checked) =>
              onApplyStylePatch({ pageWidth: checked ? "wide" : "readable" })
            }
            className="h-8 rounded-md px-1.5 pr-8 text-[13px]"
          >
            <span
              aria-hidden="true"
              className="inline-flex w-4 justify-center text-[12px] text-muted-foreground"
            >
              ↔
            </span>
            <span>Full width</span>
          </DropdownMenuCheckboxItem>

          <DropdownMenuCheckboxItem
            closeOnClick={false}
            checked={propertiesOpen}
            onCheckedChange={(checked) => onSetPropertiesOpen(Boolean(checked))}
            className="h-8 rounded-md px-1.5 pr-8 text-[13px]"
          >
            <PikaIcon
              icon={PaintBrushIcon}
              className="size-4 text-muted-foreground"
              aria-hidden="true"
            />
            <span>Page properties</span>
          </DropdownMenuCheckboxItem>
        </div>

        <DropdownMenuSeparator className="my-1.5" />

        <DropdownMenuItem
          className="h-8 rounded-md px-1.5 text-[13px]"
          onClick={() => {
            onCloseParentMenu();
            onOpenCoverPicker();
          }}
        >
          <PikaIcon
            icon={PhotoImagePlusIcon}
            className="size-4 text-muted-foreground"
            aria-hidden="true"
          />
          <span>{pageStyle.cover ? "Change cover" : "Add cover"}</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          className="h-8 rounded-md px-1.5 text-[13px]"
          onClick={() => {
            onCloseParentMenu();
            onOpenIconPicker();
          }}
        >
          <PikaIcon
            icon={PaintBrushIcon}
            className="size-4 text-muted-foreground"
            aria-hidden="true"
          />
          <span>{pageStyle.icon ? "Change icon" : "Add icon"}</span>
        </DropdownMenuItem>
        {coverDisplay?.kind === "image" && (
          <DropdownMenuItem
            className="h-8 rounded-md px-1.5 text-[13px]"
            onClick={() => {
              onCloseParentMenu();
              onStartReposition();
            }}
          >
            <PikaIcon
              icon={PhotoImagePlusIcon}
              className="size-4 text-muted-foreground"
              aria-hidden="true"
            />
            <span>Reposition cover</span>
          </DropdownMenuItem>
        )}
        {pageStyle.cover && (
          <DropdownMenuItem
            className="h-8 rounded-md px-1.5 text-[13px] text-destructive focus:text-destructive"
            onClick={() => onApplyStylePatch({ cover: null })}
          >
            <PikaIcon icon={DeleteDustbin01Icon} className="size-4" aria-hidden="true" />
            <span>Remove cover</span>
          </DropdownMenuItem>
        )}
        {pageStyle.icon && (
          <DropdownMenuItem
            className="h-8 rounded-md px-1.5 text-[13px] text-destructive focus:text-destructive"
            onClick={() => onApplyStylePatch({ icon: null })}
          >
            <PikaIcon icon={DeleteDustbin01Icon} className="size-4" aria-hidden="true" />
            <span>Remove icon</span>
          </DropdownMenuItem>
        )}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
