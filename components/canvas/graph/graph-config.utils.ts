export type ColorMode = "folder" | "type" | "hubs";
export type GravityMode = "compact" | "balanced" | "airy";
export type ClickBehavior = "explore" | "open";

export interface NodeSwatch {
  core: string;
  glow: string;
  ring: string;
}

export interface RippleEffect {
  x: number;
  y: number;
  color: string;
  startedAt: number;
}

/* Harmonious jewel-tone constellation palette calibrated for both light & dark matte surfaces */
export const FOLDER_PALETTE_LIGHT: readonly NodeSwatch[] = [
  { core: "#7c3aed", glow: "rgba(124,58,237,0.22)", ring: "rgba(124,58,237,0.45)" }, // Violet
  { core: "#0284c7", glow: "rgba(2,132,199,0.22)", ring: "rgba(2,132,199,0.45)" }, // Sky
  { core: "#059669", glow: "rgba(5,150,105,0.22)", ring: "rgba(5,150,105,0.45)" }, // Emerald
  { core: "#d97706", glow: "rgba(217,119,6,0.22)", ring: "rgba(217,119,6,0.45)" }, // Amber
  { core: "#e11d48", glow: "rgba(225,29,72,0.22)", ring: "rgba(225,29,72,0.45)" }, // Rose
  { core: "#0d9488", glow: "rgba(13,148,136,0.22)", ring: "rgba(13,148,136,0.45)" }, // Teal
  { core: "#4f46e5", glow: "rgba(79,70,229,0.22)", ring: "rgba(79,70,229,0.45)" }, // Indigo
  { core: "#c026d3", glow: "rgba(192,38,211,0.22)", ring: "rgba(192,38,211,0.45)" }, // Fuchsia
  { core: "#ea580c", glow: "rgba(234,88,12,0.22)", ring: "rgba(234,88,12,0.45)" }, // Coral
  { core: "#0891b2", glow: "rgba(8,145,178,0.22)", ring: "rgba(8,145,178,0.45)" }, // Cyan
];

export const FOLDER_PALETTE_DARK: readonly NodeSwatch[] = [
  { core: "#a78bfa", glow: "rgba(167,139,250,0.34)", ring: "rgba(196,181,253,0.65)" }, // Violet
  { core: "#38bdf8", glow: "rgba(56,189,248,0.34)", ring: "rgba(125,211,252,0.65)" }, // Sky
  { core: "#34d399", glow: "rgba(52,211,153,0.34)", ring: "rgba(110,231,183,0.65)" }, // Emerald
  { core: "#fbbf24", glow: "rgba(251,191,36,0.34)", ring: "rgba(253,224,71,0.65)" }, // Amber
  { core: "#fb7185", glow: "rgba(251,113,133,0.34)", ring: "rgba(253,164,175,0.65)" }, // Rose
  { core: "#2dd4bf", glow: "rgba(45,212,191,0.34)", ring: "rgba(94,234,212,0.65)" }, // Teal
  { core: "#818cf8", glow: "rgba(129,140,248,0.34)", ring: "rgba(165,180,252,0.65)" }, // Indigo
  { core: "#e879f9", glow: "rgba(232,121,249,0.34)", ring: "rgba(240,171,252,0.65)" }, // Fuchsia
  { core: "#fb923c", glow: "rgba(251,146,60,0.34)", ring: "rgba(253,186,116,0.65)" }, // Coral
  { core: "#22d3ee", glow: "rgba(34,211,238,0.34)", ring: "rgba(103,232,249,0.65)" }, // Cyan
];

export const HUB_HEAT_LIGHT: readonly NodeSwatch[] = [
  { core: "#0d9488", glow: "rgba(13,148,136,0.18)", ring: "rgba(13,148,136,0.4)" },
  { core: "#0284c7", glow: "rgba(2,132,199,0.22)", ring: "rgba(2,132,199,0.45)" },
  { core: "#7c3aed", glow: "rgba(124,58,237,0.24)", ring: "rgba(124,58,237,0.5)" },
  { core: "#d97706", glow: "rgba(217,119,6,0.26)", ring: "rgba(217,119,6,0.52)" },
  { core: "#e11d48", glow: "rgba(225,29,72,0.28)", ring: "rgba(225,29,72,0.56)" },
];

export const HUB_HEAT_DARK: readonly NodeSwatch[] = [
  { core: "#2dd4bf", glow: "rgba(45,212,191,0.28)", ring: "rgba(94,234,212,0.55)" },
  { core: "#38bdf8", glow: "rgba(56,189,248,0.32)", ring: "rgba(125,211,252,0.6)" },
  { core: "#a78bfa", glow: "rgba(167,139,250,0.36)", ring: "rgba(196,181,253,0.65)" },
  { core: "#fbbf24", glow: "rgba(251,191,36,0.38)", ring: "rgba(253,224,71,0.68)" },
  { core: "#fb7185", glow: "rgba(251,113,133,0.42)", ring: "rgba(253,164,175,0.72)" },
];

export const GRAVITY_STRENGTH: Record<GravityMode, number> = {
  compact: -85,
  balanced: -175,
  airy: -310,
};

export function hashFolderIndex(folder: string, length: number): number {
  if (!folder) return 0;
  let hash = 2166136261;
  for (let i = 0; i < folder.length; i++) {
    hash ^= folder.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % length;
}

export function subscribeReducedMotion(cb: () => void) {
  if (typeof window === "undefined") return () => {};
  const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
  mql.addEventListener("change", cb);
  return () => mql.removeEventListener("change", cb);
}

/**
 * Playful, colorful, interactive knowledge constellation powered by `react-force-graph-2d`.
 * Pairs a calm 44px Notes-ecosystem top bar with vibrant folder clusters, flowing link
 * pulses, ripple interactions, physics controls, and a fly-to neighborhood explorer card.
 */
