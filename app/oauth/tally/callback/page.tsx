"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { AlertCircleIcon, RefreshIcon } from "@pikaicons/core-free";

import { completeTallyOAuth } from "@/lib/integrations/tally/client";

export default function TallyOAuthCallbackPage() {
  const [error, setError] = React.useState<string | null>(null);
  const started = React.useRef(false);

  React.useEffect(() => {
    if (started.current) return;
    started.current = true;

    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const state = params.get("state") ?? "";
    const oauthError = params.get("error");
    if (oauthError) {
      const message = params.get("error_description") || "Tally sign-in was cancelled or denied.";
      void Promise.resolve().then(() => setError(message));
      return;
    }
    if (!code) {
      void Promise.resolve().then(() => setError("Tally did not return an authorization code."));
      return;
    }

    void completeTallyOAuth(code, state)
      .then(() => {
        window.location.replace("/");
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Could not finish Tally sign-in.");
      });
  }, []);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md items-center justify-center px-6">
      <div className="w-full rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
        {error ? (
          <>
            <PikaIcon
              icon={AlertCircleIcon}
              className="mx-auto size-6 text-destructive"
              aria-hidden="true"
            />
            <h1 className="mt-3 text-base font-semibold text-foreground">
              Tally connection failed
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">{error}</p>
          </>
        ) : (
          <>
            <PikaIcon
              icon={RefreshIcon}
              className="mx-auto size-6 animate-spin text-brand-purple"
              aria-hidden="true"
            />
            <h1 className="mt-3 text-base font-semibold text-foreground">Connecting to Tally…</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Finish one-time sign-in and return to Threadboard.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
