"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { DeleteDustbin01Icon, PlusIcon } from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { PageProperty } from "@/lib/modus-page-style";

export interface PagePropertiesPanelProps {
  properties: PageProperty[];
  onSetProperty: (key: string, value: string | null) => void;
  onClose: () => void;
}

interface PropertyDraft {
  value: string;
}

export function PagePropertiesPanel({
  properties,
  onSetProperty,
  onClose,
}: PagePropertiesPanelProps) {
  const [drafts, setDrafts] = React.useState<Record<string, PropertyDraft>>({});
  const [newKey, setNewKey] = React.useState("");
  const [newValue, setNewValue] = React.useState("");

  const commitDraft = (key: string) => {
    const draft = drafts[key];
    if (!draft) return;
    const original = properties.find((p) => p.key === key)?.value ?? "";
    if (draft.value.trim() !== original) {
      onSetProperty(key, draft.value.trim() ? draft.value.trim() : null);
    }
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleAddProperty = () => {
    const key = newKey.trim();
    if (!key) return;
    onSetProperty(key, newValue.trim() || "");
    setNewKey("");
    setNewValue("");
  };

  return (
    <section
      aria-label="Page properties"
      className="mx-4 mb-4 rounded-xl border border-border/85 bg-card/80 p-3.5 shadow-xs sm:mx-11"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Properties
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="min-h-6 cursor-pointer rounded px-1.5 text-xs text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple"
        >
          Hide
        </button>
      </div>

      <div className="flex flex-col gap-1.5">
        {properties.length === 0 && (
          <p className="text-xs text-muted-foreground">
            No properties yet. Add tags, a status, or any custom frontmatter key.
          </p>
        )}
        {properties.map((prop) => {
          const draft = drafts[prop.key];
          const shownValue = draft ? draft.value : prop.value;
          return (
            <div key={prop.key} className="flex items-center gap-2 text-xs">
              <span
                className="w-32 shrink-0 truncate font-medium text-muted-foreground"
                title={prop.key}
              >
                {prop.key}
              </span>
              {prop.readOnly ? (
                <span className="min-w-0 flex-1 truncate rounded-md bg-surface/70 px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground">
                  multi-line value
                </span>
              ) : (
                <Input
                  value={shownValue}
                  aria-label={`Value for ${prop.key}`}
                  onChange={(e) =>
                    setDrafts((prev) => ({
                      ...prev,
                      [prop.key]: { value: e.target.value },
                    }))
                  }
                  onBlur={() => commitDraft(prop.key)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      commitDraft(prop.key);
                      e.currentTarget.blur();
                    }
                  }}
                  className="h-8 min-w-0 flex-1 border-transparent bg-surface/65 text-xs hover:border-border focus-visible:border-brand-purple"
                />
              )}
              {!prop.readOnly && (
                <button
                  type="button"
                  title={`Remove ${prop.key}`}
                  aria-label={`Remove property ${prop.key}`}
                  onClick={() => onSetProperty(prop.key, null)}
                  className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-2 focus-visible:outline-brand-purple"
                >
                  <PikaIcon icon={DeleteDustbin01Icon} className="size-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-2.5 flex items-center gap-2 border-t border-border/80 pt-2.5 text-xs">
        <Input
          value={newKey}
          onChange={(e) => setNewKey(e.target.value.replace(/[^A-Za-z0-9_-]/g, ""))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              handleAddProperty();
            }
          }}
          placeholder="Property name"
          aria-label="New property name"
          className="h-8 w-32 shrink-0 text-xs"
        />
        <Input
          value={newValue}
          onChange={(e) => setNewValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              handleAddProperty();
            }
          }}
          placeholder="Value"
          aria-label="New property value"
          className="h-8 min-w-0 flex-1 text-xs"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!newKey.trim()}
          onClick={handleAddProperty}
          className="h-8 shrink-0 gap-1 px-2.5 text-xs"
        >
          <PikaIcon icon={PlusIcon} className="size-3.5" aria-hidden="true" />
          Add
        </Button>
      </div>
    </section>
  );
}
