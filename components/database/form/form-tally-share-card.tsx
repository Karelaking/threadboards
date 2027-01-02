"use client";

import * as React from "react";
import { cn } from "cn";
import { PikaIcon } from "@pikaicons/react";
import {
  AlertCircleIcon,
  CheckTickCircleIcon,
  CopyIcon,
  ExternalLinkSquareIcon,
  EyeOffIcon,
  EyeOnIcon,
  LinkChainHorizontalIcon,
  PencilEditIcon,
  RefreshIcon,
} from "@pikaicons/core-free";

import { Button, buttonVariants } from "@/components/ui/button";
import type { DbFormConfig, DbRow, DbView, ModusDatabaseDoc } from "@/lib/db/db.types";
import {
  getValidAccessToken,
  TallyApiError,
  tallyCreateForm,
  tallyListSubmissions,
  tallyPatchForm,
} from "@/lib/integrations/tally/client";
import {
  buildTallyFormFromDatabase,
  buildTallySettingsFromForm,
} from "@/lib/integrations/tally/map-form";
import { mapTallySubmissionsToRows } from "@/lib/integrations/tally/map-submission";
import { sanitizeVaultUrl } from "@/lib/utils";

function formatSyncTimestamp(iso?: string): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace("T", " ");
  }
}

export interface UseTallyFormActionsOptions {
  doc: ModusDatabaseDoc;
  view: DbView;
  formConfig: DbFormConfig;
  updateFormConfig: (patch: Partial<DbFormConfig>) => void;
  onImportTallyRows?: (rows: DbRow[]) => void;
  onLiveStatus?: (message: string) => void;
}

