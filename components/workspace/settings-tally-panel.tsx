"use client";

import * as React from "react";
import { cn } from "cn";
import { PikaIcon } from "@pikaicons/react";
import { AlertCircleIcon, CheckTickCircleIcon, PinIcon, RefreshIcon } from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import {
  beginTallyOAuth,
  clearTallyAuth,
  connectTallyWithStoredAuth,
  readTallyAuth,
} from "@/lib/integrations/tally/client";
import type { TallyStoredAuth } from "@/lib/integrations/tally/types";

export function SettingsTallyPanel({ active = true }: { active?: boolean }) {
  const [auth, setAuth] = React.useState<TallyStoredAuth>(() => readTallyAuth());
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!active) return;
    const hadSavedSession = Boolean(readTallyAuth().tokens?.accessToken);
    void connectTallyWithStoredAuth()
      .then((nextAuth) => {
        setAuth(nextAuth);
        if (hadSavedSession && !nextAuth.tokens?.accessToken) {
          setNotice(
            "Tally publishing permissions changed. Continue with Tally again to reconnect.",
          );
        }
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Could not check the Tally connection.");
      });
  }, [active]);

  const handleConnect = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const url = await beginTallyOAuth();
      window.location.assign(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start Tally sign-in.");
      setBusy(false);
    }
  };

  const handleDisconnect = () => {
    clearTallyAuth();
    setAuth({});
    setError(null);
    setNotice("Tally disconnected from this device.");
  };

  const connected = Boolean(auth.tokens?.accessToken);
  const displayName = auth.user?.fullName || auth.user?.email || auth.user?.firstName || null;

  return (
    <div className="divide-y divide-border/70">
      <div className="flex flex-col gap-4 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <PikaIcon
              icon={connected ? CheckTickCircleIcon : PinIcon}
              className={cn(
                "size-4 shrink-0",
                connected ? "text-success" : "text-muted-foreground",
              )}
              aria-hidden="true"
            />
            <h3 className="font-heading text-sm font-semibold tracking-[-0.01em] text-foreground">
              {connected ? "Connected to Tally" : "Connect Tally"}
            </h3>
          </div>
          <p className="mt-1 max-w-[60ch] text-xs leading-relaxed text-muted-foreground">
            {connected
              ? displayName
                ? `Signed in as ${displayName}.`
                : "Your Tally account is connected on this device."
              : "Sign in once in your browser with OAuth. Threadboard does not ask for or store an API key."}
          </p>
        </div>

        {connected ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleDisconnect}
            className="h-9 shrink-0 cursor-pointer rounded-lg px-3.5 text-xs pointer-coarse:min-h-11"
          >
            Disconnect
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => void handleConnect()}
            className="h-9 shrink-0 cursor-pointer gap-1.5 rounded-lg bg-brand-purple px-3.5 text-xs font-medium text-brand-purple-foreground transition-colors hover:bg-brand-purple/90 disabled:opacity-55 pointer-coarse:min-h-11"
          >
            {busy && (
              <PikaIcon
                icon={RefreshIcon}
                className="size-3.5 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            )}
            <span>{busy ? "Redirecting…" : "Continue with Tally"}</span>
          </Button>
        )}
      </div>

      <div className="py-5">
        <h3 className="font-heading text-sm font-semibold tracking-[-0.01em] text-foreground">
          How form sync works
        </h3>
        <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-muted-foreground">
          <li className="flex items-start gap-2.5">
            <span
              aria-hidden="true"
              className="mt-1.5 size-1.5 shrink-0 rounded-full bg-muted-foreground/55"
            />
            <span>Form fields stay local-first inside your existing database file.</span>
          </li>
          <li className="flex items-start gap-2.5">
            <span
              aria-hidden="true"
              className="mt-1.5 size-1.5 shrink-0 rounded-full bg-muted-foreground/55"
            />
            <span>Tally hosts the public share link and embedded respondent form.</span>
          </li>
          <li className="flex items-start gap-2.5">
            <span
              aria-hidden="true"
              className="mt-1.5 size-1.5 shrink-0 rounded-full bg-muted-foreground/55"
            />
            <span>
              Responses sync back into regular database rows with deduplication—no central
              Threadboard server is involved.
            </span>
          </li>
        </ul>
      </div>

      {(error || notice) && (
        <div className="py-4">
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
    </div>
  );
}
