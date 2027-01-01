import * as React from "react";

interface HeroWordDoodleProps {
  variant: "plain" | "infinite";
  children: React.ReactNode;
}

/**
 * Notion-inspired SVG doodle highlights for key hero words:
 * rendered immediately in SSR HTML without delaying LCP text paint.
 */
export function HeroWordDoodle({ variant, children }: HeroWordDoodleProps) {
  if (variant === "plain") {
    return (
      <span className="group/doodle relative inline-block text-brand-purple">
        <span className="relative z-10">{children}</span>

        <svg
          aria-hidden="true"
          viewBox="0 0 140 16"
          preserveAspectRatio="none"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="pointer-events-none absolute -bottom-[0.06em] left-0 h-[0.18em] w-full overflow-visible"
        >
          <path
            d="M2 7 C38 2, 98 3, 138 6.5"
            pathLength={1}
            className="modus-doodle-draw stroke-brand-purple"
            strokeWidth="2.8"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d="M14 13 C50 9.5, 92 10, 126 12.5"
            pathLength={1}
            className="modus-doodle-draw stroke-brand-purple/55"
            strokeWidth="1.8"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="modus-anim-sparkle pointer-events-none absolute -top-[0.22em] -right-[0.24em] size-[0.3em]"
        >
          <path
            d="M12 2 C12.6 8.2, 15.8 11.4, 22 12 C15.8 12.6, 12.6 15.8, 12 22 C11.4 15.8, 8.2 12.6, 2 12 C8.2 11.4, 11.4 8.2, 12 2 Z"
            className="fill-brand-purple/80"
          />
        </svg>
      </span>
    );
  }

  return (
    <span className="group/doodle relative inline-block text-brand-purple">
      <span className="relative z-10">{children}</span>

      <svg
        aria-hidden="true"
        viewBox="0 0 200 72"
        preserveAspectRatio="none"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="pointer-events-none absolute -inset-x-[0.14em] -inset-y-[0.02em] h-[calc(100%+0.04em)] w-[calc(100%+0.28em)] overflow-visible"
      >
        <path
          d="M18 16 C72 5, 162 7, 188 28 C202 44, 174 63, 102 65 C34 67, 4 53, 8 34 C12 20, 42 14, 74 13"
          pathLength={1}
          className="modus-doodle-draw stroke-brand-purple/75"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </span>
  );
}

/**
 * Calm hand-drawn purple ink doodle highlights for CTA keywords ("sketches" loop & "calm" underline).
 */
export function CtaUnderlineWord({
  variant = "underline",
  children,
}: {
  variant?: "underline" | "loop";
  children: React.ReactNode;
}) {
  if (variant === "loop") {
    return (
      <span className="group/doodle relative me-[0.14em] inline-block text-brand-purple">
        <span className="relative z-10">{children}</span>
        <svg
          aria-hidden="true"
          viewBox="0 0 160 56"
          preserveAspectRatio="none"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="pointer-events-none absolute -inset-x-[0.14em] -inset-y-[0.06em] h-[calc(100%+0.12em)] w-[calc(100%+0.28em)] overflow-visible"
        >
          <path
            d="M16 14 C62 4, 132 6, 150 22 C160 35, 138 50, 82 52 C28 53, 4 42, 8 27 C12 16, 36 11, 64 11"
            pathLength={1}
            className="modus-doodle-draw stroke-brand-purple/90 forced-colors:stroke-current"
            strokeWidth="2.1"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </span>
    );
  }

  return (
    <span className="group/doodle relative inline-block text-brand-purple">
      <span className="relative z-10">{children}</span>
      <svg
        aria-hidden="true"
        viewBox="0 0 120 14"
        preserveAspectRatio="none"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="pointer-events-none absolute -bottom-[0.06em] left-0 h-[0.2em] w-full overflow-visible"
      >
        <path
          d="M2 7 C36 2.5, 84 3, 118 6.5"
          pathLength={1}
          className="modus-doodle-draw stroke-brand-purple forced-colors:stroke-current"
          strokeWidth="2.2"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d="M14 12 C44 9.5, 78 9.5, 108 11.5"
          pathLength={1}
          className="modus-doodle-draw stroke-brand-purple/65 forced-colors:stroke-current"
          strokeWidth="1.55"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </span>
  );
}

/**
 * Monochrome + brand-purple editorial SVG illustration for Vault Onboarding:
 * depicts a local folder holding crisp .md sheets, a floating draggable Notion block
 * card with drag-grip dots, and a site-managed .threadboard/config.json sync loop.
 */
