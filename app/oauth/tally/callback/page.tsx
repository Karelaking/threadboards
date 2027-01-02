"use client";

import * as React from "react";
import Link from "next/link";
import { PikaIcon } from "@pikaicons/react";
import { AlertCircleIcon, RefreshIcon } from "@pikaicons/core-free";

import { BrandLogo } from "@/components/shared/brand-logo";
import { buttonVariants } from "@/components/ui/button";
import { completeTallyOAuth } from "@/lib/integrations/tally/client";
import { isStaticAppTarget } from "@/lib/platform";
import { cn } from "cn";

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
        window.location.replace(isStaticAppTarget() ? "/" : "/home");
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Could not finish Tally sign-in.");
      });
  }, []);

  const returnHref = isStaticAppTarget() ? "/" : "/home";

  return (
    <main className="flex min-h-dvh w-full items-center justify-center bg-background px-5 py-12 text-foreground">
      <div className="flex w-full max-w-sm flex-col items-center gap-5 rounded-xl border border-border bg-card p-6 text-center sm:p-7">
        <BrandLogo size={28} priority className="size-7 rounded-md ring-border/40" />

        {error ? (
          <>
            <div className="flex flex-col items-center gap-2">
              <PikaIcon
                icon={AlertCircleIcon}
                className="size-5 text-destructive"
                aria-hidden="true"
              />
              <h1 className="font-heading text-base font-semibold tracking-[-0.015em] text-foreground">
                Tally connection failed
              </h1>
              <p className="text-xs leading-relaxed text-muted-foreground">{error}</p>
            </div>
            <Link
              href={returnHref}
              className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-10 px-4")}
            >
              Back to workspace
            </Link>
          </>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <PikaIcon
              icon={RefreshIcon}
              className="size-5 animate-spin text-brand-purple motion-reduce:animate-none"
              aria-hidden="true"
            />
            <h1 className="font-heading text-base font-semibold tracking-[-0.015em] text-foreground">
              Connecting to Tally…
            </h1>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Finishing one-time sign-in and returning to Threadboard.
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
