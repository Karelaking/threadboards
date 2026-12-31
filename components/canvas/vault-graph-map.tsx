"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { useTheme } from "next-themes";
import type { ForceGraphMethods } from "react-force-graph-2d";
import { PikaIcon } from "@pikaicons/react";
import {
  ExternalLinkSquareIcon,
  EyeOnIcon,
  File02Icon,
  LayerThreeIcon,
  MapIcon,
  MinusIcon,
  MultipleCrossCancelIcon,
  PauseCircleIcon,
  PlayCircleIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  SparkleAi01Icon,
  StarIcon,
  ThreeDotsMenuHorizontalIcon,
} from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { buildVaultGraph, type VaultGraphLink, type VaultGraphNode } from "@/lib/modus-graph";
import { getAbsoluteVaultPath, type VaultFileRecord } from "@/lib/modus-vault";
import {
  graphLayoutBarnesHut,
  isComputeNativeAvailable,
} from "@/lib/modus-compute-native";
import {
  isVaultIndexNativeAvailable,
  vaultIndexGraphBinary,
  type VaultGraphSnapshot,
} from "@/lib/vault-index-native";
import { cn } from "cn";

const ForceGraph2D = dynamic(() => import("react-force-graph-2d"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-[26rem] items-center justify-center bg-background">
      <div className="h-44 w-44 animate-pulse rounded-full bg-surface/70" />
    </div>
  ),
});

interface VaultGraphMapProps {
  vaultName: string;
  files: VaultFileRecord[];
  activeNotePath: string | null;
  onOpenFile: (path: string) => void;
  onNewPage: () => void;
  onNewCanvas: () => void;
}

type ColorMode = "folder" | "type" | "hubs";
type GravityMode = "compact" | "balanced" | "airy";
type ClickBehavior = "explore" | "open";

interface NodeSwatch {
  core: string;
  glow: string;
  ring: string;
}

interface RippleEffect {
  x: number;
  y: number;
  color: string;
  startedAt: number;
}

