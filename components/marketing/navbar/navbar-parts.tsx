"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { DownloadBarDownIcon } from "@pikaicons/core-free";

import { ThemeToggle } from "@/components/shared/theme-toggle";

export type NavIcon = React.ComponentProps<typeof PikaIcon>["icon"];

/**
 * One shared motion curve for every shrink/expand property (width, height,
 * padding, gap, grid columns, opacity) so all pieces move together instead
 * of finishing at different times — mismatched timings read as "harsh".
 */
export const NAV_MOTION =
  "duration-[450ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none";

/**
 * Icon + text label that cross-fades between the two navbar states: expanded
 * shows the text, compact (scrolled down) collapses the text and reveals the
 * icon instead. Width animates via grid-template-columns (0fr <-> 1fr), which
 * tracks the real rendered width — unlike max-width, which sits idle until
 * it crosses the content width and then clips abruptly. The text stays in
 * the accessibility tree either way, so icon-only links keep their name.
 */
export function NavLabel({
  compact,
  icon,
  label,
}: {
  compact: boolean;
  icon: NavIcon;
  label: string;
}) {
  return (
    <span className="inline-flex items-center">
      <span
        aria-hidden="true"
        className={`grid shrink-0 transition-[grid-template-columns,opacity] ${NAV_MOTION} ${
          compact ? "grid-cols-[1fr] opacity-100" : "grid-cols-[0fr] opacity-0"
        }`}
      >
        <span className="flex min-w-0 items-center overflow-hidden">
          <PikaIcon icon={icon} className="size-6 shrink-0" aria-hidden="true" />
        </span>
      </span>
      <span
        className={`grid min-w-0 transition-[grid-template-columns,opacity] ${NAV_MOTION} ${
          compact ? "grid-cols-[0fr] opacity-0" : "grid-cols-[1fr] opacity-100"
        }`}
      >
        <span className="min-w-0 overflow-hidden whitespace-nowrap [text-box:trim-both_cap_alphabetic]">
          {label}
        </span>
      </span>
    </span>
  );
}

/**
 * Coalescing liquid water-droplet swap between ThemeToggle and Download inside Pill 3.
 * Driven by CSS transitions + inline SVG metaball filter for zero JS animation-frame overhead,
 * while respecting `prefers-reduced-motion: reduce`.
 */
export function LiquidActionPair({
  compact,
  downloadHref,
  downloadLabel,
  downloadExternal,
}: {
  compact: boolean;
  downloadHref: string;
  downloadLabel: string;
  downloadExternal: boolean;
}) {
  const gooFilterId = `nav-liquid-goo-${React.useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [swapped, setSwapped] = React.useState(false);
  const [isCoalescing, setIsCoalescing] = React.useState(false);
  const swappedRef = React.useRef(false);
  const timerRef = React.useRef<number | null>(null);

  const triggerSwap = (nextSwapped: boolean) => {
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    if (swappedRef.current === nextSwapped) return;
    swappedRef.current = nextSwapped;
    setSwapped(nextSwapped);
    setIsCoalescing(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setIsCoalescing(false);
    }, 720);
  };

  React.useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  return (
    <div
      data-compact={compact ? "true" : "false"}
      data-swapped={swapped ? "true" : "false"}
      data-coalescing={isCoalescing ? "true" : "false"}
      onMouseLeave={() => triggerSwap(false)}
      className={`modus-nav-pair relative flex h-13.5 shrink-0 items-center gap-1.5 transition-[width] ${NAV_MOTION} ${
        compact ? "w-28.5" : "w-49 max-sm:w-28.5"
      }`}
    >
      {/* Inline SVG metaball filter for liquid droplet coalescence */}
      <svg aria-hidden="true" className="pointer-events-none absolute size-0 overflow-hidden">
        <defs>
          <filter id={gooFilterId} x="-15%" y="-25%" width="130%" height="150%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="4" result="blur" />
            <feColorMatrix
              in="blur"
              mode="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9"
            />
          </filter>
        </defs>
      </svg>

      {/* Layer A: Liquid metaball droplet backgrounds (smooth GPU transform + keyframe squish) */}
      <div
        aria-hidden="true"
        style={{ filter: isCoalescing ? `url(#${gooFilterId})` : "none" }}
        className="pointer-events-none absolute inset-0 flex items-center gap-1.5"
      >
        <div className="modus-nav-drop-theme size-13.5 shrink-0 rounded-full bg-secondary" />
        <div
          className={`modus-nav-drop-github h-13.5 shrink-0 rounded-full bg-primary ${
            compact ? "w-13.5" : "w-34 max-sm:w-13.5"
          }`}
        />
      </div>

      {/* Layer B: Crisp foreground ThemeToggle + Download controls */}
      <div className="modus-nav-fg-theme relative z-10 flex size-13.5 shrink-0 items-center justify-center [&_button]:size-13.5 [&_button]:hover:bg-transparent">
        <ThemeToggle iconClassName="size-6" />
      </div>

      <div
        onMouseEnter={() => triggerSwap(true)}
        className={`modus-nav-fg-github relative z-10 h-13.5 shrink-0 ${
          compact ? "w-13.5" : "w-34 max-sm:w-13.5"
        }`}
      >
        <a
          href={downloadHref}
          aria-label={downloadLabel}
          {...(downloadExternal ? { target: "_blank", rel: "noopener noreferrer" } : undefined)}
          className={`relative z-10 inline-flex w-full items-center justify-center rounded-full bg-transparent text-sm font-medium whitespace-nowrap text-primary-foreground outline-none transition-[padding,gap,height,opacity] hover:text-primary-foreground hover:opacity-90 focus-visible:ring-3 focus-visible:ring-ring/70 ${NAV_MOTION} ${
            compact ? "h-13.5 gap-0 px-0" : "h-13.5 gap-2 px-4 max-sm:gap-0 max-sm:px-0"
          }`}
        >
          <PikaIcon icon={DownloadBarDownIcon} className="size-6 shrink-0" aria-hidden="true" />
          <span
            className={`min-w-0 overflow-hidden whitespace-nowrap transition-[max-width,opacity] [text-box:trim-both_cap_alphabetic] ${NAV_MOTION} ${
              compact ? "max-w-0 opacity-0" : "max-w-20 opacity-100 max-sm:max-w-0 max-sm:opacity-0"
            }`}
          >
            Download
          </span>
        </a>
      </div>
    </div>
  );
}

/**
 * Separated three-part floating macOS frosted-glass navigation bar:
 * 1) Floating Logo pill (left)
 * 2) Floating shadcn NavigationMenu pill (center, md+)
 * 3) Floating Theme + Explore CTA pill (+ mobile menu trigger < md)
 * Scaled cleanly with cohesive tight spacing between pills.
 */
