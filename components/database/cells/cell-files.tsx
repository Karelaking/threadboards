"use client";

import * as React from "react";

import { type DbFileItem, sanitizeExternalCellUrl } from "@/lib/modus-db";
import { isModusAssetUrl } from "@/lib/modus-media";
import { resolveVaultAssetUrl } from "@/lib/modus-vault";

export const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)(?:[?#].*)?$/i;

export function sanitizeSafeFileUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^blob:/i.test(trimmed)) return trimmed;
  if (/^data:image\/(png|jpe?g|gif|webp|avif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  return sanitizeExternalCellUrl(trimmed);
}

export function isImageFileItem(item: DbFileItem): boolean {
  return (
    /^image\//i.test(item.type ?? "") ||
    IMAGE_EXT_RE.test(item.src) ||
    IMAGE_EXT_RE.test(item.name) ||
    /^data:image\//i.test(item.src)
  );
}

export function readBlobAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}

export function DbAssetImage({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const needsAsync = isModusAssetUrl(src);
  const [asyncResolved, setAsyncResolved] = React.useState<{ key: string; url: string } | null>(
    null,
  );

  React.useEffect(() => {
    if (!needsAsync) return;
    let cancelled = false;
    void resolveVaultAssetUrl(src).then((url) => {
      if (!cancelled) setAsyncResolved({ key: src, url });
    });
    return () => {
      cancelled = true;
    };
  }, [needsAsync, src]);

  const resolved = !needsAsync ? src : asyncResolved?.key === src ? asyncResolved.url : "";
  if (!resolved) {
    return (
      <span
        className={`inline-block animate-pulse bg-surface${className ? ` ${className}` : ""}`}
      />
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={resolved} alt={alt} className={className} />;
}

export async function openResolvedDbFile(rawSrc: string): Promise<void> {
  const resolved = isModusAssetUrl(rawSrc) ? await resolveVaultAssetUrl(rawSrc) : rawSrc;
  const href = sanitizeSafeFileUrl(resolved);
  if (href) window.open(href, "_blank", "noopener,noreferrer");
}