/* Harmonious jewel-tone constellation palette calibrated for both light & dark matte surfaces */
const FOLDER_PALETTE_LIGHT: readonly NodeSwatch[] = [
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

const FOLDER_PALETTE_DARK: readonly NodeSwatch[] = [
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

const HUB_HEAT_LIGHT: readonly NodeSwatch[] = [
  { core: "#0d9488", glow: "rgba(13,148,136,0.18)", ring: "rgba(13,148,136,0.4)" },
  { core: "#0284c7", glow: "rgba(2,132,199,0.22)", ring: "rgba(2,132,199,0.45)" },
  { core: "#7c3aed", glow: "rgba(124,58,237,0.24)", ring: "rgba(124,58,237,0.5)" },
  { core: "#d97706", glow: "rgba(217,119,6,0.26)", ring: "rgba(217,119,6,0.52)" },
  { core: "#e11d48", glow: "rgba(225,29,72,0.28)", ring: "rgba(225,29,72,0.56)" },
];

const HUB_HEAT_DARK: readonly NodeSwatch[] = [
  { core: "#2dd4bf", glow: "rgba(45,212,191,0.28)", ring: "rgba(94,234,212,0.55)" },
  { core: "#38bdf8", glow: "rgba(56,189,248,0.32)", ring: "rgba(125,211,252,0.6)" },
  { core: "#a78bfa", glow: "rgba(167,139,250,0.36)", ring: "rgba(196,181,253,0.65)" },
  { core: "#fbbf24", glow: "rgba(251,191,36,0.38)", ring: "rgba(253,224,71,0.68)" },
  { core: "#fb7185", glow: "rgba(251,113,133,0.42)", ring: "rgba(253,164,175,0.72)" },
];

const GRAVITY_STRENGTH: Record<GravityMode, number> = {
  compact: -85,
  balanced: -175,
  airy: -310,
};

function hashFolderIndex(folder: string, length: number): number {
  if (!folder) return 0;
  let hash = 2166136261;
  for (let i = 0; i < folder.length; i++) {
    hash ^= folder.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % length;
}

function subscribeReducedMotion(cb: () => void) {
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
export function VaultGraphMap({
  vaultName,
  files,
  activeNotePath,
  onOpenFile,
  onNewPage,
  onNewCanvas,
}: VaultGraphMapProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const prefersReducedMotion = React.useSyncExternalStore(
    subscribeReducedMotion,
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );

  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const graphRef = React.useRef<ForceGraphMethods | undefined>(undefined);
  const ripplesRef = React.useRef<RippleEffect[]>([]);
  const lastClickRef = React.useRef<{ id: string; time: number }>({ id: "", time: 0 });
  const nodePositionsRef = React.useRef<Map<string, { x: number; y: number }>>(new Map());

  const [dimensions, setDimensions] = React.useState<{ width: number; height: number }>({
    width: 800,
    height: 520,
  });
  const [searchQuery, setSearchQuery] = React.useState("");
  const [kindFilter, setKindFilter] = React.useState<"all" | "note" | "canvas">("all");
  const [activeFolderFilter, setActiveFolderFilter] = React.useState<string | null>(null);
  const [colorMode, setColorMode] = React.useState<ColorMode>("folder");
  const [gravityMode, setGravityMode] = React.useState<GravityMode>("balanced");
  const [clickBehavior, setClickBehavior] = React.useState<ClickBehavior>("explore");
  const [physicsPaused, setPhysicsPaused] = React.useState(false);
  const [showLabels, setShowLabels] = React.useState(true);
  const [showParticles, setShowParticles] = React.useState(true);
  const [hoveredNodeId, setHoveredNodeId] = React.useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = React.useState<string | null>(null);
  const [nodeIndexOpen, setNodeIndexOpen] = React.useState(false);
  const [shuffleSeed, setShuffleSeed] = React.useState(0);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [newMenuOpen, setNewMenuOpen] = React.useState(false);
  const [statusAnnouncement, setStatusAnnouncement] = React.useState("");
  const [uiColors, setUiColors] = React.useState({
    foreground: "#18181b",
    muted: "#71717a",
    cardBg: "#ffffff",
    faintLink: "rgba(15,23,42,0.06)",
    baseLink: "rgba(15,23,42,0.18)",
    fontFamily: "system-ui, sans-serif",
  });

  React.useEffect(() => {
    const el = containerRef.current ?? document.documentElement;
    const styles = getComputedStyle(el);
    const readVar = (name: string, fallback: string) =>
      styles.getPropertyValue(name).trim() || fallback;
    setUiColors({
      foreground: readVar("--foreground", isDark ? "#f4f4f5" : "#18181b"),
      muted: readVar("--muted-foreground", isDark ? "#a1a1aa" : "#52525b"),
      cardBg: readVar("--card", isDark ? "#232323" : "#ffffff"),
      faintLink: isDark ? "rgba(255,255,255,0.05)" : "rgba(15,23,42,0.05)",
      baseLink: isDark ? "rgba(255,255,255,0.2)" : "rgba(15,23,42,0.18)",
      fontFamily: styles.fontFamily || "system-ui, sans-serif",
    });
  }, [isDark]);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const width = Math.max(300, Math.floor(entry.contentRect.width));
        const height = Math.max(320, Math.floor(entry.contentRect.height));
        setDimensions((prev) =>
          prev.width === width && prev.height === height ? prev : { width, height },
        );
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const [nativeGraph, setNativeGraph] = React.useState<VaultGraphSnapshot | null>(null);
  const [nativePositions, setNativePositions] = React.useState<Map<
    string,
    { x: number; y: number }
  > | null>(null);

  React.useEffect(() => {
    if (!isVaultIndexNativeAvailable()) return;
    const absPath = getAbsoluteVaultPath();
    if (!absPath) return;
    let cancelled = false;
    void vaultIndexGraphBinary(absPath)
      .then((snapshot) => {
        if (!cancelled && snapshot.nodes.length > 0) {
          setNativeGraph(snapshot);
        }
      })
      .catch(() => {
        // Fallback silently to in-memory JS graph builder.
      });
    return () => {
      cancelled = true;
    };
  }, [files.length]);

  const rawGraph = React.useMemo(() => {
    const base = buildVaultGraph(files);
    if (!nativeGraph || nativeGraph.links.length === 0) return base;
    const nodeMap = new Map(base.nodes.map((node) => [node.id, { ...node }]));
    const edgeKeys = new Set(base.links.map((link) => `${link.source}\0${link.target}`));
    const mergedLinks = base.links.slice();
    let changed = false;
    for (const edge of nativeGraph.links) {
      const key = `${edge.source}\0${edge.target}`;
      if (edgeKeys.has(key)) continue;
      const src = nodeMap.get(edge.source);
      const tgt = nodeMap.get(edge.target);
      if (!src || !tgt) continue;
      edgeKeys.add(key);
      src.degree += 1;
      tgt.degree += 1;
      mergedLinks.push({
        source: edge.source,
        target: edge.target,
        kind: src.kind === "canvas" ? "canvas" : "wiki",
      });
      changed = true;
    }
    if (!changed) return base;
    for (const node of nodeMap.values()) {
      node.val = Math.max(1.4, Math.min(9, 1.4 + node.degree * 0.7));
    }
    return {
      nodes: Array.from(nodeMap.values()),
      links: mergedLinks,
    };
  }, [files, nativeGraph]);

  // Pre-settle larger vaults in Rust using Barnes-Hut so ForceGraph2D opens smoothly
  React.useEffect(() => {
    if (!isComputeNativeAvailable() || rawGraph.nodes.length < 25) return;
    let cancelled = false;
    void graphLayoutBarnesHut({
      nodes: rawGraph.nodes.map((node) => ({
        id: node.id,
        mass: Math.max(1, node.degree * 0.4 + 1),
      })),
      links: rawGraph.links.map((link) => ({
        source: link.source,
        target: link.target,
      })),
      iterations: 60,
    })
      .then((result) => {
        if (cancelled || !result?.positions?.length) return;
        const map = new Map<string, { x: number; y: number }>();
        for (const pos of result.positions) {
          map.set(pos.id, { x: pos.x, y: pos.y });
        }
        setNativePositions(map);
      })
      .catch(() => {
        // Fallback silently to ForceGraph2D's JS simulation.
      });
    return () => {
      cancelled = true;
    };
  }, [rawGraph.nodes, rawGraph.links]);

  const maxDegree = React.useMemo(() => {
    let max = 1;
    for (const node of rawGraph.nodes) {
      if (node.degree > max) max = node.degree;
    }
    return max;
  }, [rawGraph.nodes]);

  const folderEntries = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of rawGraph.nodes) {
      const key = node.folder || "Root";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 7);
  }, [rawGraph.nodes]);

  const getNodeSwatch = React.useCallback(
    (node: VaultGraphNode): NodeSwatch => {
      const folderPal = isDark ? FOLDER_PALETTE_DARK : FOLDER_PALETTE_LIGHT;
      const heatPal = isDark ? HUB_HEAT_DARK : HUB_HEAT_LIGHT;
      if (colorMode === "type") {
        if (node.pinned) return folderPal[3]; // Warm Gold/Amber for favorites
        return node.kind === "canvas" ? folderPal[0] : folderPal[1]; // Violet Canvas / Sky Page
      }
      if (colorMode === "hubs") {
        const ratio = Math.min(1, node.degree / Math.max(1, maxDegree));
        const idx = Math.min(heatPal.length - 1, Math.floor(ratio * heatPal.length));
        return heatPal[idx];
      }
      const key = node.folder || "";
      return folderPal[hashFolderIndex(key, folderPal.length)];
    },
    [colorMode, isDark, maxDegree],
  );

  const filteredGraph = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const visibleNodes = rawGraph.nodes.filter((node) => {
      if (kindFilter !== "all" && node.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        node.label.toLowerCase().includes(q) ||
        node.id.toLowerCase().includes(q) ||
        node.folder.toLowerCase().includes(q)
      );
    });
    const visibleIds = new Set(visibleNodes.map((n) => n.id));
    const visibleLinks = rawGraph.links.filter(
      (link) => visibleIds.has(link.source) && visibleIds.has(link.target),
    );
    return {
      nodes: visibleNodes.map((n, index) => {
        if (shuffleSeed === 0) {
          const seeded = rawGraph.nodes.length >= 25 ? nativePositions?.get(n.id) : undefined;
          return seeded ? { ...n, x: seeded.x, y: seeded.y } : { ...n };
        }
        // Pure golden-angle orbital scatter so each shuffle blooms cleanly without mutating nodes or calling Math.random() in render
        const angle = (index * 2.3999632 + shuffleSeed * 1.6180339) % (Math.PI * 2);
        const dist = 50 + ((index * 37 + shuffleSeed * 73) % 130);
        return {
          ...n,
          x: Math.cos(angle) * dist,
          y: Math.sin(angle) * dist,
          vx: Math.cos(angle) * 6,
          vy: Math.sin(angle) * 6,
        };
      }),
      links: visibleLinks.map((l) => ({ ...l })),
    };
  }, [rawGraph, searchQuery, kindFilter, shuffleSeed, nativePositions]);

  const nodeById = React.useMemo(() => {
    const map = new Map<string, VaultGraphNode>();
    for (const node of rawGraph.nodes) {
      map.set(node.id, node);
    }
    return map;
  }, [rawGraph.nodes]);

  const focusNodeId = hoveredNodeId ?? selectedNodeId;

  const neighborIds = React.useMemo(() => {
    const set = new Set<string>();
    if (!focusNodeId) return set;
    set.add(focusNodeId);
    for (const link of rawGraph.links) {
      if (link.source === focusNodeId) set.add(link.target);
      if (link.target === focusNodeId) set.add(link.source);
    }
    return set;
  }, [focusNodeId, rawGraph.links]);

  const selectedNode = React.useMemo(
    () => (selectedNodeId ? (nodeById.get(selectedNodeId) ?? null) : null),
    [nodeById, selectedNodeId],
  );

  const selectedNeighbors = React.useMemo(() => {
    if (!selectedNodeId) return [];
    const ids = new Set<string>();
    for (const link of rawGraph.links) {
      if (link.source === selectedNodeId) ids.add(link.target);
      if (link.target === selectedNodeId) ids.add(link.source);
    }
    return Array.from(ids)
      .map((id) => nodeById.get(id))
      .filter((n): n is VaultGraphNode => Boolean(n))
      .sort((a, b) => b.degree - a.degree)
      .slice(0, 8);
  }, [nodeById, rawGraph.links, selectedNodeId]);

  const noteCount = React.useMemo(
    () => rawGraph.nodes.filter((n) => n.kind === "note").length,
    [rawGraph.nodes],
  );
  const canvasCount = React.useMemo(
    () => rawGraph.nodes.filter((n) => n.kind === "canvas").length,
    [rawGraph.nodes],
  );

  // Sync gravity force strength cleanly whenever user changes Compact / Balanced / Airy
  React.useEffect(() => {
    const api = graphRef.current;
    if (!api) return;
    const charge = api.d3Force("charge") as { strength?: (v: number) => void } | undefined;
    if (charge?.strength) {
      charge.strength(GRAVITY_STRENGTH[gravityMode]);
      api.d3ReheatSimulation();
    }
  }, [gravityMode, filteredGraph.nodes.length]);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      graphRef.current?.zoomToFit(prefersReducedMotion ? 0 : 420, 64);
    }, 360);
    return () => window.clearTimeout(timer);
  }, [vaultName, rawGraph.nodes.length, rawGraph.links.length, prefersReducedMotion]);

  React.useEffect(() => {
    const api = graphRef.current;
    if (!api) return;
    if (physicsPaused) {
      api.pauseAnimation();
    } else {
      api.resumeAnimation();
    }
  }, [physicsPaused]);

  const getEndpointId = React.useCallback((endpoint: unknown): string => {
    if (typeof endpoint === "string") return endpoint;
    if (endpoint && typeof endpoint === "object" && "id" in endpoint) {
      const rawId = (endpoint as { id: unknown }).id;
      return typeof rawId === "string" || typeof rawId === "number" ? String(rawId) : "";
    }
    return "";
  }, []);

  const triggerRipple = React.useCallback(
    (nodeId: string, color: string) => {
      if (prefersReducedMotion) return;
      const pos = nodePositionsRef.current.get(nodeId);
      if (!pos) return;
      ripplesRef.current.push({
        x: pos.x,
        y: pos.y,
        color,
        startedAt: performance.now(),
      });
      if (ripplesRef.current.length > 6) {
        ripplesRef.current.shift();
      }
    },
    [prefersReducedMotion],
  );

  const flyToNode = React.useCallback(
    (nodeId: string) => {
      const node = nodeById.get(nodeId);
      if (!node) return;
      setSelectedNodeId(nodeId);
      const swatch = getNodeSwatch(node);
      triggerRipple(nodeId, swatch.core);
      const pos = nodePositionsRef.current.get(nodeId);
      const api = graphRef.current;
      if (pos && api) {
        api.centerAt(pos.x, pos.y, prefersReducedMotion ? 0 : 480);
        const currentZoom = api.zoom();
        if (currentZoom < 1.35) {
          api.zoom(1.55, prefersReducedMotion ? 0 : 480);
        }
      }
      setStatusAnnouncement(`Focused on ${node.label}`);
    },
    [getNodeSwatch, nodeById, prefersReducedMotion, triggerRipple],
  );

  const handleFitView = React.useCallback(() => {
    graphRef.current?.zoomToFit(prefersReducedMotion ? 0 : 380, 64);
    setStatusAnnouncement("Map fitted to viewport.");
  }, [prefersReducedMotion]);

  const handleShuffle = React.useCallback(() => {
    const api = graphRef.current;
    setPhysicsPaused(false);
    setShuffleSeed((prev) => prev + 1);
    if (api) {
      api.resumeAnimation();
      window.setTimeout(() => {
        graphRef.current?.d3ReheatSimulation();
      }, 0);
    }
    setStatusAnnouncement("Shuffled constellation layout.");
  }, []);

  const handleZoomBy = React.useCallback(
    (factor: number, label: string) => {
      const api = graphRef.current;
      if (!api) return;
      const curr = api.zoom();
      api.zoom(Math.max(0.25, Math.min(8, curr * factor)), prefersReducedMotion ? 0 : 200);
      setStatusAnnouncement(label);
    },
    [prefersReducedMotion],
  );

  const handleTogglePhysics = React.useCallback(() => {
    setPhysicsPaused((prev) => {
      const next = !prev;
      setStatusAnnouncement(next ? "Physics paused." : "Physics resumed.");
      return next;
    });
  }, []);

  const getNodeLabel = React.useCallback((node: unknown) => {
    const typed = node as VaultGraphNode;
    return `${typed.label} (${typed.kind === "canvas" ? "Canvas" : "Page"} · ${typed.folder || "Root"} · ${typed.degree} links)`;
  }, []);

  const getLinkColor = React.useCallback(
    (link: unknown) => {
      const typed = link as VaultGraphLink & { source: unknown; target: unknown };
      const s = getEndpointId(typed.source);
      const t = getEndpointId(typed.target);
      const sourceNode = nodeById.get(s);
      const swatch = sourceNode ? getNodeSwatch(sourceNode) : null;
      const isFocused = Boolean(focusNodeId && (s === focusNodeId || t === focusNodeId));
      const inFolderSpotlight =
        !activeFolderFilter ||
        (sourceNode?.folder || "Root") === activeFolderFilter ||
        (nodeById.get(t)?.folder || "Root") === activeFolderFilter;

      if (isFocused) return swatch?.core ?? "#7c3aed";
      if (focusNodeId) return uiColors.faintLink;
      if (!inFolderSpotlight) return uiColors.faintLink;
      if (swatch) return swatch.ring;
      return uiColors.baseLink;
    },
    [activeFolderFilter, focusNodeId, getEndpointId, getNodeSwatch, nodeById, uiColors],
  );

  const getLinkWidth = React.useCallback(
    (link: unknown) => {
      const typed = link as { source: unknown; target: unknown };
      const s = getEndpointId(typed.source);
      const t = getEndpointId(typed.target);
      if (focusNodeId && (s === focusNodeId || t === focusNodeId)) return 2.4;
      return 1.3;
    },
    [focusNodeId, getEndpointId],
  );

  const getLinkParticles = React.useCallback(
    (link: unknown) => {
      if (!showParticles || prefersReducedMotion || physicsPaused) return 0;
      const typed = link as { source: unknown; target: unknown };
      const s = getEndpointId(typed.source);
      const t = getEndpointId(typed.target);
      if (focusNodeId) {
        return s === focusNodeId || t === focusNodeId ? 3 : 0;
      }
      return 1;
    },
    [focusNodeId, getEndpointId, physicsPaused, prefersReducedMotion, showParticles],
  );

  const getLinkParticleColor = React.useCallback(
    (link: unknown) => {
      const typed = link as { source: unknown };
      const s = getEndpointId(typed.source);
      const sourceNode = nodeById.get(s);
      return sourceNode ? getNodeSwatch(sourceNode).core : "#a78bfa";
    },
    [getEndpointId, getNodeSwatch, nodeById],
  );

  const handleNodeHover = React.useCallback((node: unknown) => {
    const rawId = (node as { id?: unknown } | null)?.id;
    setHoveredNodeId(typeof rawId === "string" || typeof rawId === "number" ? String(rawId) : null);
  }, []);

  const handleNodeClick = React.useCallback(
    (node: unknown) => {
      const rawId = (node as { id?: unknown } | null)?.id;
      const id = typeof rawId === "string" || typeof rawId === "number" ? String(rawId) : "";
      if (!id) return;

      const now = performance.now();
      const isDoubleClick =
        lastClickRef.current.id === id && now - lastClickRef.current.time < 340;
      lastClickRef.current = { id, time: now };

      if (clickBehavior === "open" || isDoubleClick) {
        onOpenFile(id);
        return;
      }
      flyToNode(id);
    },
    [clickBehavior, flyToNode, onOpenFile],
  );

  const handleBackgroundClick = React.useCallback(() => {
    setSelectedNodeId(null);
    setActiveFolderFilter(null);
  }, []);

  const drawNode = React.useCallback(
    (node: unknown, ctx: CanvasRenderingContext2D, globalScale: number) => {
      const typed = node as VaultGraphNode & { x?: number; y?: number };
      const x = typed.x ?? 0;
      const y = typed.y ?? 0;
      nodePositionsRef.current.set(typed.id, { x, y });

      const isCanvas = typed.kind === "canvas";
      const isActive = typed.id === activeNotePath;
      const isFocused = typed.id === hoveredNodeId || typed.id === selectedNodeId;
      const folderKey = typed.folder || "Root";
      const matchesFolder = !activeFolderFilter || folderKey === activeFolderFilter;
      const matchesFocus = !focusNodeId || neighborIds.has(typed.id);
      const isHighlighted = matchesFolder && matchesFocus;

      const swatch = getNodeSwatch(typed);
      const baseRadius = 5 + Math.min(8.5, Math.sqrt(typed.degree + 1) * 2.1);
      const radius = isFocused ? baseRadius * 1.18 : baseRadius;

      ctx.save();
      ctx.globalAlpha = isHighlighted ? 1 : 0.16;

      // Soft luminous outer constellation halo (stronger on hubs, active, or focused nodes)
      if (isHighlighted && (isFocused || isActive || typed.pinned || typed.degree >= 2)) {
        const haloRadius = radius * (isFocused ? 2.4 : 1.9);
        const grad = ctx.createRadialGradient(x, y, radius * 0.4, x, y, haloRadius);
        grad.addColorStop(0, swatch.glow);
        grad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, haloRadius, 0, Math.PI * 2, false);
        ctx.fill();
      }

      // Draw crisp node silhouette (Diamond for Canvas, Circle for Page)
      ctx.beginPath();
      if (isCanvas) {
        const d = radius * 1.24;
        ctx.moveTo(x, y - d);
        ctx.lineTo(x + d, y);
        ctx.lineTo(x, y + d);
        ctx.lineTo(x - d, y);
        ctx.closePath();
      } else {
        ctx.arc(x, y, radius, 0, Math.PI * 2, false);
      }

      ctx.fillStyle = swatch.core;
      ctx.fill();

      // Subtle inner specular highlight dot for playful jewel-like depth
      if (isHighlighted && radius >= 6) {
        ctx.beginPath();
        ctx.arc(x - radius * 0.28, y - radius * 0.28, radius * 0.22, 0, Math.PI * 2, false);
        ctx.fillStyle = "rgba(255,255,255,0.45)";
        ctx.fill();
      }

      // Crisp outline ring for active, pinned favorites, or focused nodes
      if (isFocused || isActive) {
        ctx.beginPath();
        ctx.arc(x, y, radius + 3 / Math.max(0.7, globalScale), 0, Math.PI * 2, false);
        ctx.lineWidth = 2 / Math.max(0.7, globalScale);
        ctx.strokeStyle = isDark ? "rgba(255,255,255,0.9)" : swatch.core;
        ctx.stroke();
      } else if (typed.pinned && isHighlighted) {
        ctx.beginPath();
        ctx.arc(x, y, radius + 2.2 / Math.max(0.7, globalScale), 0, Math.PI * 2, false);
        ctx.lineWidth = 1.25 / Math.max(0.7, globalScale);
        ctx.strokeStyle = isDark ? "#fde68a" : "#d97706";
        ctx.stroke();
      }

      // Clean floating label with crisp legibility at appropriate zoom levels
      const shouldShowLabel =
        showLabels && (globalScale >= 0.72 || isFocused || isActive || typed.degree >= 4);
      if (shouldShowLabel) {
        const fontSize = Math.max(9.5, Math.min(13, 11.5 / Math.max(0.75, globalScale)));
        ctx.font = `${isFocused || isActive ? "600" : "500"} ${fontSize}px ${uiColors.fontFamily}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        const labelY = y + radius + (isCanvas ? 6 : 4.5) / Math.max(0.8, globalScale);

        // Soft background halo behind text so labels stay sharp over colored edges
        ctx.lineWidth = 3 / Math.max(0.8, globalScale);
        ctx.strokeStyle = isDark ? "rgba(24,24,24,0.85)" : "rgba(255,255,255,0.9)";
        ctx.strokeText(typed.label, x, labelY);
        ctx.fillStyle = uiColors.foreground;
        ctx.fillText(typed.label, x, labelY);
      }

      ctx.restore();
    },
    [
      activeFolderFilter,
      activeNotePath,
      focusNodeId,
      getNodeSwatch,
      hoveredNodeId,
      isDark,
      neighborIds,
      selectedNodeId,
      showLabels,
      uiColors.fontFamily,
      uiColors.foreground,
    ],
  );

  // Expanding ripple rings drawn smoothly after nodes when clicking/focusing
  const drawPostEffects = React.useCallback(
    (ctx: CanvasRenderingContext2D, globalScale: number) => {
      if (ripplesRef.current.length === 0) return;
      const now = performance.now();
      const duration = 680;
      ripplesRef.current = ripplesRef.current.filter((r) => now - r.startedAt < duration);
      for (const ripple of ripplesRef.current) {
        const progress = Math.min(1, (now - ripple.startedAt) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        ctx.save();
        ctx.beginPath();
        ctx.arc(ripple.x, ripple.y, 10 + eased * 44, 0, Math.PI * 2, false);
        ctx.lineWidth = (2.5 * (1 - progress)) / Math.max(0.6, globalScale);
        ctx.globalAlpha = (1 - progress) * 0.75;
        ctx.strokeStyle = ripple.color;
        ctx.stroke();
        ctx.restore();
      }
    },
    [],
  );

  const drawNodePointerArea = React.useCallback(
    (node: unknown, color: string, ctx: CanvasRenderingContext2D) => {
      const typed = node as VaultGraphNode & { x?: number; y?: number };
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(typed.x ?? 0, typed.y ?? 0, 12, 0, Math.PI * 2, false);
      ctx.fill();
    },
    [],
  );

  return (
    <div className="flex h-full min-h-[calc(100dvh-3rem)] flex-1 flex-col overflow-hidden bg-background md:min-h-dvh">
      {/* Minimal 44px Notes-Ecosystem Map Top Bar */}
      <header
        aria-label="Map navigation"
        className="@container/map-bar sticky top-0 z-30 shrink-0 border-b border-border/60 bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur supports-backdrop-filter:bg-background/85"
      >
        <div className="flex h-11 items-center justify-between gap-2 px-2 sm:px-3">
          {/* Left: quiet map glyph, title, and subtle count */}
          <div className="flex min-w-0 items-center gap-1.5 pl-1 text-[13px]">
            <PikaIcon
              icon={MapIcon}
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <h1
              id="workspace-content"
              tabIndex={-1}
              className="truncate text-[13px] font-medium text-foreground outline-none"
            >
              {vaultName} Map
            </h1>
            <span className="hidden shrink-0 items-center gap-1 rounded-full bg-surface px-2 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums @xl/map-bar:inline-flex">
              {noteCount}p · {canvasCount}c · {rawGraph.links.length} links
            </span>
          </div>

          {/* Right: compact filter, segmented type toggle, Nodes index, + New menu, ··· options */}
          <div role="group" aria-label="Map controls" className="flex shrink-0 items-center gap-1">
            <div className="relative hidden w-36 @lg/map-bar:block @2xl/map-bar:w-44">
              <PikaIcon
                icon={SearchIcon}
                className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter…"
                aria-label="Filter graph nodes"
                className="h-7 w-full rounded-md border border-border/70 bg-surface/50 pr-2 pl-7 text-[12px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
              />
            </div>

            <div
              role="group"
              aria-label="Filter node types"
              className="hidden items-center gap-0.5 rounded-md border border-border/60 bg-surface/50 p-0.5 @2xl/map-bar:inline-flex"
            >
              {(
                [
                  { id: "all", label: "All" },
                  { id: "note", label: "Pages" },
                  { id: "canvas", label: "Canvas" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={kindFilter === tab.id}
                  onClick={() => setKindFilter(tab.id)}
                  className="h-5.5 cursor-pointer rounded px-2 text-[11px] font-medium text-muted-foreground aria-pressed:bg-primary aria-pressed:text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-purple motion-safe:transition-colors [@media(hover:hover)]:hover:text-foreground [@media(hover:hover)]:aria-pressed:text-primary-foreground"
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <span
              aria-hidden="true"
              className="mx-0.5 hidden h-3.5 shrink-0 border-l border-border/50 @2xl/map-bar:inline-block"
            />

            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-expanded={nodeIndexOpen}
              aria-controls="graph-node-index"
              onClick={() => setNodeIndexOpen((prev) => !prev)}
              className={cn(
                "min-h-7 gap-1 rounded-md px-2 text-[12px] font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-purple pointer-coarse:min-h-10",
                nodeIndexOpen
                  ? "bg-accent text-foreground"
                  : "text-muted-foreground [@media(hover:hover)]:hover:bg-accent [@media(hover:hover)]:hover:text-foreground",
              )}
            >
              <span>Nodes</span>
              <span className="rounded-full bg-surface px-1.5 font-mono text-[10px] leading-4 text-foreground tabular-nums">
                {filteredGraph.nodes.length}
              </span>
            </Button>

            {/* Compact New (+) menu */}
            <DropdownMenu open={newMenuOpen} onOpenChange={setNewMenuOpen}>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Create new page or canvas"
                    title="New page or canvas"
                    className="min-h-7 min-w-7 rounded-md text-muted-foreground aria-expanded:bg-accent aria-expanded:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-purple [@media(hover:hover)]:hover:bg-accent [@media(hover:hover)]:hover:text-foreground pointer-coarse:min-h-10 pointer-coarse:min-w-10"
                  />
                }
              >
                <PikaIcon icon={PlusIcon} className="size-4" aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                sideOffset={6}
                className="w-44 gap-0 rounded-xl border border-border bg-popover p-1.5 shadow-lg"
              >
                <DropdownMenuItem
                  className="h-8 gap-2 rounded-md px-2 text-[13px]"
                  onClick={() => {
                    setNewMenuOpen(false);
                    onNewPage();
                  }}
                >
                  <PikaIcon icon={File02Icon} className="size-4 text-muted-foreground" aria-hidden="true" />
                  <span>New page</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="h-8 gap-2 rounded-md px-2 text-[13px]"
                  onClick={() => {
                    setNewMenuOpen(false);
                    onNewCanvas();
                  }}
                >
                  <PikaIcon
                    icon={LayerThreeIcon}
                    className="size-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span>New canvas</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Map view & playability options (···) */}
            <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Map options"
                    title="Map options"
                    className="min-h-7 min-w-7 rounded-md text-muted-foreground aria-expanded:bg-accent aria-expanded:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-purple [@media(hover:hover)]:hover:bg-accent [@media(hover:hover)]:hover:text-foreground pointer-coarse:min-h-10 pointer-coarse:min-w-10"
                  />
                }
              >
                <PikaIcon
                  icon={ThreeDotsMenuHorizontalIcon}
                  className="size-4"
                  aria-hidden="true"
                />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                sideOffset={6}
                className="w-56 gap-0 rounded-xl border border-border bg-popover p-1.5 shadow-lg"
              >
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="px-2 pt-1 pb-0.5 text-[10px] font-medium tracking-wider text-muted-foreground/80 uppercase">
                    Color by
                  </DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    value={colorMode}
                    onValueChange={(v) => setColorMode(v as ColorMode)}
                  >
                    <DropdownMenuRadioItem value="folder" className="h-8 text-[13px]">
                      Folders
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="type" className="h-8 text-[13px]">
                      File type
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="hubs" className="h-8 text-[13px]">
                      Connection hubs
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuGroup>

                <DropdownMenuSeparator className="my-1.5" />

                <DropdownMenuGroup>
                  <DropdownMenuLabel className="px-2 pt-0.5 pb-0.5 text-[10px] font-medium tracking-wider text-muted-foreground/80 uppercase">
                    Spacing
                  </DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    value={gravityMode}
                    onValueChange={(v) => setGravityMode(v as GravityMode)}
                  >
                    <DropdownMenuRadioItem value="compact" className="h-8 text-[13px]">
                      Compact
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="balanced" className="h-8 text-[13px]">
                      Balanced
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="airy" className="h-8 text-[13px]">
                      Airy galaxy
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuGroup>

                <DropdownMenuSeparator className="my-1.5" />

                <DropdownMenuGroup>
                  <DropdownMenuLabel className="px-2 pt-0.5 pb-0.5 text-[10px] font-medium tracking-wider text-muted-foreground/80 uppercase">
                    Interaction
                  </DropdownMenuLabel>
                  <DropdownMenuCheckboxItem
                    closeOnClick={false}
                    checked={clickBehavior === "explore"}
                    onCheckedChange={(checked) =>
                      setClickBehavior(checked ? "explore" : "open")
                    }
                    className="h-8 text-[13px]"
                  >
                    Explore on click
                  </DropdownMenuCheckboxItem>
                  <DropdownMenuCheckboxItem
                    closeOnClick={false}
                    checked={showLabels}
                    onCheckedChange={(checked) => setShowLabels(Boolean(checked))}
                    className="h-8 text-[13px]"
                  >
                    Show labels
                  </DropdownMenuCheckboxItem>
                  <DropdownMenuCheckboxItem
                    closeOnClick={false}
                    checked={showParticles}
                    onCheckedChange={(checked) => setShowParticles(Boolean(checked))}
                    className="h-8 text-[13px]"
                  >
                    Flowing link pulses
                  </DropdownMenuCheckboxItem>
                </DropdownMenuGroup>

                <DropdownMenuSeparator className="my-1.5" />

                <DropdownMenuItem
                  className="h-8 gap-2 rounded-md px-2 text-[13px]"
                  onClick={() => {
                    setMenuOpen(false);
                    handleTogglePhysics();
                  }}
                >
                  <PikaIcon
                    icon={physicsPaused ? PlayCircleIcon : PauseCircleIcon}
                    className="size-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span>{physicsPaused ? "Resume physics" : "Pause physics"}</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="h-8 gap-2 rounded-md px-2 text-[13px]"
                  onClick={() => {
                    setMenuOpen(false);
                    handleShuffle();
                  }}
                >
                  <PikaIcon icon={SparkleAi01Icon} className="size-4 text-muted-foreground" aria-hidden="true" />
                  <span>Shuffle constellation</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="h-8 gap-2 rounded-md px-2 text-[13px]"
                  onClick={() => {
                    setMenuOpen(false);
                    handleFitView();
                  }}
                >
                  <PikaIcon icon={RefreshIcon} className="size-4 text-muted-foreground" aria-hidden="true" />
                  <span>Fit to view</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="h-8 gap-2 rounded-md px-2 text-[13px]"
                  onClick={() => handleZoomBy(1.25, "Zoomed in.")}
                >
                  <PikaIcon icon={PlusIcon} className="size-4 text-muted-foreground" aria-hidden="true" />
                  <span>Zoom in</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="h-8 gap-2 rounded-md px-2 text-[13px]"
                  onClick={() => handleZoomBy(0.8, "Zoomed out.")}
                >
                  <PikaIcon icon={MinusIcon} className="size-4 text-muted-foreground" aria-hidden="true" />
                  <span>Zoom out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      <output className="sr-only" aria-live="polite">
        {statusAnnouncement}
      </output>

      {/* Atmospheric Multi-Hue Constellation Canvas */}
      <section
        ref={containerRef}
        aria-label={`${vaultName} interactive knowledge graph`}
        className={cn(
          "relative min-h-0 flex-1 overflow-hidden",
          isDark
            ? "bg-[radial-gradient(circle_at_22%_18%,rgba(124,58,237,0.14),transparent_46%),radial-gradient(circle_at_78%_28%,rgba(14,165,233,0.12),transparent_44%),radial-gradient(circle_at_54%_82%,rgba(244,63,94,0.09),transparent_45%)]"
            : "bg-[radial-gradient(circle_at_22%_18%,rgba(124,58,237,0.06),transparent_48%),radial-gradient(circle_at_78%_28%,rgba(14,165,233,0.06),transparent_46%),radial-gradient(circle_at_54%_82%,rgba(16,185,129,0.05),transparent_46%)]",
        )}
      >
        {filteredGraph.nodes.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center">
            <span className="flex size-11 items-center justify-center rounded-xl border border-border bg-surface text-muted-foreground">
              <PikaIcon icon={MapIcon} className="size-5" aria-hidden="true" />
            </span>
            <p className="text-[14px] font-medium text-foreground">No nodes match this filter</p>
            <p className="max-w-sm text-[12px] text-muted-foreground">
              Clear your search filter or create a new Markdown page or canvas to grow this
              vault&apos;s constellation.
            </p>
            {(searchQuery || kindFilter !== "all") && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearchQuery("");
                  setKindFilter("all");
                }}
                className="h-7 rounded-lg text-xs"
              >
                Clear filters
              </Button>
            )}
          </div>
        ) : (
          <ForceGraph2D
            ref={graphRef}
            width={dimensions.width}
            height={dimensions.height}
            graphData={filteredGraph}
            nodeId="id"
            nodeLabel={getNodeLabel}
            backgroundColor="rgba(0,0,0,0)"
            linkColor={getLinkColor}
            linkWidth={getLinkWidth}
            linkCurvature={0.12}
            linkDirectionalParticles={getLinkParticles}
            linkDirectionalParticleWidth={2.6}
            linkDirectionalParticleSpeed={0.0045}
            linkDirectionalParticleColor={getLinkParticleColor}
            onNodeHover={handleNodeHover}
            onNodeClick={handleNodeClick}
            onBackgroundClick={handleBackgroundClick}
            nodeCanvasObject={drawNode}
            nodePointerAreaPaint={drawNodePointerArea}
            onRenderFramePost={drawPostEffects}
          />
        )}

        {/* Clickable Colorful Folder Legend Chips (bottom-left) */}
        {colorMode === "folder" && folderEntries.length > 0 && (
          <div className="pointer-events-none absolute bottom-4 left-4 z-10 hidden max-w-md flex-wrap items-center gap-1 lg:flex">
            {folderEntries.map(([folderName, count]) => {
              const pal = isDark ? FOLDER_PALETTE_DARK : FOLDER_PALETTE_LIGHT;
              const swatch = pal[hashFolderIndex(folderName === "Root" ? "" : folderName, pal.length)];
              const active = activeFolderFilter === folderName;
              return (
                <button
                  key={folderName}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setActiveFolderFilter((prev) => (prev === folderName ? null : folderName));
                    setStatusAnnouncement(
                      active
                        ? `Cleared ${folderName} spotlight.`
                        : `Spotlighting ${folderName} folder.`,
                    );
                  }}
                  className={cn(
                    "pointer-events-auto inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-full border px-2 text-[11px] font-medium backdrop-blur-md focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-purple motion-safe:transition-colors",
                    active
                      ? "border-border bg-card text-foreground shadow-xs"
                      : "border-border/50 bg-background/80 text-muted-foreground [@media(hover:hover)]:hover:border-border [@media(hover:hover)]:hover:text-foreground",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: swatch.core }}
                  />
                  <span className="max-w-28 truncate">{folderName}</span>
                  <span className="font-mono text-[10px] opacity-65 tabular-nums">{count}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Playable Selected Node Quick-Peek Card (fly between connected neighbors or open directly) */}
        {selectedNode && (
          <aside
            aria-label={`Selected node: ${selectedNode.label}`}
            className="absolute right-4 bottom-4 z-20 flex w-72 max-w-[calc(100%-2rem)] flex-col gap-2.5 rounded-xl border border-border/80 bg-popover/95 p-3 shadow-lg backdrop-blur-md"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: getNodeSwatch(selectedNode).core }}
                />
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-foreground">
                    {selectedNode.label}
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {selectedNode.folder || "Vault root"} ·{" "}
                    {selectedNode.kind === "canvas" ? "Canvas" : "Page"} · {selectedNode.degree}{" "}
                    {selectedNode.degree === 1 ? "link" : "links"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close node preview"
                onClick={() => setSelectedNodeId(null)}
                className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground focus-visible:outline-2 focus-visible:outline-brand-purple [@media(hover:hover)]:hover:bg-accent [@media(hover:hover)]:hover:text-foreground"
              >
                <PikaIcon icon={MultipleCrossCancelIcon} className="size-3.5" aria-hidden="true" />
              </button>
            </div>

            {selectedNeighbors.length > 0 && (
              <div className="space-y-1">
                <p className="text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
                  Jump to connection
                </p>
                <div className="flex flex-wrap gap-1">
                  {selectedNeighbors.map((neighbor) => (
                    <button
                      key={neighbor.id}
                      type="button"
                      onClick={() => flyToNode(neighbor.id)}
                      className="inline-flex h-6 max-w-full cursor-pointer items-center gap-1.5 rounded-full border border-border/70 bg-surface/60 px-2 text-[11px] text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple motion-safe:transition-colors [@media(hover:hover)]:hover:bg-accent"
                    >
                      <span
                        aria-hidden="true"
                        className="size-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: getNodeSwatch(neighbor).core }}
                      />
                      <span className="truncate">{neighbor.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2">
              <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                <PikaIcon icon={EyeOnIcon} className="size-3" aria-hidden="true" />
                <span>Double-click opens</span>
              </span>
              <Button
                type="button"
                size="xs"
                onClick={() => onOpenFile(selectedNode.id)}
                className="h-7 gap-1 rounded-lg bg-primary px-2.5 text-[11px] font-medium text-primary-foreground hover:bg-primary/90"
              >
                <span>Open {selectedNode.kind === "canvas" ? "canvas" : "page"}</span>
                <PikaIcon icon={ExternalLinkSquareIcon} className="size-3" aria-hidden="true" />
              </Button>
            </div>
          </aside>
        )}

        {/* Keyboard-Navigable Node & Connection Index Panel */}
        {nodeIndexOpen && (
          <aside
            id="graph-node-index"
            aria-label="Graph nodes index"
            className="absolute top-3 right-3 z-20 flex max-h-[calc(100%-5rem)] w-68 max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-xl border border-border bg-popover/95 shadow-lg backdrop-blur-md"
          >
            <div className="flex items-center justify-between border-b border-border/70 px-3 py-2">
              <span className="text-[12px] font-semibold text-foreground">
                Nodes ({filteredGraph.nodes.length})
              </span>
              <button
                type="button"
                onClick={() => setNodeIndexOpen(false)}
                className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground focus-visible:outline-2 focus-visible:outline-brand-purple [@media(hover:hover)]:hover:bg-accent [@media(hover:hover)]:hover:text-foreground"
                aria-label="Close nodes index"
              >
                <PikaIcon icon={MultipleCrossCancelIcon} className="size-3.5" aria-hidden="true" />
              </button>
            </div>
            <ul className="flex-1 overflow-y-auto p-1.5">
              {filteredGraph.nodes.length === 0 ? (
                <li className="px-2 py-4 text-center text-xs text-muted-foreground">
                  No matching nodes
                </li>
              ) : (
                filteredGraph.nodes.map((node) => {
                  const swatch = getNodeSwatch(node);
                  return (
                    <li key={node.id}>
                      <button
                        type="button"
                        onMouseEnter={() => setHoveredNodeId(node.id)}
                        onMouseLeave={() => setHoveredNodeId(null)}
                        onFocus={() => setHoveredNodeId(node.id)}
                        onBlur={() => setHoveredNodeId(null)}
                        onClick={() => flyToNode(node.id)}
                        onDoubleClick={() => onOpenFile(node.id)}
                        className="flex min-h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[12px] focus-visible:outline-2 focus-visible:outline-brand-purple motion-safe:transition-colors [@media(hover:hover)]:hover:bg-accent"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            aria-hidden="true"
                            className={cn(
                              "size-2 shrink-0",
                              node.kind === "canvas" ? "rotate-45 rounded-[1px]" : "rounded-full",
                            )}
                            style={{ backgroundColor: swatch.core }}
                          />
                          {node.pinned && (
                            <PikaIcon
                              icon={StarIcon}
                              className="size-3 shrink-0 text-amber-500"
                              aria-hidden="true"
                            />
                          )}
                          <span className="truncate font-medium text-foreground">{node.label}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                          {node.degree}
                        </span>
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
          </aside>
        )}
      </section>
    </div>
  );
}
