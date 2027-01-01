"use client";

import * as React from "react";

import { cn } from "cn";
import {
  COVER_GRADIENT_PRESETS,
  COVER_SOLID_PRESETS,
  type CoverDisplay,
} from "@/lib/modus-page-style";

export interface BannerAsset {
  id: string;
  url: string;
  thumbUrl?: string;
  label: string;
  group: string;
}

export interface CoverGalleryTabProps {
  cover: string | null;
  coverDisplay: CoverDisplay | null;
  coverPosition: number;
  groupedBanners: [string, BannerAsset[]][];
  bannersLoading: boolean;
  bannersError: string | null;
  onRetryLoad: () => void;
  onSelect: (cover: string) => void;
  onChangePosition: (position: number) => void;
  onClose: () => void;
}

export function CoverGalleryTab({
  cover,
  coverDisplay,
  coverPosition,
  groupedBanners,
  bannersLoading,
  bannersError,
  onRetryLoad,
  onSelect,
  onChangePosition,
  onClose,
}: CoverGalleryTabProps) {
  return (
    <div className="max-h-96 space-y-4 overflow-y-auto p-3">
      {bannersLoading ? (
        <div className="space-y-2">
          <p className="text-[11px] font-medium text-muted-foreground">Banners</p>
          <div className="grid grid-cols-3 gap-2">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="h-14 animate-pulse rounded-md bg-surface" />
            ))}
          </div>
        </div>
      ) : bannersError ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface/50 px-3 py-2 text-xs text-muted-foreground">
          <span>{bannersError}</span>
          <button
            type="button"
            onClick={onRetryLoad}
            className="cursor-pointer font-medium text-foreground underline underline-offset-2"
          >
            Retry
          </button>
        </div>
      ) : groupedBanners.length > 0 ? (
        groupedBanners.map(([groupName, items]) => (
          <div
            key={groupName}
            className="space-y-2 [content-visibility:auto] [contain-intrinsic-size:auto_180px]"
          >
            <p className="text-[11px] font-medium text-muted-foreground">
              {groupName === "Gallery" ? "Banners" : groupName}
            </p>
            <div className="grid grid-cols-3 gap-2">
              {items.map((banner) => {
                const active = cover === banner.url;
                return (
                  <button
                    key={banner.id}
                    type="button"
                    title={banner.label}
                    aria-label={`Select ${banner.label} banner`}
                    aria-pressed={active}
                    onClick={() => {
                      onSelect(banner.url);
                      onClose();
                    }}
                    className={cn(
                      "group/banner relative h-14 cursor-pointer overflow-hidden rounded-md border bg-surface transition-shadow focus-visible:outline-2 focus-visible:outline-brand-purple",
                      active
                        ? "border-brand-purple ring-2 ring-brand-purple/45"
                        : "border-border/70 hover:border-foreground/30",
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={banner.thumbUrl || banner.url}
                      alt={banner.label}
                      loading="lazy"
                      decoding="async"
                      width={180}
                      height={56}
                      className="size-full object-cover transition-transform duration-200 group-hover/banner:scale-[1.03]"
                    />
                  </button>
                );
              })}
            </div>
          </div>
        ))
      ) : null}

      <div className="space-y-2">
        <p className="text-[11px] font-medium text-muted-foreground">Gradients</p>
        <div className="grid grid-cols-6 gap-1.5">
          {COVER_GRADIENT_PRESETS.map((preset) => {
            const value = `gradient:${preset.id}`;
            const active = cover === value;
            return (
              <button
                key={preset.id}
                type="button"
                title={preset.label}
                aria-label={`${preset.label} gradient cover`}
                aria-pressed={active}
                onClick={() => {
                  onSelect(value);
                  onClose();
                }}
                style={{ background: preset.css }}
                className={`h-9 cursor-pointer rounded-md border transition-shadow focus-visible:outline-2 focus-visible:outline-brand-purple ${
                  active ? "border-brand-purple ring-2 ring-brand-purple/45" : "border-border/70"
                }`}
              />
            );
          })}
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-[11px] font-medium text-muted-foreground">Solid colors</p>
        <div className="grid grid-cols-6 gap-1.5">
          {COVER_SOLID_PRESETS.map((preset) => {
            const active = cover === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                title={preset.label}
                aria-label={`${preset.label} solid cover`}
                aria-pressed={active}
                onClick={() => {
                  onSelect(preset.id);
                  onClose();
                }}
                style={{ background: preset.css }}
                className={`h-9 cursor-pointer rounded-md border transition-shadow focus-visible:outline-2 focus-visible:outline-brand-purple ${
                  active ? "border-brand-purple ring-2 ring-brand-purple/45" : "border-border/70"
                }`}
              />
            );
          })}
        </div>
      </div>

      {coverDisplay?.kind === "image" && (
        <div className="space-y-1.5 border-t border-border pt-2.5">
          <div className="flex items-center justify-between text-[11px]">
            <label htmlFor="modus-cover-position" className="font-medium text-muted-foreground">
              Vertical position
            </label>
            <span className="font-mono text-foreground">{coverPosition}%</span>
          </div>
          <input
            id="modus-cover-position"
            type="range"
            min={0}
            max={100}
            step={1}
            value={coverPosition}
            onChange={(e) => onChangePosition(Number(e.target.value))}
            className="h-2 w-full cursor-pointer accent-brand-purple"
          />
        </div>
      )}
    </div>
  );
}
