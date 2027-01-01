"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { DeleteDustbin01Icon } from "@pikaicons/core-free";

import { cn } from "cn";
import {
  evictCorruptBannerCache,
  getBannerRemoteUrls,
  loadCachedBannerUrl,
  resolveBannerAssetUrl,
  toBannerThumbPath,
} from "@/lib/local-asset-url";
import { isModusAssetUrl } from "@/lib/modus-media";
import type { CoverDisplay } from "@/lib/modus-page-style";
import { resolveVaultAssetUrl } from "@/lib/modus-vault";

export interface EditorCoverBannerProps {
  coverDisplay: CoverDisplay;
  coverPosition: number;
  repositionMode: boolean;
  onSetRepositionMode: React.Dispatch<React.SetStateAction<boolean>>;
  onOpenCoverPicker: () => void;
  onChangePosition: (position: number) => void;
  onRemoveCover: () => void;
}

/**
 * Isolated full-bleed cover banner so dragging vertically to reposition never
 * re-renders the BlockNote editor surface or toolbar.
 */
export const EditorCoverBanner = React.memo(function EditorCoverBanner({
  coverDisplay,
  coverPosition,
  repositionMode,
  onSetRepositionMode,
  onOpenCoverPicker,
  onChangePosition,
  onRemoveCover,
}: EditorCoverBannerProps) {
  const [dragPosition, setDragPosition] = React.useState<number | null>(null);
  const dragStateRef = React.useRef<{
    startY: number;
    startPosition: number;
    height: number;
  } | null>(null);
  const dragPositionRef = React.useRef<number | null>(null);

  const [resolvedCoverAsset, setResolvedCoverAsset] = React.useState<{
    source: string;
    url: string;
  } | null>(null);

  React.useEffect(() => {
    if (coverDisplay.kind !== "image") return;
    let active = true;
    const source = coverDisplay.source;
    const resolver = isModusAssetUrl(source)
      ? resolveVaultAssetUrl(source)
      : source.startsWith("/banners/")
        ? loadCachedBannerUrl(source)
        : Promise.resolve(source);
    void resolver.then((url) => {
      if (active) setResolvedCoverAsset({ source, url });
    });
    return () => {
      active = false;
    };
  }, [coverDisplay]);

  const resolvedCoverUrl =
    coverDisplay.kind === "image"
      ? isModusAssetUrl(coverDisplay.source)
        ? resolvedCoverAsset?.source === coverDisplay.source
          ? resolvedCoverAsset.url
          : null
        : resolvedCoverAsset?.source === coverDisplay.source
          ? resolvedCoverAsset.url
          : resolveBannerAssetUrl(coverDisplay.source)
      : null;

  const effectiveCoverPosition = dragPosition ?? coverPosition;

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!repositionMode || coverDisplay.kind !== "image") return;
    if (event.target instanceof Element && event.target.closest("button, input, label")) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStateRef.current = {
      startY: event.clientY,
      startPosition: coverPosition,
      height: event.currentTarget.clientHeight || 220,
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    const delta = ((event.clientY - drag.startY) / drag.height) * 100;
    const next = Math.min(100, Math.max(0, Math.round(drag.startPosition - delta)));
    dragPositionRef.current = next;
    setDragPosition(next);
  };

  const handlePointerUp = () => {
    if (!dragStateRef.current) return;
    dragStateRef.current = null;
    if (dragPositionRef.current !== null) {
      onChangePosition(dragPositionRef.current);
    }
    dragPositionRef.current = null;
    setDragPosition(null);
  };

  return (
    <div
      className={cn(
        "group/cover relative h-60 w-full shrink-0 overflow-hidden bg-surface sm:h-67 md:h-75",
        repositionMode && coverDisplay.kind === "image" && "cursor-ns-resize touch-pan-x",
      )}
      style={coverDisplay.kind === "image" ? undefined : { background: coverDisplay.css }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {coverDisplay.kind === "image" && resolvedCoverUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={resolvedCoverUrl}
          src={resolvedCoverUrl}
          alt=""
          draggable={false}
          fetchPriority="high"
          decoding="async"
          onError={(e) => {
            const img = e.currentTarget;
            const src = coverDisplay.source;
            if (!src.startsWith("/banners/")) return;
            const attempt = Number(img.dataset.fallbackIdx ?? "0");
            if (attempt === 0) {
              img.dataset.fallbackIdx = "1";
              void evictCorruptBannerCache(src);
              const cdnUrl = getBannerRemoteUrls(src)[0];
              img.src = cdnUrl || toBannerThumbPath(src);
            } else if (attempt === 1) {
              img.dataset.fallbackIdx = "2";
              img.src = toBannerThumbPath(src);
            }
          }}
          className="pointer-events-none size-full object-cover"
          style={{ objectPosition: `center ${effectiveCoverPosition}%` }}
        />
      )}
      {repositionMode && coverDisplay.kind === "image" && (
        <div className="pointer-events-none absolute inset-x-0 top-1/2 flex -translate-y-1/2 justify-center px-3">
          <span className="rounded-md bg-black/65 px-3 py-1 text-xs font-medium text-white backdrop-blur-sm">
            Drag image to reposition
          </span>
        </div>
      )}
      <div className="absolute top-3 right-3 flex items-center gap-1.5 sm:right-5">
        {repositionMode && coverDisplay.kind === "image" && (
          <div className="flex items-center gap-2 rounded-md border border-white/15 bg-black/70 px-2.5 py-1 text-[11px] text-white backdrop-blur-sm">
            <label htmlFor="modus-inline-cover-position" className="sr-only">
              Cover vertical position
            </label>
            <input
              id="modus-inline-cover-position"
              type="range"
              min={0}
              max={100}
              value={effectiveCoverPosition}
              aria-valuetext={`${effectiveCoverPosition}%`}
              onChange={(e) => {
                const next = Number(e.target.value);
                dragPositionRef.current = next;
                setDragPosition(next);
                onChangePosition(next);
              }}
              className="min-h-6 w-24 cursor-pointer bg-transparent accent-white"
            />
            <span className="font-mono">{effectiveCoverPosition}%</span>
            <button
              type="button"
              onClick={() => onSetRepositionMode(false)}
              className="min-h-6 cursor-pointer rounded px-1 font-medium hover:underline focus-visible:outline-2 focus-visible:outline-white"
            >
              Done
            </button>
          </div>
        )}
        <div
          className={cn(
            "flex items-center divide-x divide-white/15 overflow-hidden rounded-md border border-white/15 bg-black/65 text-[12px] font-medium text-white backdrop-blur-sm transition-opacity",
            repositionMode
              ? "opacity-100"
              : "opacity-0 focus-within:opacity-100 group-hover/cover:opacity-100 [@media(hover:none)]:opacity-100",
          )}
        >
          <button
            type="button"
            onClick={onOpenCoverPicker}
            className="inline-flex min-h-7 cursor-pointer items-center px-2.5 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white"
          >
            Change
          </button>
          {coverDisplay.kind === "image" && (
            <button
              type="button"
              onClick={() => onSetRepositionMode((v) => !v)}
              title={repositionMode ? "Finish repositioning" : "Reposition cover"}
              className="inline-flex min-h-7 cursor-pointer items-center gap-1 px-2.5 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white"
            >
              <span>{repositionMode ? "Done" : "Reposition"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onRemoveCover();
              onSetRepositionMode(false);
            }}
            aria-label="Remove cover"
            title="Remove cover"
            className="inline-flex min-h-7 cursor-pointer items-center px-2 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white"
          >
            <PikaIcon icon={DeleteDustbin01Icon} className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
});
