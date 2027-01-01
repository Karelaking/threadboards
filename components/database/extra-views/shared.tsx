"use client";

import * as React from "react";

import { isModusAssetUrl } from "@/lib/modus-media";
import type {
  DbExternalDbMap,
  DbOptionColor,
  DbPerson,
  DbProperty,
  DbPropValue,
  DbRow,
  DbSelectOption,
  DbView,
  ModusDatabaseDoc,
} from "@/lib/modus-db";
import type { FxValue } from "@/lib/modus-db-formula";
import { resolveVaultAssetUrl, type VaultFileRecord } from "@/lib/modus-vault";

export interface SharedExtraViewProps {
  doc: ModusDatabaseDoc;
  view: DbView;
  rows: DbRow[];
  hasActiveFilter?: boolean;
  searchActive?: boolean;
  formulaCache: Map<string, FxValue>;
  externalDbs?: DbExternalDbMap;
  vaultFiles: VaultFileRecord[];
  readOnlyMode?: boolean;
  onUpdateValue: (rowId: string, propId: string, nextVal: DbPropValue) => void;
  onAddOption: (propId: string, name: string, color?: DbOptionColor) => DbSelectOption | null;
  onChangeOptionColor?: (propId: string, optionId: string, color: DbOptionColor) => void;
  onAddRow: (preset?: Record<string, DbPropValue>) => void;
  onOpenRow: (rowId: string) => void;
  onDuplicateRow?: (rowId: string) => void;
  onDeleteRow?: (rowId: string) => void;
  onAddSubitem?: (parentRowId: string) => void;
  onMakeTopLevel?: (rowId: string) => void;
  onToggleSubOpen?: (rowId: string) => void;
  onUpdateView?: (patch: Partial<DbView>) => void;
  onOpenVaultNote: (target: string) => void;
  onExecuteButton?: (rowId: string, prop: DbProperty) => void;
  onUpdatePeople?: (people: DbPerson[], defaultPersonId?: string) => void;
  onCreateLinkedRow?: (targetDbPath: string, title: string) => DbRow | null;
  onClearFilters?: () => void;
}

export function LazyGalleryImage({ src, pos = 50 }: { src: string; pos?: number }) {
  const [asyncResolved, setAsyncResolved] = React.useState<{ key: string; url: string } | null>(
    null,
  );
  const needsAsync = isModusAssetUrl(src);

  React.useEffect(() => {
    if (!needsAsync) return;
    let cancelled = false;
    void resolveVaultAssetUrl(src).then((url) => {
      if (!cancelled) setAsyncResolved({ key: src, url });
    });
    return () => {
      cancelled = true;
    };
  }, [needsAsync, src]);

  const resolved = !needsAsync ? src : asyncResolved?.key === src ? asyncResolved.url : "";

  if (!resolved) {
    return <div className="h-full w-full animate-pulse bg-surface" />;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={resolved}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      style={{ objectPosition: `center ${pos}%` }}
      className="h-full w-full object-cover"
    />
  );
}

export function extractFirstImageFromMarkdown(md: string): string | null {
  const m = md.match(/!\[[^\]]*\]\(([^)\s]+)\)/);
  return m?.[1] ?? null;
}

export function stripMarkdownPreview(md: string): string {
  return md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/[#>*`_[\]]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
