"use client";

import * as React from "react";
import Link from "next/link";
import { cn } from "cn";
import { PikaIcon } from "@pikaicons/react";
import {
  ArrowRightIcon,
  CheckTickSquareIcon,
  CodeIcon,
  EyeOnIcon,
  File02Icon,
  FolderIcon,
  LockCloseIcon,
} from "@pikaicons/core-free";

import { BrandLogo } from "@/components/shared/brand-logo";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { isStaticAppTarget } from "@/lib/platform";

const EMPTY_SUBSCRIBE = () => () => {};

/**
 * Minimal hairline workspace top bar for onboarding. Matches the app's calm
 * editor chrome, respects mobile safe areas, and preserves a real return path
 * to the marketing site on web builds or back to the open workspace.
 */
export function OnboardingTopBar({ onCancel }: { onCancel?: () => void }) {
  const isAppBuild = React.useSyncExternalStore(
    EMPTY_SUBSCRIBE,
    isStaticAppTarget,
    () => process.env.NEXT_PUBLIC_BUILD_TARGET === "tauri",
  );

  const brandMark = (
    <>
      <BrandLogo size={24} priority className="size-6 rounded-md ring-border/40" />
      <span className="font-heading text-sm font-semibold tracking-[-0.02em] text-foreground">
        Threadboard
      </span>
    </>
  );

  return (
    <header className="sticky top-0 z-20 w-full shrink-0 border-b border-border bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur-sm">
      <div className="flex h-14 w-full items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        {isAppBuild ? (
          <div aria-label="Threadboard" className="inline-flex min-h-10 items-center gap-2.5">
            {brandMark}
          </div>
        ) : (
          <Link
            href="/"
            aria-label="Threadboard — back to the landing page"
            className="inline-flex min-h-10 items-center gap-2.5 rounded-md pr-2 transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
          >
            {brandMark}
          </Link>
        )}

        <div className="flex items-center gap-1.5">
          {onCancel && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onCancel}
              className="min-h-10 px-3 text-xs text-muted-foreground hover:text-foreground md:min-h-8"
            >
              Back to workspace
            </Button>
          )}
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}

export const SAMPLE_VAULT_FILES = [
  {
    path: "Welcome to Threadboard.md",
    title: "Welcome to Threadboard",
    content: `# Welcome to Threadboard

A small sample vault to explore how Threadboard turns portable Markdown into editable blocks.

## Try it out

- Type [[Weekly Roadmap]] to link a related note
- Use / on a new line to insert headings, tables, or callouts
- Your real notes stay in the local folder you choose`,
  },
  {
    path: "Planning/Weekly Roadmap.md",
    title: "Weekly Roadmap",
    content: `# Weekly Roadmap

## This week

- [ ] Gather project ideas
- [ ] Turn the best idea into a short outline
- [x] Keep the plan in plain Markdown

Related: [[Welcome to Threadboard]]`,
  },
  {
    path: "Ideas/Canvas & Blocks.md",
    title: "Canvas & Blocks",
    content: `# Canvas & Blocks

Break a big idea into smaller pieces, then connect related notes with [[Welcome to Threadboard]].

> [!TIP]
> Markdown remains readable and portable outside Threadboard, too.`,
  },
] as const;

type SampleMarkdownPath = (typeof SAMPLE_VAULT_FILES)[number]["path"];
type SampleConfigPath = ".threadboard/config.json";
type PreviewFilePath = SampleMarkdownPath | SampleConfigPath;

const SAMPLE_CONFIG_PATH: SampleConfigPath = ".threadboard/config.json";
const SAMPLE_CONFIG_CONTENT = `{
  "schemaVersion": 1,
  "vaultName": "sample-vault",
  "editor": {
    "fontFamily": "sans",
    "spellcheck": true,
    "showOutline": false
  },
  "appearance": {
    "syncWithSystem": true
  }
}`;

interface ExplorerEntry {
  path: PreviewFilePath;
  label: string;
  folder?: string;
  kind: "markdown" | "config";
}

