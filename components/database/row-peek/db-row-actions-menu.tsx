"use client";

import * as React from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { DbRow, ModusDatabaseDoc } from "@/lib/modus-db";
import { buildSubitemTree } from "@/lib/modus-db-features";

export function DbRowActionsMenu({
  row,
  doc,
  readOnlyMode = false,
  onOpenRow,
  onDuplicateRow,
  onAddSubitem,
  onMakeTopLevel,
  onDeleteRow,
  triggerClassName = "",
}: {
  row: DbRow;
  doc: ModusDatabaseDoc;
  readOnlyMode?: boolean;
  onOpenRow: (rowId: string) => void;
  onDuplicateRow?: (rowId: string) => void;
  onAddSubitem?: (parentRowId: string) => void;
  onMakeTopLevel?: (rowId: string) => void;
  onDeleteRow?: (rowId: string) => void;
  triggerClassName?: string;
}) {
  const tree = React.useMemo(() => buildSubitemTree(doc), [doc]);
  const hasParent = Boolean(tree?.up.has(row.id));

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        onClick={(e) => e.stopPropagation()}
        aria-label={`Row actions for ${row.title || "Untitled"}`}
        className={`inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-xs text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple ${triggerClassName}`}
      >
        ···
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuItem onClick={() => onOpenRow(row.id)}>Open</DropdownMenuItem>
        {!readOnlyMode && onDuplicateRow && (
          <DropdownMenuItem onClick={() => onDuplicateRow(row.id)}>Duplicate</DropdownMenuItem>
        )}
        {!readOnlyMode && tree && onAddSubitem && (
          <DropdownMenuItem onClick={() => onAddSubitem(row.id)}>Add sub-item</DropdownMenuItem>
        )}
        {!readOnlyMode && hasParent && onMakeTopLevel && (
          <DropdownMenuItem onClick={() => onMakeTopLevel(row.id)}>
            Move to top level
          </DropdownMenuItem>
        )}
        {!readOnlyMode && onDeleteRow && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => onDeleteRow(row.id)}>
              Delete
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