export function useTallyFormActions({
  doc,
  view,
  formConfig,
  updateFormConfig,
  onImportTallyRows,
  onLiveStatus,
}: UseTallyFormActionsOptions) {
  const [busy, setBusy] = React.useState<"publish" | "sync" | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [showEmbed, setShowEmbed] = React.useState(false);
  const copyTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const tally = formConfig.tally;
  const safePublicUrl = tally?.publicUrl ? sanitizeVaultUrl(tally.publicUrl) : null;
  const safeEditUrl = tally?.formId
    ? `https://tally.so/forms/${encodeURIComponent(tally.formId)}/edit`
    : null;
  const safeEmbedUrl = tally?.formId
    ? `https://tally.so/embed/${encodeURIComponent(tally.formId)}?alignLeft=1&hideTitle=1&transparentBackground=1`
    : null;

  const handlePublish = React.useCallback(async () => {
    setBusy("publish");
    setError(null);
    setNotice(null);
    try {
      if (!(await getValidAccessToken())) {
        throw new Error("Connect your Tally account in Settings → Forms before publishing.");
      }

      const built = buildTallyFormFromDatabase(doc, view);
      const title = formConfig.title?.trim() || doc.title || "Untitled form";
      const settings = buildTallySettingsFromForm(formConfig);
      const previousTally = formConfig.tally;
      const remote = previousTally?.formId
        ? await tallyPatchForm(previousTally.formId, {
            name: title,
            status: "PUBLISHED",
            blocks: built.blocks,
            settings,
          })
        : await tallyCreateForm({
            name: title,
            status: "PUBLISHED",
            blocks: built.blocks,
            settings,
          });
      const formId = remote.id?.trim();
      if (!formId) throw new Error("Tally published the form but returned no form ID.");

      const publicUrl =
        remote.publicUrl ?? remote.shareUrl ?? `https://tally.so/r/${encodeURIComponent(formId)}`;
      updateFormConfig({
        tally: {
          ...previousTally,
          formId,
          publicUrl,
          embedUrl: `https://tally.so/embed/${encodeURIComponent(formId)}`,
          status: "PUBLISHED",
          questionMap: built.questionMap,
        },
      });
      const message = previousTally?.formId
        ? "Tally form updated and ready to share."
        : "Form published to Tally. Copy the link to share it.";
      setNotice(message);
      onLiveStatus?.(message);
    } catch (err) {
      const message =
        err instanceof TallyApiError || err instanceof Error
          ? err.message
          : "Could not publish the form to Tally.";
      setError(message);
      onLiveStatus?.(message);
    } finally {
      setBusy(null);
    }
  }, [doc, formConfig, onLiveStatus, updateFormConfig, view]);

  const handleSyncResponses = React.useCallback(
    async (silent = false) => {
      if (!tally?.formId || !onImportTallyRows) return;
      if (!silent) {
        setBusy("sync");
        setError(null);
        setNotice(null);
      }
      try {
        if (!(await getValidAccessToken())) {
          if (!silent) {
            throw new Error("Connect your Tally account in Settings → Forms to sync responses.");
          }
          return;
        }
        const page = await tallyListSubmissions(tally.formId, {
          limit: 100,
          filter: "completed",
        });
        const imported = mapTallySubmissionsToRows({
          doc,
          page,
          formId: tally.formId,
          questionMap: tally.questionMap,
        });
        if (imported.rows.length > 0) {
          onImportTallyRows(imported.rows);
        }
        updateFormConfig({
          tally: {
            ...tally,
            lastSyncAt: new Date().toISOString(),
            ...(imported.lastSubmissionId ? { lastSubmissionId: imported.lastSubmissionId } : {}),
          },
        });
        const message =
          imported.rows.length === 0
            ? "Already up to date — no new responses."
            : `Imported ${imported.rows.length} new response${imported.rows.length === 1 ? "" : "s"}.`;
        setNotice(message);
        onLiveStatus?.(message);
      } catch (err) {
        if (!silent) {
          const message =
            err instanceof TallyApiError || err instanceof Error
              ? err.message
              : "Could not sync Tally responses.";
          setError(message);
          onLiveStatus?.(message);
        }
      } finally {
        if (!silent) setBusy(null);
      }
    },
    [doc, onImportTallyRows, onLiveStatus, tally, updateFormConfig],
  );

  const handleCopyLink = React.useCallback(async () => {
    if (!safePublicUrl) return;
    setError(null);
    try {
      await navigator.clipboard.writeText(safePublicUrl);
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
      setNotice("Public link copied.");
      onLiveStatus?.("Public form link copied.");
    } catch {
      setError("Could not copy the link. Select and copy the URL manually.");
      onLiveStatus?.("Could not copy the public form link.");
    }
  }, [onLiveStatus, safePublicUrl]);

  // Listen for Tally iframe submission events (strictly origin-checked) to auto-sync new rows.
  React.useEffect(() => {
    if (!showEmbed || !tally?.formId || !onImportTallyRows) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== "https://tally.so") return;
      let payload: unknown = event.data;
      if (typeof payload === "string") {
        try {
          payload = JSON.parse(payload);
        } catch {
          return;
        }
      }
      if (!payload || typeof payload !== "object") return;
      const eventName = (payload as { event?: unknown }).event;
      if (eventName === "Tally.FormSubmitted") {
        void handleSyncResponses(true);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [handleSyncResponses, onImportTallyRows, showEmbed, tally?.formId]);

  return {
    tally,
    busy,
    error,
    notice,
    copied,
    showEmbed,
    setShowEmbed,
    safePublicUrl,
    safeEditUrl,
    safeEmbedUrl,
    handlePublish,
    handleSyncResponses,
    handleCopyLink,
  };
}

export type TallyFormActions = ReturnType<typeof useTallyFormActions>;

/**
 * Compact header controls rendered in the Form view tab strip when published.
 */
export function FormTallyQuickActions({ actions }: { actions: TallyFormActions }) {
  if (!actions.safePublicUrl) return null;
  return (
    <>
      <a
        href={actions.safePublicUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(
          buttonVariants({ variant: "ghost", size: "sm" }),
          "h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground",
        )}
      >
        <PikaIcon icon={ExternalLinkSquareIcon} className="size-3.5" aria-hidden="true" />
        <span>Open</span>
      </a>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => void actions.handleCopyLink()}
        className="h-8 gap-1.5 text-xs"
      >
        <PikaIcon
          icon={actions.copied ? CheckTickCircleIcon : CopyIcon}
          className={cn("size-3.5", actions.copied && "text-success")}
          aria-hidden="true"
        />
        <span>{actions.copied ? "Copied" : "Copy link"}</span>
      </Button>
    </>
  );
}

/**
 * Calm hairline Tally publishing, response-sync, and inline respondent embed
 * panel styled to match Threadboard's light/dark editor surfaces.
 */
