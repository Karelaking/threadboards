"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { UploadBarUpIcon } from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export interface IconUploadTabProps {
  query: string;
  customIconError: string | null;
  uploading: boolean;
  uploadError: string | null;
  onQueryChange: (value: string) => void;
  onClearError: () => void;
  onUpload: (file: File) => Promise<void>;
  onSelectIcon: (value: string) => void;
}

export function IconUploadTab({
  query,
  customIconError,
  uploading,
  uploadError,
  onQueryChange,
  onClearError,
  onUpload,
  onSelectIcon,
}: IconUploadTabProps) {
  const iconFileInputRef = React.useRef<HTMLInputElement | null>(null);

  return (
    <div className="space-y-3 p-3">
      <div className="space-y-1.5">
        <p className="text-[12px] font-medium text-foreground">Upload custom icon</p>
        <p className="text-[11px] text-muted-foreground">
          PNG, JPG, WebP, GIF, AVIF, or SVG saved directly inside your local vault.
        </p>
        <input
          ref={iconFileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/svg+xml"
          className="sr-only"
          aria-label="Upload custom page icon"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void onUpload(file);
          }}
        />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={uploading}
          onClick={() => iconFileInputRef.current?.click()}
          className="w-full gap-1.5 text-xs"
        >
          <PikaIcon icon={UploadBarUpIcon} className="size-3.5" aria-hidden="true" />
          {uploading ? "Uploading…" : "Choose image file"}
        </Button>
        {uploadError && (
          <p role="alert" className="text-[11px] text-destructive">
            {uploadError}
          </p>
        )}
      </div>

      <div className="space-y-1.5 border-t border-border pt-3">
        <p className="text-[12px] font-medium text-foreground">Paste image URL or emoji</p>
        <div className="flex items-center gap-1.5">
          <Input
            value={query}
            onChange={(e) => {
              onQueryChange(e.target.value);
              onClearError();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && query.trim()) {
                e.preventDefault();
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                onSelectIcon(query);
              }
            }}
            placeholder="https://example.com/icon.png"
            aria-label="Custom icon image URL or emoji"
            className="h-8 min-w-0 flex-1 text-xs"
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!query.trim()}
            onClick={() => onSelectIcon(query)}
            className="h-8 shrink-0 px-2.5 text-xs"
          >
            Use
          </Button>
        </div>
        {customIconError && <p className="text-[11px] text-destructive">{customIconError}</p>}
      </div>
    </div>
  );
}