const EXPLORER_ENTRIES: readonly ExplorerEntry[] = [
  {
    path: "Welcome to Threadboard.md",
    label: "Welcome to Threadboard.md",
    kind: "markdown",
  },
  {
    path: "Planning/Weekly Roadmap.md",
    label: "Weekly Roadmap.md",
    folder: "Planning",
    kind: "markdown",
  },
  {
    path: "Ideas/Canvas & Blocks.md",
    label: "Canvas & Blocks.md",
    folder: "Ideas",
    kind: "markdown",
  },
  {
    path: SAMPLE_CONFIG_PATH,
    label: "config.json",
    folder: ".threadboard",
    kind: "config",
  },
];

function WikiLinkChip({
  label,
  onNavigate,
}: {
  label: string;
  onNavigate: (path: PreviewFilePath) => void;
}) {
  const target = SAMPLE_VAULT_FILES.find(
    (file) => file.title.toLowerCase() === label.toLowerCase(),
  );
  if (!target) {
    return (
      <span className="font-medium text-brand-purple">
        {"[["}
        {label}
        {"]]"}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onNavigate(target.path)}
      className="cursor-pointer rounded-sm font-medium text-brand-purple underline decoration-brand-purple/35 underline-offset-4 transition-colors hover:bg-brand-purple-soft hover:decoration-brand-purple focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      {label}
    </button>
  );
}

