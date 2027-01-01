"use client";

import * as React from "react";
import Link from "next/link";
import { PikaIcon } from "@pikaicons/react";
import { File02Icon } from "@pikaicons/core-free";

import { BrandLogo } from "@/components/shared/brand-logo";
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

export function OnboardingTopBar({ onCancel }: { onCancel?: () => void }) {
  const isAppBuild = React.useSyncExternalStore(
    EMPTY_SUBSCRIBE,
    isStaticAppTarget,
    () => process.env.NEXT_PUBLIC_BUILD_TARGET === "tauri",
  );
  return (
    <header className="site-container relative z-10 flex w-full items-center justify-between gap-3 pt-1">
      {isAppBuild ? (
        <div
          aria-label="Threadboard"
          className="macos-glass flex h-10 items-center rounded-full px-2.5 text-foreground"
        >
          <BrandLogo size={28} priority className="size-7 rounded-full" />
        </div>
      ) : (
        <Link
          href="/"
          aria-label="Threadboard — back to the landing page"
          className="macos-glass flex h-10 items-center rounded-full px-2.5 text-foreground transition-colors hover:bg-card/45 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <BrandLogo size={28} priority className="size-7 rounded-full" />
        </Link>
      )}
      {onCancel && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onCancel}
          className="h-9 rounded-full px-3 text-xs text-muted-foreground hover:text-foreground"
        >
          Back to workspace
        </Button>
      )}
    </header>
  );
}

export const SAMPLE_VAULT_FILES = [
  {
    path: "Welcome to Threadboard.md",
    title: "Welcome to Threadboard",
    content: `# Welcome to Threadboard\n\nA small sample vault to explore how Threadboard turns portable Markdown into editable blocks.\n\n## Try it out\n\n- Type [[ to link a related note\n- Use / on a new line to insert a block\n- Your real notes stay in the local folder you choose`,
  },
  {
    path: "Planning/Weekly Roadmap.md",
    title: "Weekly Roadmap",
    content: `# Weekly Roadmap\n\n## This week\n\n- [ ] Gather project ideas\n- [ ] Turn the best idea into a short outline\n- [x] Keep the plan in plain Markdown\n\nRelated: [[Welcome to Threadboard]]`,
  },
  {
    path: "Ideas/Canvas & Blocks.md",
    title: "Canvas & Blocks",
    content: `# Canvas & Blocks\n\nBreak a big idea into smaller pieces, then connect related notes with [[Welcome to Threadboard]].\n\n> [!TIP]\n> Markdown remains readable and portable outside Threadboard, too.`,
  },
] as const;

export function SampleVaultPreview() {
  const [open, setOpen] = React.useState(false);
  const [activePath, setActivePath] = React.useState<(typeof SAMPLE_VAULT_FILES)[number]["path"]>(
    SAMPLE_VAULT_FILES[0].path,
  );
  const activeFile = SAMPLE_VAULT_FILES.find((file) => file.path === activePath)!;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="lg"
        onClick={() => setOpen(true)}
        className="min-h-11 w-full rounded-full border-border/80 bg-surface/50"
      >
        <PikaIcon
          data-icon="inline-start"
          icon={File02Icon}
          className="size-4"
          aria-hidden="true"
        />
        <span>Preview a sample vault</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[min(42rem,calc(100dvh-2rem))] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Explore a sample vault</DialogTitle>
            <DialogDescription>
              Browse a few example Markdown files. This preview is read-only and does not need
              folder access.
            </DialogDescription>
          </DialogHeader>
          <div className="grid min-h-0 gap-4 md:grid-cols-[minmax(12rem,0.8fr)_minmax(0,1.6fr)]">
            <nav aria-label="Sample vault files" className="flex flex-col gap-1">
              {SAMPLE_VAULT_FILES.map((file) => (
                <button
                  key={file.path}
                  type="button"
                  aria-pressed={activePath === file.path}
                  onClick={() => setActivePath(file.path)}
                  className={`flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple ${
                    activePath === file.path
                      ? "bg-brand-purple-soft font-medium text-brand-purple"
                      : "text-muted-foreground hover:bg-surface hover:text-foreground"
                  }`}
                >
                  <PikaIcon icon={File02Icon} className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 truncate">{file.path}</span>
                </button>
              ))}
            </nav>
            <article className="min-w-0 rounded-xl border border-border bg-background p-4">
              <p className="mb-3 truncate font-mono text-[11px] text-muted-foreground">
                {activeFile.path}
              </p>
              <h3 className="mb-3 font-heading text-lg font-semibold text-foreground">
                {activeFile.title}
              </h3>
              <pre className="max-h-72 overflow-auto whitespace-pre-wrap font-mono text-xs leading-relaxed text-foreground/85">
                {activeFile.content}
              </pre>
            </article>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Obsidian-like Vault onboarding view: connects a real local drive folder via the File System
 * Access API and initializes the site-managed `.threadboard/config.json` file on disk.
 */
