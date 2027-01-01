"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { LayerThreeIcon, MapIcon, PlusIcon } from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";

export interface EmptyCanvasStateProps {
  vaultName: string;
  onCreateCanvas: () => void;
  onOpenGraphMap: () => void;
}

/** Empty state shown on `/canvas` when the vault has no `.excalidraw.md` files yet. */
export function EmptyCanvasState({
  vaultName,
  onCreateCanvas,
  onOpenGraphMap,
}: EmptyCanvasStateProps) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-5 px-6 py-12 text-center">
      <span className="flex size-11 items-center justify-center rounded-xl border border-border bg-surface text-muted-foreground">
        <PikaIcon icon={LayerThreeIcon} className="size-5" aria-hidden="true" />
      </span>
      <div className="max-w-sm space-y-1.5">
        <h1
          id="workspace-content"
          tabIndex={-1}
          className="font-heading text-lg font-semibold tracking-tight text-foreground outline-none"
        >
          No canvas yet
        </h1>
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          Create an infinite canvas stored as an{" "}
          <code className="font-mono text-[12px] text-foreground">.excalidraw.md</code> file inside{" "}
          <strong className="font-medium text-foreground">{vaultName}</strong> and link notes
          bidirectionally.
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button
          type="button"
          size="sm"
          onClick={onCreateCanvas}
          className="h-8 gap-1.5 rounded-lg bg-primary px-3.5 text-[13px] font-medium text-primary-foreground hover:bg-primary/90"
        >
          <PikaIcon
            data-icon="inline-start"
            icon={PlusIcon}
            className="size-3.5"
            aria-hidden="true"
          />
          <span>New canvas</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onOpenGraphMap}
          className="h-8 gap-1.5 rounded-lg px-3 text-[13px] text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <PikaIcon
            data-icon="inline-start"
            icon={MapIcon}
            className="size-3.5"
            aria-hidden="true"
          />
          <span>Vault map</span>
        </Button>
      </div>
    </div>
  );
}
