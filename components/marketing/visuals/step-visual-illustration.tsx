import * as React from "react";

interface StepVisualProps {
  step: "01" | "02" | "03";
}

/**
 * Clean monochrome + purple SVG step vignette matching Notion's crisp visual language.
 */
export function StepVisualIllustration({ step }: StepVisualProps) {
  if (step === "01") {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 220 76"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-18 w-full rounded-lg border border-border/80 bg-surface/60 p-2"
      >
        <rect
          x="14"
          y="10"
          width="192"
          height="56"
          rx="8"
          className="fill-card stroke-border"
          strokeWidth="1.3"
        />
        <rect x="26" y="21" width="32" height="12" rx="4" className="fill-brand-purple-soft" />
        <rect x="32" y="25.5" width="20" height="3" rx="1.5" className="fill-brand-purple" />
        <path
          d="M26 42 H132 M26 51 H98"
          className="stroke-foreground/75"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <rect
          x="104"
          y="46"
          width="2"
          height="10"
          rx="1"
          className="animate-pulse fill-brand-purple motion-reduce:animate-none"
        />
      </svg>
    );
  }

  if (step === "02") {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 220 76"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-18 w-full rounded-lg border border-border/80 bg-surface/60 p-2"
      >
        <g className="transition-transform duration-200 group-hover/step:-translate-y-0.5 motion-reduce:transition-none">
          <rect
            x="14"
            y="10"
            width="192"
            height="24"
            rx="6"
            className="fill-card stroke-border"
            strokeWidth="1.3"
          />
          <rect x="24" y="17" width="10" height="10" rx="3" className="fill-brand-purple" />
          <path
            d="M26.5 22 L28.5 24 L32 20"
            className="stroke-brand-purple-foreground"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M42 22 H118"
            className="stroke-foreground/80"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </g>
        <rect
          x="14"
          y="42"
          width="192"
          height="24"
          rx="6"
          className="fill-card stroke-border"
          strokeWidth="1.3"
        />
        <rect
          x="24"
          y="49"
          width="10"
          height="10"
          rx="3"
          className="stroke-border"
          strokeWidth="1.4"
        />
        <path
          d="M42 54 H146"
          className="stroke-muted-foreground/55"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 220 76"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="h-18 w-full rounded-lg border border-border/80 bg-surface/60 p-2"
    >
      <rect
        x="18"
        y="12"
        width="64"
        height="24"
        rx="6"
        className="fill-card stroke-foreground/75"
        strokeWidth="1.3"
      />
      <path
        d="M30 24 H70"
        className="stroke-foreground/75"
        strokeWidth="2.4"
        strokeLinecap="round"
      />

      <rect
        x="132"
        y="40"
        width="70"
        height="24"
        rx="6"
        className="fill-brand-purple-soft stroke-brand-purple"
        strokeWidth="1.3"
      />
      <path
        d="M144 52 H190"
        className="stroke-brand-purple"
        strokeWidth="2.4"
        strokeLinecap="round"
      />

      <path
        d="M82 24 C112 24, 102 52, 132 52"
        className="stroke-brand-purple"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle cx="132" cy="52" r="2.5" className="fill-brand-purple" />
    </svg>
  );
}
