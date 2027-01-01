import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { ArrowRightIcon, GridDashboard02Icon, LayerThreeIcon } from "@pikaicons/core-free";

import "./landing-animations.css";
import { BrandLogo } from "@/components/shared/brand-logo";
import {
  BackToTopLaunchButton,
  FooterLiquidActionPair,
} from "@/components/marketing/site-footer-client";

import {
  FOOTER_PRODUCTS,
  FooterHeroEchoDoodle,
  FooterWordDoodle,
  PRODUCT_LINKS,
  ProductInlineMicroSvg,
  WORKSPACE_LINKS,
} from "@/components/marketing/footer/footer-doodles";

export { FooterHeroEchoDoodle };

export function SiteFooter() {
  return (
    <footer
      id="site-footer"
      className="relative w-full overflow-hidden border-t border-border bg-background text-foreground [content-visibility:auto] [contain-intrinsic-size:auto_420px]"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-purple/45 to-transparent"
      />
      <div
        aria-hidden="true"
        className="hero-white-gradient pointer-events-none absolute inset-0 rotate-180 opacity-85"
      />
      <div
        aria-hidden="true"
        className="notion-grid-corner pointer-events-none absolute inset-0 opacity-55"
      />

      <div className="site-container relative pt-10 pb-0 sm:pt-12 sm:pb-0">
        <div className="grid gap-10 md:grid-cols-12 md:items-start md:gap-8">
          <div className="flex flex-col items-start md:col-span-5">
            <a
              href="#top"
              aria-label="Threadboard — back to top"
              className="inline-flex min-h-11 items-center rounded-full py-1 transition-colors hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand-purple focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
            >
              <BrandLogo size={40} className="size-10 rounded-full" />
            </a>

            <p className="mt-3 max-w-[21rem] text-balance font-heading text-lg font-semibold tracking-tight text-foreground">
              Capture thoughts <FooterWordDoodle variant="underline">simply</FooterWordDoodle>. Let
              your ideas <FooterWordDoodle variant="loop">expand</FooterWordDoodle>.
            </p>

            <p className="mt-1.5 max-w-[19.5rem] text-pretty text-xs leading-relaxed text-muted-foreground">
              Built for fast daily notes, modular structure, and open-source longevity.
            </p>

            <FooterLiquidActionPair />
          </div>

          <div className="grid grid-cols-1 gap-7 sm:grid-cols-3 sm:gap-8 md:col-span-7">
            <div>
              <h2 className="flex items-center gap-2 border-b border-border/80 pb-2 font-heading text-base font-semibold tracking-tight text-foreground">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-brand-purple-soft text-brand-purple">
                  <PikaIcon icon={LayerThreeIcon} className="size-3.5" aria-hidden="true" />
                </span>
                <span>Other projects</span>
              </h2>
              <nav aria-label="Footer other projects" className="mt-3">
                <ul className="flex flex-col gap-1">
                  {FOOTER_PRODUCTS.map((product) => (
                    <li key={product.name}>
                      <a
                        href={product.href}
                        {...(product.external
                          ? { target: "_blank", rel: "noopener noreferrer" }
                          : undefined)}
                        className="group inline-flex min-h-11 items-center gap-2 rounded-md px-1 py-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand-purple focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none sm:min-h-9"
                      >
                        <ProductInlineMicroSvg slug={product.slug} />
                        <span className="transition-colors group-hover:text-brand-purple">
                          {product.name}
                        </span>
                        {product.external && (
                          <>
                            <PikaIcon
                              icon={ArrowRightIcon}
                              className="size-3 shrink-0 -rotate-45 opacity-55 transition-all group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100 motion-reduce:transition-none"
                              aria-hidden="true"
                            />
                            <span className="sr-only"> (opens in a new tab)</span>
                          </>
                        )}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            </div>

            <div>
              <h2 className="flex items-center gap-2 border-b border-border/80 pb-2 font-heading text-base font-semibold tracking-tight text-foreground">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-brand-purple-soft text-brand-purple">
                  <PikaIcon icon={GridDashboard02Icon} className="size-3.5" aria-hidden="true" />
                </span>
                <span>Workspace</span>
              </h2>
              <nav aria-label="Footer workspace links" className="mt-3">
                <ul className="flex flex-col gap-1">
                  {WORKSPACE_LINKS.map((item) => (
                    <li key={item.href}>
                      <a
                        href={item.href}
                        className="inline-flex min-h-11 items-center rounded-md px-1 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand-purple focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none sm:min-h-9"
                      >
                        {item.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            </div>

            <div>
              <h2 className="flex items-center gap-2 border-b border-border/80 pb-2 font-heading text-base font-semibold tracking-tight text-foreground">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-brand-purple-soft text-brand-purple">
                  <PikaIcon icon={LayerThreeIcon} className="size-3.5" aria-hidden="true" />
                </span>
                <span>Product</span>
              </h2>
              <nav aria-label="Footer product links" className="mt-3">
                <ul className="flex flex-col gap-1">
                  {PRODUCT_LINKS.map((item) => (
                    <li key={item.href}>
                      <a
                        href={item.href}
                        className="inline-flex min-h-11 items-center rounded-md px-1 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand-purple focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none sm:min-h-9"
                      >
                        {item.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            </div>
          </div>
        </div>

        <div className="relative z-10 mt-6 mb-2 flex justify-end">
          <BackToTopLaunchButton />
        </div>

        <FooterHeroEchoDoodle />
      </div>
    </footer>
  );
}
