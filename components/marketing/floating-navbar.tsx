"use client";

import * as React from "react";
import Link from "next/link";
import { PikaIcon } from "@pikaicons/react";
import {
  BulbOnIcon,
  BurgerMenuThreeIcon,
  File02Icon,
  GridDashboard02Icon,
  PaintBrushIcon,
  QuestionMarkCircleIcon,
} from "@pikaicons/core-free";

import { useAutoDownload } from "@/components/marketing/download-button";

import { BrandLogo } from "@/components/shared/brand-logo";
import { Button } from "@/components/ui/button";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
} from "@/components/ui/navigation-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import dynamic from "next/dynamic";

const WebGlLiquidGlass = dynamic(
  () => import("@/components/marketing/webgl-liquid-glass").then((mod) => mod.WebGlLiquidGlass),
  { ssr: false },
);

/**
 * Keep action hit areas stationary; a local WebGL layer animates between the fixed capsule
 * fills while the button icons and labels stay above it.
 */
import { LiquidActionPair, NAV_MOTION, NavLabel } from "@/components/marketing/navbar/navbar-parts";

export function FloatingNavbar() {
  const navRef = React.useRef<HTMLDivElement>(null);
  const [compact, setCompact] = React.useState(false);

  // Scrolling down past a small threshold collapses the bar to icons;
  // scrolling up (or returning near the top) expands the labels again.
  // Hysteresis + rAF throttling keeps scroll ticks off the main thread.
  React.useEffect(() => {
    let lastY = window.scrollY;
    let currentCompact = false;
    let rafId = 0;

    const update = () => {
      rafId = 0;
      const y = window.scrollY;
      let nextCompact = currentCompact;
      if (y <= 8) {
        nextCompact = false;
      } else if (y > lastY + 6 && y > 140) {
        nextCompact = true;
      } else if (y < lastY - 6) {
        nextCompact = false;
      }
      lastY = y;
      if (nextCompact !== currentCompact) {
        currentCompact = nextCompact;
        setCompact(nextCompact);
      }
    };

    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(update);
    };

    if (lastY > 140) {
      rafId = window.requestAnimationFrame(update);
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const { resolved } = useAutoDownload();
  const downloadExternal = !resolved.isDirectAsset;

  return (
    <header className="pointer-events-none fixed inset-x-0 top-3.5 z-40 px-4 sm:top-5 sm:px-6">
      <div
        ref={navRef}
        data-liquid-glass-nav
        className="relative mx-auto flex w-fit max-w-full items-center justify-center gap-12 sm:gap-10 lg:gap-4"
      >
        <React.Suspense fallback={null}>
          <WebGlLiquidGlass containerRef={navRef} mode="surfaces" />
        </React.Suspense>

        {/* 1. Floating Logo Capsule */}
        <div className="pointer-events-auto relative z-20 shrink-0">
          <a
            href="#top"
            data-liquid-glass-surface
            aria-label="Threadboard — back to top"
            className="macos-glass flex items-center rounded-full p-2 text-foreground transition-colors hover:bg-card/45 focus-visible:ring-3 focus-visible:ring-ring/70 focus-visible:outline-none"
          >
            <BrandLogo size={42} priority className="size-10.5 rounded-full" />
          </a>
        </div>

        {/* 2. Scaled Floating Center NavigationMenu Capsule */}
        <div
          data-liquid-glass-surface
          className="macos-glass pointer-events-auto relative z-20 hidden items-center rounded-full p-0.5 lg:flex"
        >
          <NavigationMenu align="center">
            <NavigationMenuList className="gap-1">
              <NavigationMenuItem>
                <NavigationMenuTrigger
                  aria-label="Workspace"
                  className={`h-13.5 rounded-full bg-transparent py-0 text-sm font-medium text-foreground/90 transition-[padding] hover:bg-foreground/8 data-open:bg-foreground/8 data-popup-open:bg-foreground/8 focus-visible:ring-ring/70 [&>svg:last-of-type]:transition-[max-width,opacity,margin] [&>svg:last-of-type]:duration-450 [&>svg:last-of-type]:ease-[cubic-bezier(0.22,1,0.36,1)] [&>svg:last-of-type]:motion-reduce:transition-none ${NAV_MOTION} ${
                    compact
                      ? "px-3.75 [&>svg:last-of-type]:ml-0 [&>svg:last-of-type]:max-w-0 [&>svg:last-of-type]:opacity-0"
                      : "px-3.5 [&>svg:last-of-type]:ml-1 [&>svg:last-of-type]:max-w-4 [&>svg:last-of-type]:opacity-100"
                  }`}
                >
                  <NavLabel compact={compact} icon={GridDashboard02Icon} label="Workspace" />
                </NavigationMenuTrigger>
                <NavigationMenuContent className="w-72 p-1.5">
                  <div className="grid gap-1">
                    <NavigationMenuLink href="#how-it-works" className="items-start gap-2.5 p-2.5">
                      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-brand-purple-soft text-brand-purple">
                        <PikaIcon icon={File02Icon} className="size-4" aria-hidden="true" />
                      </span>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-sm font-medium text-foreground">Live editor</span>
                        <span className="text-xs text-muted-foreground">
                          Try blocks, banners, emojis &amp; .md
                        </span>
                      </div>
                    </NavigationMenuLink>
                    <NavigationMenuLink href="#capabilities" className="items-start gap-2.5 p-2.5">
                      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-brand-purple-soft text-brand-purple">
                        <PikaIcon
                          icon={GridDashboard02Icon}
                          className="size-4"
                          aria-hidden="true"
                        />
                      </span>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-sm font-medium text-foreground">Features</span>
                        <span className="text-xs text-muted-foreground">
                          Databases, charts, canvas &amp; sync
                        </span>
                      </div>
                    </NavigationMenuLink>
                    <NavigationMenuLink href="#use-cases" className="items-start gap-2.5 p-2.5">
                      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-brand-purple-soft text-brand-purple">
                        <PikaIcon icon={PaintBrushIcon} className="size-4" aria-hidden="true" />
                      </span>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-sm font-medium text-foreground">Use cases</span>
                        <span className="text-xs text-muted-foreground">
                          Study, writing, families &amp; routines
                        </span>
                      </div>
                    </NavigationMenuLink>
                  </div>
                </NavigationMenuContent>
              </NavigationMenuItem>

              <NavigationMenuItem>
                <NavigationMenuLink
                  href="#capabilities"
                  className={`h-13.5 gap-0 rounded-full py-0 text-sm font-medium text-foreground/80 transition-[padding] hover:bg-foreground/8 hover:text-foreground focus-visible:ring-ring/70 ${NAV_MOTION} ${
                    compact ? "px-3.75" : "px-3.5"
                  }`}
                >
                  <NavLabel compact={compact} icon={BulbOnIcon} label="Features" />
                </NavigationMenuLink>
              </NavigationMenuItem>

              <NavigationMenuItem>
                <NavigationMenuLink
                  href="#use-cases"
                  className={`h-13.5 gap-0 rounded-full py-0 text-sm font-medium text-foreground/80 transition-[padding] hover:bg-foreground/8 hover:text-foreground focus-visible:ring-ring/70 ${NAV_MOTION} ${
                    compact ? "px-3.75" : "px-3.5"
                  }`}
                >
                  <NavLabel compact={compact} icon={PaintBrushIcon} label="Use cases" />
                </NavigationMenuLink>
              </NavigationMenuItem>

              <NavigationMenuItem>
                <NavigationMenuLink
                  href="#faq"
                  className={`h-13.5 gap-0 rounded-full py-0 text-sm font-medium text-foreground/80 transition-[padding] hover:bg-foreground/8 hover:text-foreground focus-visible:ring-ring/70 ${NAV_MOTION} ${
                    compact ? "px-3.75" : "px-3.5"
                  }`}
                >
                  <NavLabel compact={compact} icon={QuestionMarkCircleIcon} label="FAQ" />
                </NavigationMenuLink>
              </NavigationMenuItem>

              <NavigationMenuItem>
                <NavigationMenuLink
                  render={<Link href="/docs" aria-label="Documentation" />}
                  className={`h-13.5 gap-0 rounded-full py-0 text-sm font-medium text-foreground/80 transition-[padding] hover:bg-foreground/8 hover:text-foreground focus-visible:ring-ring/70 ${NAV_MOTION} ${
                    compact ? "px-3.75" : "px-3.5"
                  }`}
                >
                  <NavLabel compact={compact} icon={File02Icon} label="Docs" />
                </NavigationMenuLink>
              </NavigationMenuItem>
            </NavigationMenuList>
          </NavigationMenu>
        </div>

        {/* 3. Scaled Floating Utility, CTA & Mobile Menu Capsule */}
        <div
          data-liquid-glass-surface
          className="macos-glass pointer-events-auto relative z-20 flex shrink-0 items-center gap-1.5 rounded-full p-0.5"
        >
          <LiquidActionPair
            compact={compact}
            downloadHref={resolved.href}
            downloadLabel={resolved.label}
            downloadExternal={downloadExternal}
          />

          {/* Mobile/tablet section menu: the center pill only fits at lg (1024px) and up,
              where its expanded labels would otherwise clip — so below that, navigation
              lives here. On mobile (<md) the logo is icon-only, which also keeps the
              expanded bar narrow enough to fit small phones with the Download action visible. */}
          <div className="lg:hidden">
            <Popover>
              <PopoverTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Open section menu"
                    className="size-11 rounded-full text-foreground/85 hover:bg-foreground/8 focus-visible:ring-ring/70"
                  />
                }
              >
                <PikaIcon icon={BurgerMenuThreeIcon} className="size-5" aria-hidden="true" />
              </PopoverTrigger>
              <PopoverContent
                align="end"
                sideOffset={10}
                className="macos-glass w-52 rounded-2xl p-2"
              >
                <nav aria-label="Mobile section navigation" className="grid gap-1">
                  <a
                    href="#how-it-works"
                    className="rounded-xl px-3 py-3 text-sm font-medium text-foreground hover:bg-foreground/8 focus-visible:ring-3 focus-visible:ring-ring/70 focus-visible:outline-none"
                  >
                    Live editor
                  </a>
                  <a
                    href="#capabilities"
                    className="rounded-xl px-3 py-3 text-sm font-medium text-foreground hover:bg-foreground/8 focus-visible:ring-3 focus-visible:ring-ring/70 focus-visible:outline-none"
                  >
                    Features
                  </a>
                  <a
                    href="#use-cases"
                    className="rounded-xl px-3 py-3 text-sm font-medium text-foreground hover:bg-foreground/8 focus-visible:ring-3 focus-visible:ring-ring/70 focus-visible:outline-none"
                  >
                    Use cases
                  </a>
                  <a
                    href="#faq"
                    className="rounded-xl px-3 py-3 text-sm font-medium text-foreground hover:bg-foreground/8 focus-visible:ring-3 focus-visible:ring-ring/70 focus-visible:outline-none"
                  >
                    FAQ
                  </a>
                  <Link
                    href="/docs"
                    className="rounded-xl px-3 py-3 text-sm font-medium text-foreground hover:bg-foreground/8 focus-visible:ring-3 focus-visible:ring-ring/70 focus-visible:outline-none"
                  >
                    Help &amp; Docs
                  </Link>
                  <a
                    href={resolved.href}
                    {...(downloadExternal
                      ? { target: "_blank", rel: "noopener noreferrer" }
                      : undefined)}
                    className="rounded-xl bg-brand-purple-soft px-3 py-3 text-sm font-medium text-brand-purple hover:bg-brand-purple/20 focus-visible:ring-3 focus-visible:ring-ring/70 focus-visible:outline-none"
                  >
                    {resolved.label}
                  </a>
                </nav>
              </PopoverContent>
            </Popover>
          </div>
        </div>
      </div>
    </header>
  );
}