export function FormTallyShareCard({
  actions,
  canSyncResponses,
}: {
  actions: TallyFormActions;
  canSyncResponses: boolean;
}) {
  const {
    tally,
    busy,
    error,
    notice,
    copied,
    showEmbed,
    setShowEmbed,
    safePublicUrl,
    safeEditUrl,
    safeEmbedUrl,
    handlePublish,
    handleSyncResponses,
    handleCopyLink,
  } = actions;

  const isPublished = Boolean(tally?.formId && safePublicUrl);
  const lastSyncLabel = formatSyncTimestamp(tally?.lastSyncAt);

  return (
    <section
      aria-label="Tally form sharing"
      className="flex flex-col divide-y divide-border rounded-xl border border-border bg-card"
    >
      {/* Header + Publish Action */}
      <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-heading text-sm font-semibold tracking-[-0.01em] text-foreground">
              Share with Tally
            </h3>
            {isPublished && (
              <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] font-medium text-foreground/80">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-success" />
                Live
              </span>
            )}
          </div>
          <p className="mt-1 max-w-[60ch] text-xs leading-relaxed text-muted-foreground">
            {isPublished
              ? "Your local fields stay the source of truth. Push updates to refresh the public link."
              : "Publish this form to Tally for a shareable link. Connect once in Settings → Forms."}
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          disabled={busy !== null}
          onClick={() => void handlePublish()}
          className="h-9 shrink-0 cursor-pointer gap-1.5 rounded-lg bg-brand-purple px-3.5 text-xs font-medium text-brand-purple-foreground transition-colors hover:bg-brand-purple/90 disabled:opacity-55 pointer-coarse:min-h-11"
        >
          {busy === "publish" && (
            <PikaIcon
              icon={RefreshIcon}
              className="size-3.5 animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
          )}
          <span>
            {busy === "publish"
              ? "Publishing…"
              : tally?.formId
                ? "Update on Tally"
                : "Publish to Tally"}
          </span>
        </Button>
      </div>

      {/* Published Link Bar */}
      {isPublished && safePublicUrl && (
        <div className="flex flex-col gap-3 px-4 py-3.5 sm:px-5">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-surface/65 px-3 py-2">
              <PikaIcon
                icon={LinkChainHorizontalIcon}
                className="size-3.5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <a
                href={safePublicUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 flex-1 truncate font-mono text-xs text-foreground hover:text-brand-purple hover:underline hover:underline-offset-4"
              >
                {safePublicUrl}
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleCopyLink()}
                className="h-9 cursor-pointer gap-1.5 px-3 text-xs pointer-coarse:min-h-10"
              >
                <PikaIcon
                  icon={copied ? CheckTickCircleIcon : CopyIcon}
                  className={cn("size-3.5", copied && "text-success")}
                  aria-hidden="true"
                />
                <span>{copied ? "Copied" : "Copy"}</span>
              </Button>

              <a
                href={safePublicUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  buttonVariants({ variant: "outline", size: "sm" }),
                  "h-9 gap-1.5 px-3 text-xs pointer-coarse:min-h-10",
                )}
              >
                <PikaIcon icon={ExternalLinkSquareIcon} className="size-3.5" aria-hidden="true" />
                <span>Open</span>
              </a>

              {safeEditUrl && (
                <a
                  href={safeEditUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    buttonVariants({ variant: "ghost", size: "sm" }),
                    "h-9 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground pointer-coarse:min-h-10",
                  )}
                >
                  <PikaIcon icon={PencilEditIcon} className="size-3.5" aria-hidden="true" />
                  <span>Edit on Tally</span>
                </a>
              )}
            </div>
          </div>

          {/* Sync + Inline Respondent Embed Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex flex-wrap items-center gap-2">
              {canSyncResponses && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() => void handleSyncResponses(false)}
                  className="h-8 cursor-pointer gap-1.5 px-2.5 text-xs text-foreground/85 hover:text-foreground pointer-coarse:min-h-10"
                >
                  <PikaIcon
                    icon={RefreshIcon}
                    className={cn(
                      "size-3.5",
                      busy === "sync" && "animate-spin motion-reduce:animate-none",
                    )}
                    aria-hidden="true"
                  />
                  <span>{busy === "sync" ? "Syncing…" : "Sync responses"}</span>
                </Button>
              )}

              {safeEmbedUrl && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-pressed={showEmbed}
                  onClick={() => setShowEmbed((prev) => !prev)}
                  className="h-8 cursor-pointer gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground pointer-coarse:min-h-10"
                >
                  <PikaIcon
                    icon={showEmbed ? EyeOffIcon : EyeOnIcon}
                    className="size-3.5"
                    aria-hidden="true"
                  />
                  <span>{showEmbed ? "Hide preview" : "Preview embed"}</span>
                </Button>
              )}
            </div>

            {lastSyncLabel && (
              <span className="text-[11px] text-muted-foreground tabular-nums">
                Synced {lastSyncLabel}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Inline Published Respondent Embed */}
      {isPublished && showEmbed && safeEmbedUrl && (
        <div className="bg-background p-3 sm:p-4">
          <div className="overflow-hidden rounded-lg border border-border bg-background">
            <iframe
              src={safeEmbedUrl}
              title={tally?.formId ? `Tally form preview (${tally.formId})` : "Tally form preview"}
              loading="lazy"
              sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
              className="h-[26rem] w-full border-0 bg-transparent"
            />
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            Submissions entered above go to Tally and auto-sync back into this database when
            completed.
          </p>
        </div>
      )}

      {/* Inline Feedback Banners */}
      {(error || notice) && (
        <div className="px-4 py-3 sm:px-5">
          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive"
            >
              <PikaIcon
                icon={AlertCircleIcon}
                className="mt-0.5 size-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>{error}</span>
            </div>
          ) : (
            <output className="flex items-start gap-2 rounded-lg border border-border bg-surface/65 px-3 py-2.5 text-xs text-foreground/85">
              <PikaIcon
                icon={CheckTickCircleIcon}
                className="mt-0.5 size-3.5 shrink-0 text-success"
                aria-hidden="true"
              />
              <span>{notice}</span>
            </output>
          )}
        </div>
      )}
    </section>
  );
}
