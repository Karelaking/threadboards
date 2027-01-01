import {
  DatabaseIcon,
  File02Icon,
  GlobeIcon,
  GraphBarLineIcon,
  PlusIcon,
} from "@pikaicons/core-free";

import { serializeBookmarkJson } from "@/lib/modus-bookmark";
import { createDefaultChartDoc, serializeChartJson } from "@/lib/modus-chart";
import { buildCitationHref } from "@/lib/modus-citation";
import { createStarterDatabaseDoc, serializeDatabaseJson } from "@/lib/modus-db";
import { type PageStylePatch, updatePageStyle } from "@/lib/modus-page-style";
import type { VaultEditorSettings, VaultFontStyle } from "@/lib/modus-vault";

export type SandboxViewMode = "blocks" | "split" | "source";

export type SampleNote = {
  id: string;
  label: string;
  fileName: string;
  iconKey: "study" | "database" | "chart" | "bookmark" | "blank";
  raw: string;
};

export type StoryChapter = {
  id: string;
  headline: string;
  description: string;
  highlights: readonly string[];
};

export const STORY_CHAPTERS: readonly StoryChapter[] = [
  {
    id: "study-note",
    headline: "Write like Notion. Store plain Markdown.",
    description:
      "Cover banners, native emoji icons, inline citations, checklists, and [[WikiLinks]] all serialize cleanly into one readable .md file.",
    highlights: [
      "Hover the cover to swap or reposition",
      "Click the emoji for the full native picker",
      "Toggle .md anytime to watch YAML sync live",
    ],
  },
  {
    id: "project-db",
    headline: "Inline databases without leaving the note.",
    description:
      "Drop a live Sprint Board inside any Markdown page. Edit cells, add properties, and switch views right here.",
    highlights: [
      "Real modus-db block with editable rows",
      "Stored as portable fenced Markdown",
      "Switch to Split to inspect the raw JSON",
    ],
  },
  {
    id: "metrics-code",
    headline: "Live charts and syntax-highlighted code.",
    description:
      "Turn numbers into matte, theme-aware charts and drop Shiki-highlighted code snippets alongside your prose.",
    highlights: [
      "Interactive bar, line, area, pie, and radar charts",
      "Language-aware code blocks with zero layout shift",
      "Every change stays in your local file",
    ],
  },
  {
    id: "bookmarks",
    headline: "Rich bookmarks that load offline.",
    description:
      "Link previews save their title, summary, and metadata directly in Markdown so pages reopen instantly with no network lag.",
    highlights: [
      "Click-to-load embeds for YouTube, Maps & Excalidraw",
      "Clean Markdown tables right beside your references",
      "Jump across sample notes via [[WikiLinks]]",
    ],
  },
];

export const PRESET_BANNER_URLS = [
  "/banners/banner-01.jpg",
  "/banners/banner-09.jpg",
  "/banners/banner-03.jpg",
  "/banners/banner-04.jpg",
] as const;

export const MAX_SANDBOX_UPLOAD_BYTES = 4 * 1024 * 1024;

export const SANDBOX_SETTINGS: VaultEditorSettings = {
  theme: "system",
  fontStyle: "sans",
  fontSize: "md",
  editorWidth: "wide",
  showWordCount: true,
  showOutline: false,
  showLineNumbers: false,
  autoPairBrackets: true,
  autoSaveMs: 1200,
};

export const SAMPLE_ICONS = {
  study: File02Icon,
  database: DatabaseIcon,
  chart: GraphBarLineIcon,
  bookmark: GlobeIcon,
  blank: PlusIcon,
} as const;

export const FONT_CLASS_MAP: Record<VaultFontStyle, string> = {
  sans: "font-heading",
  serif: "font-serif",
  mono: "font-mono",
};

export function splitTitleAndBody(content: string): { title: string; body: string } {
  const match = content.match(/^[ \t]*#[ \t]+([^\r\n]*)(?:\r?\n\r?\n|\r?\n|$)/);
  if (!match) return { title: "", body: content };
  return { title: match[1] ?? "", body: content.slice(match[0].length) };
}

export function buildContent(title: string, body: string): string {
  const cleanTitle = title.trim();
  if (!cleanTitle) return body;
  if (!body.trim()) return `# ${cleanTitle}\n`;
  return `# ${cleanTitle}\n\n${body}`;
}

export function composeSampleMarkdown(style: PageStylePatch, title: string, body: string): string {
  return updatePageStyle(buildContent(title, body), style);
}

export function countWords(text: string): number {
  const cleaned = text.replace(/```[\s\S]*?```/g, " ").trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).length;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not read the selected image."));
    };
    reader.onerror = () => reject(new Error("Could not read the selected image."));
    reader.readAsDataURL(file);
  });
}

