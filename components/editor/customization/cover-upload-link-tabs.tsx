"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { UploadBarUpIcon } from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export interface CoverUploadTabProps {
  uploading: boolean;
  uploadError: string | null;
  onUpload: (file: File) => Promise<void>;
}

export function CoverUploadTab({ uploading, uploadError, onUpload }: CoverUploadTabProps) {
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  return (
    <div className="space-y-3 p-3">
      <p className="text-[12px] text-muted-foreground">
        Choose an image from your device. It will be optimized and stored in your local vault.
      </p>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
        className="sr-only"
        aria-label="Upload banner image"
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
        onClick={() => fileInputRef.current?.click()}
        className="h-9 w-full justify-center gap-2 text-xs font-medium"
      >
        <PikaIcon icon={UploadBarUpIcon} className="size-4" aria-hidden="true" />
        {uploading ? "Uploading…" : "Choose an image"}
      </Button>
      {uploadError && (
        <p role="alert" className="text-xs text-destructive">
          {uploadError}
        </p>
      )}
    </div>
  );
}

export interface CoverLinkTabProps {
  urlInput: string;
  urlError: string | null;
  onUrlChange: (value: string) => void;
  onApply: () => void;
}

export function CoverLinkTab({ urlInput, urlError, onUrlChange, onApply }: CoverLinkTabProps) {
  return (
    <div className="space-y-2.5 p-3">
      <label htmlFor="modus-cover-url" className="block text-[12px] font-medium text-foreground">
        Paste an image link
      </label>
      <div className="flex gap-1.5">
        <Input
          id="modus-cover-url"
          value={urlInput}
          onChange={(e) => onUrlChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              onApply();
            }
          }}
          placeholder="https://example.com/banner.jpg"
          className="h-8 text-xs"
        />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={onApply}
          className="h-8 shrink-0 px-3 text-xs"
        >
          Submit
        </Button>
      </div>
      {urlError && <p className="text-[11px] text-destructive">{urlError}</p>}
    </div>
  );
}
