"use client";

import * as React from "react";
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
import { cn } from "cn";

export function SettingsTallyPanel({ active = true }: { active?: boolean }) {
  const [auth, setAuth] = React.useState<TallyStoredAuth>(() => readTallyAuth());
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!active) return;
    void connectTallyWithStoredAuth()
      .then(setAuth)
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
              className={cn("size-4", connected ? "text-success" : "text-muted-foreground")}
              aria-hidden="true"
            />
            <h3 className="text-sm font-medium text-foreground">
              {connected ? "Connected to Tally" : "Connect Tally"}
            </h3>
          </div>
          <p className="mt-1 max-w-[62ch] text-xs leading-relaxed text-muted-foreground">
            {connected
              ? displayName
                ? `Signed in as ${displayName}.`
                : "Your Tally account is connected on this device."
              : "Sign in once in your browser. Threadboard does not ask for or store an API key."}
          </p>
        </div>

        {connected ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleDisconnect}
            className="h-9 shrink-0 text-xs pointer-coarse:min-h-10"
          >
            Disconnect
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => void handleConnect()}
            className="h-9 shrink-0 gap-1.5 rounded-lg bg-brand-purple px-3 text-xs text-brand-purple-foreground hover:bg-brand-purple/90 pointer-coarse:min-h-10"
          >
            {busy ? (
              <PikaIcon icon={RefreshIcon} className="size-3.5 animate-spin" aria-hidden="true" />
            ) : null}
            Continue with Tally
          </Button>
        )}
      </div>

      <div className="py-5">
        <h3 className="text-sm font-medium text-foreground">How form sync works</h3>
        <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-muted-foreground">
          <li>
            • Publishing stays local-first: the form definition is stored in the existing database
            file.
          </li>
          <li>• Tally hosts the public form and stores respondent answers.</li>
          <li>
            • Responses are pulled into ordinary database rows; no central Threadboard database is
            created.
          </li>
        </ul>
      </div>

      {error ? (
        <div className="flex items-start gap-2 py-4 text-xs text-destructive">
          <PikaIcon
            icon={AlertCircleIcon}
            className="mt-0.5 size-3.5 shrink-0"
            aria-hidden="true"
          />
          <span>{error}</span>
        </div>
      ) : null}

      {notice ? (
        <div className="flex items-start gap-2 py-4 text-xs text-success">
          <PikaIcon
            icon={CheckTickCircleIcon}
            className="mt-0.5 size-3.5 shrink-0"
            aria-hidden="true"
          />
          <span>{notice}</span>
        </div>
      ) : null}
    </div>
  );
}
