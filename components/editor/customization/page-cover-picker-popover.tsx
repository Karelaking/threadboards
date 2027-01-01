"use client";

import * as React from "react";

import { cn } from "cn";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  CoverGalleryTab,
  type BannerAsset,
} from "@/components/editor/customization/cover-gallery-tab";
import {
  CoverLinkTab,
  CoverUploadTab,
} from "@/components/editor/customization/cover-upload-link-tabs";
import { isStaticAppTarget } from "@/lib/platform";
import type { CoverDisplay } from "@/lib/modus-page-style";

export interface PageCoverPickerPopoverProps {
  cover: string | null;
  coverDisplay: CoverDisplay | null;
  coverPosition: number;
  onSelect: (cover: string) => void;
  onRemove: () => void;
  onChangePosition: (position: number) => void;
  onUpload: (file: File) => Promise<void>;
  uploading: boolean;
  uploadError: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: React.ReactElement;
  align?: "start" | "center" | "end";
}

let cachedBanners: BannerAsset[] | null = null;

export function PageCoverPickerPopover({
  cover,
  coverDisplay,
  coverPosition,
  onSelect,
  onRemove,
  onChangePosition,
  onUpload,
  uploading,
  uploadError,
  open,
  onOpenChange,
  trigger,
  align = "end",
}: PageCoverPickerPopoverProps) {
  const [activeTab, setActiveTab] = React.useState<"gallery" | "upload" | "link">("gallery");
  const [banners, setBanners] = React.useState<BannerAsset[]>(() => cachedBanners ?? []);
  const [bannersLoading, setBannersLoading] = React.useState(false);
  const [bannersError, setBannersError] = React.useState<string | null>(null);
  const [urlInput, setUrlInput] = React.useState("");
  const [urlError, setUrlError] = React.useState<string | null>(null);

  const loadBanners = React.useCallback(async () => {
    setBannersLoading(cachedBanners === null);
    setBannersError(null);
    try {
      const endpoint = isStaticAppTarget() ? "/banners-manifest.json" : "/api/banners";
      const res = await fetch(endpoint);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { banners?: BannerAsset[] };
      const list = Array.isArray(data.banners) ? data.banners : [];
      cachedBanners = list;
      setBanners(list);
    } catch {
      if (!cachedBanners) {
        setBannersError("Could not load banners from /public/banners.");
      }
    } finally {
      setBannersLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => {
      void loadBanners();
    });
    return () => cancelAnimationFrame(id);
  }, [loadBanners, open]);

  const groupedBanners = React.useMemo(() => {
    const groups = new Map<string, BannerAsset[]>();
    for (const banner of banners) {
      const key = banner.group || "Gallery";
      const list = groups.get(key);
      if (list) list.push(banner);
      else groups.set(key, [banner]);
    }
    return Array.from(groups.entries());
  }, [banners]);

  const applyUrl = () => {
    const candidate = urlInput.trim();
    const isValidRemote = /^https?:\/\/[^\s]+$/i.test(candidate);
    const isValidLocalBanner = /^\/banners\/[^\s\\?#]+$/i.test(candidate);
    if (!isValidRemote && !isValidLocalBanner) {
      setUrlError("Enter a valid http://, https://, or /banners/... image URL.");
      return;
    }
    setUrlError(null);
    onSelect(candidate);
    setUrlInput("");
    onOpenChange(false);
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger render={trigger} />
      <PopoverContent
        align={align}
        sideOffset={8}
        className="w-[min(28rem,calc(100vw-2rem))] gap-0 overflow-hidden rounded-xl border border-border bg-popover p-0 text-popover-foreground shadow-lg"
      >
        <div className="flex items-center justify-between border-b border-border px-3">
          <div className="flex items-center gap-4">
            {(
              [
                { id: "gallery", label: "Gallery" },
                { id: "upload", label: "Upload" },
                { id: "link", label: "Link" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "cursor-pointer border-b-2 py-2.5 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple",
                  activeTab === tab.id
                    ? "border-foreground text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
          {cover && (
            <button
              type="button"
              onClick={() => {
                onRemove();
                onOpenChange(false);
              }}
              aria-label="Remove page cover"
              className="cursor-pointer rounded px-1.5 py-1 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-destructive focus-visible:outline-2 focus-visible:outline-brand-purple"
            >
              Remove
            </button>
          )}
        </div>

        {activeTab === "gallery" && (
          <CoverGalleryTab
            cover={cover}
            coverDisplay={coverDisplay}
            coverPosition={coverPosition}
            groupedBanners={groupedBanners}
            bannersLoading={bannersLoading}
            bannersError={bannersError}
            onRetryLoad={() => void loadBanners()}
            onSelect={onSelect}
            onChangePosition={onChangePosition}
            onClose={() => onOpenChange(false)}
          />
        )}

        {activeTab === "upload" && (
          <CoverUploadTab uploading={uploading} uploadError={uploadError} onUpload={onUpload} />
        )}

        {activeTab === "link" && (
          <CoverLinkTab
            urlInput={urlInput}
            urlError={urlError}
            onUrlChange={(value) => {
              setUrlInput(value);
              setUrlError(null);
            }}
            onApply={applyUrl}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}
