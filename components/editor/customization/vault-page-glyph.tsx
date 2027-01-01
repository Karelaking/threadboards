"use client";

import * as React from "react";

import { cn } from "cn";
import { isModusAssetUrl } from "@/lib/modus-media";
import { getPageIconDisplay } from "@/lib/modus-page-style";
import { resolveVaultAssetUrl } from "@/lib/modus-vault";

/** Resolves vault-backed icon images to a displayable object URL. */
function useResolvedIconSource(source: string): string | null {
  const [resolved, setResolved] = React.useState<{ key: string; url: string } | null>(null);
  const needsAsync = isModusAssetUrl(source);

  React.useEffect(() => {
    if (!needsAsync) return;
    let active = true;
    void resolveVaultAssetUrl(source).then((url) => {
      if (active) setResolved({ key: source, url });
    });
    return () => {
      active = false;
    };
  }, [needsAsync, source]);

  return needsAsync ? (resolved?.key === source ? resolved.url : null) : source;
}

function IconImage({ source, className }: { source: string; className?: string }) {
  const resolved = useResolvedIconSource(source);
  if (!resolved) {
    return (
      <span className={cn("animate-pulse rounded bg-surface", className)} aria-hidden="true" />
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={resolved}
      alt=""
      aria-hidden="true"
      draggable={false}
      referrerPolicy="no-referrer"
      className={className}
    />
  );
}

/** Renders any supported page icon: an emoji/symbol glyph or a custom image. */
export const PageIconView = React.memo(function PageIconView({
  icon,
  className,
  imageClassName,
}: {
  icon: string | null;
  className?: string;
  imageClassName?: string;
}) {
  const display = React.useMemo(() => getPageIconDisplay(icon), [icon]);
  if (!display) return null;
  if (display.kind === "image") {
    return <IconImage source={display.source} className={imageClassName} />;
  }
  return (
    <span aria-hidden="true" className={cn("modus-page-icon-glyph", className)}>
      {display.value}
    </span>
  );
});

/** Renders a note's page icon when set, otherwise the standard file-type glyph. */
export const VaultPageGlyph = React.memo(function VaultPageGlyph({
  icon,
  fallback,
  className,
}: {
  icon?: string | null;
  fallback: React.ReactNode;
  className?: string;
}) {
  const display = React.useMemo(() => getPageIconDisplay(icon ?? null), [icon]);
  if (!display) return <>{fallback}</>;
  return (
    <span
      aria-hidden="true"
      className={cn("inline-flex shrink-0 items-center justify-center leading-none", className)}
    >
      <PageIconView
        icon={icon ?? null}
        className="text-[1em]"
        imageClassName="size-[1.2em] object-contain"
      />
    </span>
  );
});
