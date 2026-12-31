import * as React from "react";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import { RootProvider } from "fumadocs-ui/provider/next";

import { BrandLogo } from "@/components/shared/brand-logo";
import { source } from "@/lib/source";

import "./docs.css";

export default function DocsRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <RootProvider theme={{ enabled: false }}>
      <DocsLayout
        tree={source.pageTree}
        nav={{
          title: (
            <span className="inline-flex items-center gap-2 font-heading text-sm font-semibold tracking-tight text-foreground">
              <BrandLogo size={22} className="size-5.5 rounded-full" />
              <span>Threadboard Help</span>
            </span>
          ),
          url: "/docs",
        }}
        links={[
          { text: "Home", url: "/" },
          { text: "Open vault", url: "/home" },
        ]}
        sidebar={{
          defaultOpenLevel: 1,
        }}
      >
        {children}
      </DocsLayout>
    </RootProvider>
  );
}