export function VaultOnboardingIllustration() {
  return (
    <div
      aria-hidden="true"
      className="group relative w-full overflow-hidden rounded-lg border border-border bg-surface/65 px-2.5 pt-2.5 pb-2 select-none"
    >
      <svg
        viewBox="0 0 380 168"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="mx-auto block h-24 w-full max-w-[17rem] sm:h-28"
      >
        <line
          x1="20"
          y1="146"
          x2="360"
          y2="146"
          className="stroke-border"
          strokeWidth="1.4"
          strokeLinecap="round"
        />

        <path
          d="M174 88 C208 48, 226 68, 244 82"
          className="modus-anim-dash stroke-brand-purple/65"
          strokeWidth="1.6"
          strokeDasharray="4 4"
          strokeLinecap="round"
        />

        <path
          d="M180 116 C214 118, 224 114, 246 112"
          className="modus-anim-dash stroke-foreground/45"
          style={{ animationDuration: "3s" }}
          strokeWidth="1.45"
          strokeDasharray="3.5 3.5"
          strokeLinecap="round"
        />

        <g>
          <path
            d="M42 62 C42 56, 46 52, 52 52 H88 L98 62 H166 C172 62, 176 66, 176 72 V136 C176 142, 172 146, 166 146 H52 C46 146, 42 142, 42 136 Z"
            className="fill-card stroke-foreground/85"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />

          <g className="modus-anim-float-gentle">
            <rect
              x="58"
              y="32"
              width="72"
              height="68"
              rx="6"
              transform="rotate(-4 58 32)"
              className="fill-surface stroke-foreground/75"
              strokeWidth="1.4"
            />
            <path
              d="M68 48 L112 45 M69 58 L104 55"
              className="stroke-muted-foreground/65"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </g>

          <g
            className="modus-anim-float"
            style={{ animationDelay: "0.4s", animationDuration: "4.2s" }}
          >
            <rect
              x="86"
              y="24"
              width="78"
              height="74"
              rx="7"
              transform="rotate(3 86 24)"
              className="fill-card stroke-foreground/85"
              strokeWidth="1.55"
            />
            <rect
              x="96"
              y="34"
              width="24"
              height="11"
              rx="3.5"
              className="fill-brand-purple-soft stroke-brand-purple/45"
              strokeWidth="1"
            />
            <rect x="101" y="38.2" width="14" height="2.6" rx="1.3" className="fill-brand-purple" />
            <path
              d="M96 54 H150 M96 63 H138"
              className="stroke-foreground/70"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <rect x="96" y="71" width="8" height="8" rx="2" className="fill-brand-purple" />
            <path
              d="M110 75 H146"
              className="stroke-muted-foreground/70"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </g>

          <path
            d="M36 80 C36 74, 40 70, 46 70 H172 C178 70, 182 74, 182 80 L176 138 C175 143, 171 146, 166 146 H52 C47 146, 43 143, 42 138 Z"
            className="fill-card stroke-foreground/85"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <rect
            x="52"
            y="84"
            width="40"
            height="7"
            rx="3.5"
            className="fill-brand-purple-soft stroke-brand-purple/50"
            strokeWidth="1"
          />
          <path
            d="M52 103 H138 M52 113 H116"
            className="stroke-muted-foreground/45"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <text x="52" y="133" className="fill-muted-foreground font-mono text-[9.5px]">
            Threadboard-Vault/
          </text>
        </g>

        <g
          className="modus-anim-float-gentle"
          style={{ animationDelay: "0.6s", animationDuration: "4.8s" }}
        >
          <rect
            x="236"
            y="54"
            width="124"
            height="68"
            rx="10"
            className="fill-card stroke-foreground/85"
            strokeWidth="1.5"
          />
          <circle cx="249" cy="75" r="1.4" className="fill-brand-purple" />
          <circle cx="254" cy="75" r="1.4" className="fill-brand-purple" />
          <circle cx="249" cy="81" r="1.4" className="fill-brand-purple" />
          <circle cx="254" cy="81" r="1.4" className="fill-brand-purple" />
          <circle cx="249" cy="87" r="1.4" className="fill-brand-purple" />
          <circle cx="254" cy="87" r="1.4" className="fill-brand-purple" />

          <rect x="264" y="72" width="12" height="12" rx="3.2" className="fill-brand-purple" />
          <path
            d="M266.8 78 L269 80.2 L273.2 75.5"
            className="stroke-brand-purple-foreground"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M282 78 H344 M264 96 H334 M264 106 H314"
            className="stroke-foreground/75"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </g>

        <path
          d="M204 28 V36 M200 32 H208"
          className="stroke-brand-purple"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <circle cx="218" cy="70" r="2.2" className="fill-brand-purple/70" />
        <path
          d="M26 42 V48 M23 45 H29"
          className="stroke-foreground/55"
          strokeWidth="1.35"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
