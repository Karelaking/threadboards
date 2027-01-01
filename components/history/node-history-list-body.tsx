"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { DeleteDustbin01Icon } from "@pikaicons/core-free";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  formatBytes,
  formatTimestamp,
  formatWordCount,
  type NodeHistoryState,
} from "@/components/history/use-node-history-state";
import { cn } from "cn";

export function NodeHistoryListBody({
  state,
  filePath,
  useMobileSelect = false,
}: {
  state: NodeHistoryState;
  filePath: string;
  useMobileSelect?: boolean;
}) {
  const {
    entries,
    diskAvailable,
    loading,
    error,
    selectedHash,
    statusMessage,
    saving,
    snapshotLabel,
    setSnapshotLabel,
    setSelectedHash,
    selectVersion,
    saveVersion,
    deleteVersion,
  } = state;

  return (
    <>
      <div className="shrink-0 border-b border-border/70 px-3 py-2.5 sm:px-3.5">
        <p className="truncate font-mono text-[11px] text-muted-foreground" title={filePath}>
          {filePath}
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void saveVersion();
          }}
          className="mt-2 flex items-center gap-1.5"
        >
          <Input
            value={snapshotLabel}
            onChange={(e) => setSnapshotLabel(e.target.value)}
            placeholder="Name this version…"
            aria-label="Version name"
            className="h-9 min-w-0 flex-1 text-xs md:h-8 pointer-coarse:min-h-10"
            disabled={!diskAvailable || saving}
          />
          <Button
            type="submit"
            size="sm"
            className="h-9 shrink-0 px-3.5 text-xs md:h-8 pointer-coarse:min-h-10"
            disabled={!diskAvailable || saving}
          >
            {saving ? "Saving…" : "Save"}
          </Button>
        </form>
      </div>

      {statusMessage && (
        <output className="block shrink-0 border-b border-border/60 bg-surface/60 px-3 py-1.5 text-[11px] text-muted-foreground">
          {statusMessage}
        </output>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {!diskAvailable ? (
          <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-xs text-muted-foreground">
            <span>{error ?? "Reconnect your vault folder to view or save versions."}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs pointer-coarse:min-h-10"
              onClick={() => void state.reload()}
            >
              Try again
            </Button>
          </div>
        ) : loading ? (
          <div className="px-4 py-8 text-center text-xs text-muted-foreground">
            Loading saved versions…
          </div>
        ) : entries.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-muted-foreground">
            No saved versions yet. Versions are captured automatically as you write.
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {entries.map((entry, idx) => {
              const active = entry.hash === selectedHash;
              return (
                <div
                  key={`${entry.hash}-${entry.timestamp}`}
                  className={cn(
                    "group flex items-start gap-2 rounded-lg border px-2.5 py-2 transition-colors",
                    active
                      ? "border-brand-purple/40 bg-brand-purple-soft/55"
                      : "border-transparent hover:bg-surface/75",
                  )}
                >
                  <button
                    type="button"
                    onClick={() =>
                      useMobileSelect ? selectVersion(entry.hash) : setSelectedHash(entry.hash)
                    }
                    aria-pressed={active}
                    className="min-w-0 flex-1 cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-brand-purple pointer-coarse:min-h-10"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-medium text-foreground">
                        {formatTimestamp(entry.timestamp)}
                      </span>
                      {idx === 0 && !entry.label && (
                        <Badge variant="secondary" className="px-1.5 py-0 text-[11px]">
                          Latest
                        </Badge>
                      )}
                      {entry.label && (
                        <Badge className="bg-brand-purple-soft px-1.5 py-0 text-[11px] font-medium text-brand-purple">
                          {entry.label}
                        </Badge>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground tabular-nums">
                      <span>{formatWordCount(entry.wordCount)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatBytes(entry.size)}</span>
                    </div>
                  </button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Delete version from ${formatTimestamp(entry.timestamp)}`}
                    onClick={() => void deleteVersion(entry.hash)}
                    className="shrink-0 opacity-60 hover:text-destructive hover:opacity-100 pointer-coarse:min-h-10 pointer-coarse:min-w-10"
                  >
                    <PikaIcon icon={DeleteDustbin01Icon} aria-hidden="true" />
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-border/70 px-3 py-2 text-[11px] text-muted-foreground">
        Saved privately on this device
      </div>
    </>
  );
}

/** Main page area: calm, non-technical visual comparison between two versions of a file. */