function RenderedDocument({
  activePath,
  onNavigate,
}: {
  activePath: SampleMarkdownPath;
  onNavigate: (path: PreviewFilePath) => void;
}) {
  if (activePath === "Welcome to Threadboard.md") {
    return (
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <h3 className="font-heading text-2xl font-semibold tracking-[-0.025em] text-foreground">
            Welcome to Threadboard
          </h3>
          <p className="text-[11px] text-muted-foreground">
            Plain Markdown · stored locally · readable in any editor
          </p>
        </div>

        <p className="max-w-[56ch] text-sm leading-relaxed text-foreground/85">
          Every note lives directly in your folder as a standard{" "}
          <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[0.85em] text-foreground">
            .md
          </code>{" "}
          file—edited here as calm blocks, and always portable outside Threadboard.
        </p>

        <div className="flex flex-col gap-2.5">
          <h4 className="font-heading text-sm font-semibold tracking-[-0.01em] text-foreground">
            Try it out
          </h4>
          <ul className="flex flex-col gap-2 text-sm leading-relaxed text-foreground/85">
            <li className="flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className="mt-2 size-1.5 shrink-0 rounded-full bg-muted-foreground/60"
              />
              <span>
                Link related notes with{" "}
                <WikiLinkChip label="Weekly Roadmap" onNavigate={onNavigate} />
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className="mt-2 size-1.5 shrink-0 rounded-full bg-muted-foreground/60"
              />
              <span>
                Type{" "}
                <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[0.85em] text-foreground">
                  /
                </code>{" "}
                on a new line to insert headings, tables, or callouts
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className="mt-2 size-1.5 shrink-0 rounded-full bg-muted-foreground/60"
              />
              <span>
                Switch to{" "}
                <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[0.85em] text-foreground">
                  .md
                </code>{" "}
                above to inspect the raw Markdown written to disk
              </span>
            </li>
          </ul>
        </div>
      </div>
    );
  }

  if (activePath === "Planning/Weekly Roadmap.md") {
    const items = [
      { label: "Gather project ideas", done: false },
      { label: "Turn the best idea into a short outline", done: false },
      { label: "Keep the plan in plain Markdown", done: true },
    ];

    return (
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <h3 className="font-heading text-2xl font-semibold tracking-[-0.025em] text-foreground">
            Weekly Roadmap
          </h3>
          <p className="text-[11px] text-muted-foreground">Planning · 3 tasks</p>
        </div>

        <div className="flex flex-col gap-2.5">
          <h4 className="font-heading text-sm font-semibold tracking-[-0.01em] text-foreground">
            This week
          </h4>
          <ul className="flex flex-col gap-2">
            {items.map((item) => (
              <li key={item.label} className="flex items-center gap-2.5 text-sm">
                {item.done ? (
                  <PikaIcon
                    icon={CheckTickSquareIcon}
                    className="size-4 shrink-0 text-brand-purple"
                    aria-hidden="true"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="size-4 shrink-0 rounded-[4px] border border-input bg-background"
                  />
                )}
                <span
                  className={cn(
                    item.done ? "text-muted-foreground line-through" : "text-foreground/85",
                  )}
                >
                  {item.label}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="border-t border-border pt-4 text-sm text-muted-foreground">
          Related: <WikiLinkChip label="Welcome to Threadboard" onNavigate={onNavigate} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <h3 className="font-heading text-2xl font-semibold tracking-[-0.025em] text-foreground">
          Canvas &amp; Blocks
        </h3>
        <p className="text-[11px] text-muted-foreground">Ideas · linked note</p>
      </div>

      <p className="max-w-[56ch] text-sm leading-relaxed text-foreground/85">
        Break a big idea into smaller pieces, then connect related notes with{" "}
        <WikiLinkChip label="Welcome to Threadboard" onNavigate={onNavigate} />.
      </p>

      <div className="flex items-start gap-3 rounded-lg border border-border bg-surface/65 p-3.5 text-sm leading-relaxed text-foreground/85">
        <PikaIcon
          icon={LockCloseIcon}
          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <p>
          Markdown remains readable and editable outside Threadboard—open the same folder in
          Obsidian, VS Code, or any text editor at any time.
        </p>
      </div>
    </div>
  );
}

function SourceCodeView({ content }: { content: string }) {
  const lines = content.split("\n");
  return (
    <pre className="overflow-x-auto font-mono text-[12px] leading-[1.7] text-foreground/85">
      <code>
        {lines.map((line, index) => (
          <span key={index} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-3">
            <span
              aria-hidden="true"
              className="text-right text-muted-foreground/75 select-none tabular-nums"
            >
              {index + 1}
            </span>
            <span className="whitespace-pre-wrap break-words">{line || " "}</span>
          </span>
        ))}
      </code>
    </pre>
  );
}

interface VaultWorkspacePreviewProps {
  vaultLabel?: string;
  compact?: boolean;
  className?: string;
}

/**
 * Authentic interactive preview of a local Threadboard vault: browse files,
 * follow [[wikilinks]], inspect `.threadboard/config.json`, and toggle between
 * rendered blocks and raw Markdown source.
 */
export function VaultWorkspacePreview({
  vaultLabel = "sample-vault",
  compact = false,
  className,
}: VaultWorkspacePreviewProps) {
  const [activePath, setActivePath] = React.useState<PreviewFilePath>(SAMPLE_VAULT_FILES[0].path);
  const [viewMode, setViewMode] = React.useState<"rendered" | "source">("rendered");

  const isConfig = activePath === SAMPLE_CONFIG_PATH;
  const activeMarkdown = SAMPLE_VAULT_FILES.find((file) => file.path === activePath);
  const rawContent = isConfig ? SAMPLE_CONFIG_CONTENT : (activeMarkdown?.content ?? "");
  const effectiveMode = isConfig ? "source" : viewMode;

  const groupedFolders = ["Planning", "Ideas", ".threadboard"] as const;
  const rootEntries = EXPLORER_ENTRIES.filter((entry) => !entry.folder);

  const renderEntryButton = (entry: ExplorerEntry, indented = false) => {
    const isActive = activePath === entry.path;
    return (
      <button
        key={entry.path}
        type="button"
        aria-pressed={isActive}
        onClick={() => setActivePath(entry.path)}
        className={cn(
          "group flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:min-h-10",
          indented && "pl-5",
          isActive
            ? "bg-sidebar-accent font-medium text-foreground"
            : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-foreground",
        )}
      >
        <PikaIcon
          icon={entry.kind === "config" ? CodeIcon : File02Icon}
          className={cn(
            "size-3.5 shrink-0 transition-colors",
            isActive ? "text-brand-purple" : "text-muted-foreground group-hover:text-foreground/70",
          )}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1 truncate">{entry.label}</span>
      </button>
    );
  };

  return (
    <div
      className={cn(
        "flex min-h-0 flex-1 flex-col overflow-hidden bg-sidebar",
        compact && "rounded-lg border border-border",
        className,
      )}
    >
      {/* Top breadcrumb + view mode switcher */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-3.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
          <PikaIcon icon={FolderIcon} className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden truncate text-foreground/80 sm:inline">{vaultLabel}</span>
          <span aria-hidden="true" className="hidden text-muted-foreground/50 sm:inline">
            /
          </span>
          <span className="truncate sm:hidden">{activePath.split("/").pop()}</span>
          <span className="hidden truncate sm:inline">{activePath}</span>
        </div>

        {isConfig ? (
          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">JSON</span>
        ) : (
          <fieldset
            aria-label="Preview format"
            className="inline-flex min-w-0 shrink-0 items-center rounded-md border border-border bg-background p-0.5"
          >
            <button
              type="button"
              aria-pressed={effectiveMode === "rendered"}
              onClick={() => setViewMode("rendered")}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1 rounded-[4px] px-2 py-1 text-[11px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                effectiveMode === "rendered"
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <PikaIcon icon={EyeOnIcon} className="size-3" aria-hidden="true" />
              <span>Note</span>
            </button>
            <button
              type="button"
              aria-pressed={effectiveMode === "source"}
              onClick={() => setViewMode("source")}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1 rounded-[4px] px-2 py-1 text-[11px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                effectiveMode === "source"
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <PikaIcon icon={CodeIcon} className="size-3" aria-hidden="true" />
              <span>.md</span>
            </button>
          </fieldset>
        )}
      </div>

      {/* Explorer + document sheet */}
      <div
        className={cn(
          "grid min-h-0 flex-1",
          compact
            ? "grid-cols-1 md:grid-cols-[13.5rem_minmax(0,1fr)]"
            : "grid-cols-1 xl:grid-cols-[15rem_minmax(0,1fr)]",
        )}
      >
        <nav
          aria-label="Sample vault files"
          className={cn(
            "flex flex-col gap-0.5 border-border bg-sidebar p-2.5",
            compact ? "border-b md:border-r md:border-b-0" : "border-b xl:border-r xl:border-b-0",
          )}
        >
          <p className="px-2 pt-1 pb-1.5 text-[11px] font-medium text-muted-foreground">
            Illustrative folder
          </p>
          {rootEntries.map((entry) => renderEntryButton(entry))}

          {groupedFolders.map((folder) => {
            const folderEntries = EXPLORER_ENTRIES.filter((entry) => entry.folder === folder);
            return (
              <div key={folder} className="mt-2 flex flex-col gap-0.5">
                <div className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium text-muted-foreground">
                  <PikaIcon
                    icon={FolderIcon}
                    className="size-3 shrink-0 opacity-75"
                    aria-hidden="true"
                  />
                  <span className="truncate">{folder}</span>
                </div>
                {folderEntries.map((entry) => renderEntryButton(entry, true))}
              </div>
            );
          })}
        </nav>

        <article
          key={`${activePath}-${effectiveMode}`}
          className="min-h-[16rem] min-w-0 flex-1 overflow-y-auto bg-background p-6 transition-opacity duration-200 starting:opacity-0 motion-reduce:transition-none sm:p-7"
        >
          {effectiveMode === "source" ? (
            <SourceCodeView content={rawContent} />
          ) : (
            <RenderedDocument
              activePath={activePath as SampleMarkdownPath}
              onNavigate={setActivePath}
            />
          )}
        </article>
      </div>

      {/* Subtle footer note */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-t border-border px-3.5 text-[11px] text-muted-foreground sm:px-4">
        <span>Sample preview — no folder access required</span>
        <span className="hidden font-mono sm:inline">UTF-8</span>
      </div>
    </div>
  );
}

/**
 * Compact dialog trigger for smaller screens where the side-by-side live
 * vault preview is collapsed.
 */
export function SampleVaultPreview({
  className,
  vaultLabel = "sample-vault",
}: {
  className?: string;
  vaultLabel?: string;
}) {
  const [open, setOpen] = React.useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none lg:min-h-10",
          className,
        )}
      >
        <PikaIcon icon={File02Icon} className="size-4 text-muted-foreground" aria-hidden="true" />
        <span>Preview sample vault</span>
        <PikaIcon
          icon={ArrowRightIcon}
          className="size-3.5 text-muted-foreground"
          aria-hidden="true"
        />
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[min(42rem,calc(100dvh-2rem))] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Explore a sample vault</DialogTitle>
            <DialogDescription>
              Browse illustrative Markdown files and toggle between the rendered note and raw file
              source.
            </DialogDescription>
          </DialogHeader>
          <VaultWorkspacePreview compact vaultLabel={vaultLabel} className="mt-1 min-h-[24rem]" />
        </DialogContent>
      </Dialog>
    </>
  );
}