export function buildInitialSamples(): SampleNote[] {
  const spacedRepCite = buildCitationHref({
    label: "1",
    title: "Spaced Repetition",
    note: "Reviewing material at expanding intervals strengthens long-term memory recall.",
    url: "https://en.wikipedia.org/wiki/Spaced_repetition",
  });

  const dbJson = serializeDatabaseJson(createStarterDatabaseDoc("Sprint Board", "table"));
  const chartJson = serializeChartJson({
    ...createDefaultChartDoc("bar"),
    title: "Weekly Deep Work",
    description: "Hours by focus area",
    height: "sm",
  });
  const bookmarkJson = serializeBookmarkJson({
    url: "https://nextjs.org/docs",
    title: "Next.js Documentation",
    description:
      "Learn about Next.js features, the App Router, Server Components, and building fast full-stack web apps.",
    siteName: "nextjs.org",
    image: "",
    favicon: "",
    fetchedAt: "2026-12-24T00:00:00.000Z",
  });

  return [
    {
      id: "study-note",
      label: "Study Note",
      fileName: "study-note.md",
      iconKey: "study",
      raw: composeSampleMarkdown(
        {
          icon: "📚",
          cover: "/banners/banner-01.jpg",
          coverPosition: 48,
        },
        "Memory Systems — Revision Note",
        [
          `Active recall paired with [spaced repetition](${spacedRepCite}) beats passive re-reading every time.`,
          "",
          "> Keep notes atomic so every concept links cleanly inside the knowledge graph.",
          "",
          "## Core Checklist",
          "",
          "- [x] Summarize encoding, storage, and retrieval cues",
          "- [ ] Draft 5 flashcards for [[Metrics & Code]]",
          "- [ ] Move sprint tasks into [[Project DB]]",
          "",
          "Type `/` on a new line to insert headings, tables, charts, code, or bookmarks.",
        ].join("\n"),
      ),
    },
    {
      id: "project-db",
      label: "Project DB",
      fileName: "project-db.md",
      iconKey: "database",
      raw: composeSampleMarkdown(
        {
          icon: "🗂️",
          cover: "/banners/banner-09.jpg",
          coverPosition: 50,
        },
        "Q1 Launch Workspace",
        [
          "Inline `.db.md` databases live right inside plain Markdown notes—edit cells, add properties, or switch views.",
          "",
          "```modus-db",
          dbJson,
          "```",
        ].join("\n"),
      ),
    },
    {
      id: "metrics-code",
      label: "Metrics & Code",
      fileName: "metrics-and-code.md",
      iconKey: "chart",
      raw: composeSampleMarkdown(
        {
          icon: "📊",
          cover: "/banners/banner-03.jpg",
          coverPosition: 50,
        },
        "Weekly Metrics & Snippet",
        [
          "Interactive charts and syntax-highlighted code blocks stay 100% portable as fenced Markdown.",
          "",
          "```modus-chart",
          chartJson,
          "```",
          "",
          "```typescript",
          "export export function countWords(markdown: string): number {",
          '  const clean = markdown.replace(/```[\\s\\S]*?```/g, " ");',
          "  return clean.trim().split(/\\s+/).filter(Boolean).length;",
          "}",
          "```",
        ].join("\n"),
      ),
    },
    {
      id: "bookmarks",
      label: "Bookmarks",
      fileName: "reading-list.md",
      iconKey: "bookmark",
      raw: composeSampleMarkdown(
        {
          icon: "🔖",
          cover: "/banners/banner-04.jpg",
          coverPosition: 50,
        },
        "Reading List & References",
        [
          "Web bookmarks store their preview metadata directly inside Markdown so notes reopen instantaneously offline.",
          "",
          "```modus-bookmark",
          bookmarkJson,
          "```",
          "",
          "## Key Takeaways",
          "",
          "| Topic | Status | Next Action |",
          "| --- | --- | --- |",
          "| App Router | Read | Try dynamic routes |",
          "| Local Markdown | Active | Open [[Study Note]] |",
        ].join("\n"),
      ),
    },
    {
      id: "blank",
      label: "Blank",
      fileName: "new-page.md",
      iconKey: "blank",
      raw: "",
    },
  ];
}
