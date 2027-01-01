"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  DeleteDustbin01Icon,
  LightningThunderElectricOnIcon,
  MultipleCrossCancelIcon,
  PlusIcon,
} from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import {
  DB_READONLY_PROPS,
  type DbAutomation,
  type DbAutomationAction,
  type DbProperty,
  formatYmd,
  isOptionProp,
  makeDbUid,
  type ModusDatabaseDoc,
} from "@/lib/modus-db";

const AUTO_SETTABLE_TYPES = new Set([
  "select",
  "status",
  "multi_select",
  "checkbox",
  "date",
  "text",
  "number",
  "url",
  "email",
  "phone",
]);

export function DbAutomationsDialog({
  open,
  onOpenChange,
  doc,
  onUpdateAutomations,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doc: ModusDatabaseDoc;
  onUpdateAutomations: (automations: DbAutomation[]) => void;
}) {
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const list = doc.automations ?? [];
  const editing = editingId ? (list.find((a) => a.id === editingId) ?? null) : null;
  const actionProps = doc.props.filter((p) => AUTO_SETTABLE_TYPES.has(p.type));
  const triggerProps = doc.props.filter((p) => !DB_READONLY_PROPS.has(p.type));

  const defaultActionFor = (p: DbProperty): DbAutomationAction => {
    if (p.type === "select" || p.type === "status") {
      return p.options?.length
        ? { prop: p.id, value: p.options[0].id }
        : { prop: p.id, clear: true };
    }
    if (p.type === "multi_select") {
      return p.options?.length
        ? { prop: p.id, value: [p.options[0].id] }
        : { prop: p.id, clear: true };
    }
    if (p.type === "checkbox") return { prop: p.id, value: true };
    if (p.type === "date") return { prop: p.id, now: true };
    return { prop: p.id, clear: true };
  };

  const patchAutomation = (id: string, patch: Partial<DbAutomation>) => {
    onUpdateAutomations(list.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[min(42rem,calc(100dvh-2rem))] overflow-y-auto sm:max-w-lg">
        {editing ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base">
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="cursor-pointer rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-surface hover:text-foreground"
                >
                  ← Back
                </button>
                <span>Edit automation</span>
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-4">
              <Input
                value={editing.name}
                onChange={(e) => patchAutomation(editing.id, { name: e.target.value })}
                placeholder="Automation name…"
                className="h-8 text-xs font-medium"
              />

              <div className="space-y-2 rounded-xl border border-border/75 bg-surface/40 p-3">
                <span className="block text-[11px] font-semibold text-foreground uppercase tracking-wide">
                  When
                </span>
                <NativeSelect
                  size="sm"
                  value={editing.trigger.type}
                  onChange={(e) => {
                    const kind = e.target.value;
                    if (kind === "add") {
                      patchAutomation(editing.id, { trigger: { type: "add" } });
                    } else {
                      const firstProp =
                        triggerProps.find((p) => p.type !== "title") ?? triggerProps[0];
                      if (firstProp) {
                        patchAutomation(editing.id, {
                          trigger: { type: "edit", prop: firstProp.id },
                        });
                      }
                    }
                  }}
                  className="h-8 w-full text-xs"
                >
                  <NativeSelectOption value="add">A new row is created</NativeSelectOption>
                  <NativeSelectOption value="edit">A property value is edited</NativeSelectOption>
                </NativeSelect>

                {editing.trigger.type === "edit" &&
                  (() => {
                    const editTrigger = editing.trigger;
                    const trigProp = doc.props.find((p) => p.id === editTrigger.prop);
                    return (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <NativeSelect
                          size="sm"
                          value={editTrigger.prop}
                          onChange={(e) =>
                            patchAutomation(editing.id, {
                              trigger: { type: "edit", prop: e.target.value },
                            })
                          }
                          className="h-8 text-xs"
                        >
                          {triggerProps.map((p) => (
                            <NativeSelectOption key={p.id} value={p.id}>
                              {p.name}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>

                        {trigProp &&
                          (isOptionProp(trigProp.type) || trigProp.type === "checkbox") && (
                            <NativeSelect
                              size="sm"
                              value={editTrigger.to ?? ""}
                              onChange={(e) =>
                                patchAutomation(editing.id, {
                                  trigger: {
                                    type: "edit",
                                    prop: trigProp.id,
                                    ...(e.target.value ? { to: e.target.value } : {}),
                                  },
                                })
                              }
                              className="h-8 text-xs"
                            >
                              <NativeSelectOption value="">Any value</NativeSelectOption>
                              {trigProp.type === "checkbox" ? (
                                <>
                                  <NativeSelectOption value="true">Checked</NativeSelectOption>
                                  <NativeSelectOption value="false">Unchecked</NativeSelectOption>
                                </>
                              ) : (
                                (trigProp.options ?? []).map((o) => (
                                  <NativeSelectOption key={o.id} value={o.id}>
                                    {o.name}
                                  </NativeSelectOption>
                                ))
                              )}
                            </NativeSelect>
                          )}
                      </div>
                    );
                  })()}
              </div>

              <div className="space-y-2 rounded-xl border border-border/75 bg-surface/40 p-3">
                <span className="block text-[11px] font-semibold text-foreground uppercase tracking-wide">
                  Then do these updates
                </span>
                {editing.actions.map((act, idx) => {
                  const p = doc.props.find((x) => x.id === act.prop);
                  const setAct = (next: DbAutomationAction) =>
                    patchAutomation(editing.id, {
                      actions: editing.actions.map((x, i) => (i === idx ? next : x)),
                    });

                  return (
                    <div key={`${act.prop}-${idx}`} className="flex flex-wrap items-center gap-1.5">
                      <NativeSelect
                        size="sm"
                        value={act.prop}
                        onChange={(e) => {
                          const target = actionProps.find((q) => q.id === e.target.value);
                          if (target) setAct(defaultActionFor(target));
                        }}
                        className="h-7 min-w-28 text-xs"
                      >
                        {actionProps.map((ap) => (
                          <NativeSelectOption key={ap.id} value={ap.id}>
                            {ap.name}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>

                      {p && isOptionProp(p.type) ? (
                        <NativeSelect
                          size="sm"
                          value={
                            act.clear
                              ? ""
                              : Array.isArray(act.value)
                                ? String(act.value[0] ?? "")
                                : String(act.value ?? "")
                          }
                          onChange={(e) =>
                            setAct(
                              e.target.value
                                ? {
                                    prop: p.id,
                                    value:
                                      p.type === "multi_select" ? [e.target.value] : e.target.value,
                                  }
                                : { prop: p.id, clear: true },
                            )
                          }
                          className="h-7 flex-1 text-xs"
                        >
                          <NativeSelectOption value="">Clear value</NativeSelectOption>
                          {(p.options ?? []).map((o) => (
                            <NativeSelectOption key={o.id} value={o.id}>
                              {o.name}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                      ) : p?.type === "checkbox" ? (
                        <NativeSelect
                          size="sm"
                          value={act.value ? "true" : "false"}
                          onChange={(e) => setAct({ prop: p.id, value: e.target.value === "true" })}
                          className="h-7 flex-1 text-xs"
                        >
                          <NativeSelectOption value="true">Checked</NativeSelectOption>
                          <NativeSelectOption value="false">Unchecked</NativeSelectOption>
                        </NativeSelect>
                      ) : p?.type === "date" ? (
                        <div className="flex flex-1 items-center gap-1">
                          <NativeSelect
                            size="sm"
                            value={act.now ? "now" : act.clear ? "clear" : "fixed"}
                            onChange={(e) => {
                              if (e.target.value === "now") setAct({ prop: p.id, now: true });
                              else if (e.target.value === "clear")
                                setAct({ prop: p.id, clear: true });
                              else setAct({ prop: p.id, value: formatYmd(new Date()) });
                            }}
                            className="h-7 text-xs"
                          >
                            <NativeSelectOption value="now">
                              Today (trigger date)
                            </NativeSelectOption>
                            <NativeSelectOption value="fixed">Fixed date</NativeSelectOption>
                            <NativeSelectOption value="clear">Clear date</NativeSelectOption>
                          </NativeSelect>
                          {!act.now && !act.clear && (
                            <Input
                              type="date"
                              value={String(act.value ?? "").slice(0, 10)}
                              onChange={(e) => setAct({ prop: p.id, value: e.target.value })}
                              className="h-7 w-32 bg-card text-xs"
                            />
                          )}
                        </div>
                      ) : p ? (
                        <Input
                          value={act.clear ? "" : String(act.value ?? "")}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (!val) setAct({ prop: p.id, clear: true });
                            else if (p.type === "number") {
                              const n = Number(val);
                              if (Number.isFinite(n)) setAct({ prop: p.id, value: n });
                            } else setAct({ prop: p.id, value: val });
                          }}
                          placeholder="Value (or leave blank to clear)"
                          className="h-7 flex-1 bg-card text-xs"
                        />
                      ) : null}

                      {editing.actions.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            patchAutomation(editing.id, {
                              actions: editing.actions.filter((_, i) => i !== idx),
                            })
                          }
                          className="inline-flex size-7 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-destructive"
                        >
                          <PikaIcon icon={MultipleCrossCancelIcon} className="size-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
                {actionProps.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      patchAutomation(editing.id, {
                        actions: [...editing.actions, defaultActionFor(actionProps[0])],
                      })
                    }
                    className="h-7 gap-1 text-[11px]"
                  >
                    <PikaIcon icon={PlusIcon} className="size-3" />
                    <span>Add action</span>
                  </Button>
                )}
              </div>
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base">
                <PikaIcon
                  icon={LightningThunderElectricOnIcon}
                  className="size-4 text-brand-purple"
                />
                <span>Database automations</span>
              </DialogTitle>
              <DialogDescription className="text-xs">
                Automatically update properties when rows are created or edited.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2">
              {list.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border py-8 text-center text-xs text-muted-foreground">
                  No automations yet. Add one below to automate status, tags, or dates.
                </p>
              ) : (
                list.map((auto) => (
                  <div
                    key={auto.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-border/75 bg-surface/40 px-3 py-2.5 text-xs"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <Checkbox
                        checked={auto.enabled}
                        onCheckedChange={(c) => patchAutomation(auto.id, { enabled: Boolean(c) })}
                      />
                      <button
                        type="button"
                        onClick={() => setEditingId(auto.id)}
                        className="min-w-0 flex-1 cursor-pointer text-left hover:text-brand-purple"
                      >
                        <div className="truncate font-semibold text-foreground">
                          {auto.name || "Untitled automation"}
                        </div>
                        <div className="truncate text-[11px] text-muted-foreground">
                          {auto.trigger.type === "add" ? "On row created" : "On property edit"} →{" "}
                          {auto.actions.length} action{auto.actions.length === 1 ? "" : "s"}
                        </div>
                      </button>
                    </div>
                    <button
                      type="button"
                      aria-label="Delete automation"
                      onClick={() => onUpdateAutomations(list.filter((a) => a.id !== auto.id))}
                      className="inline-flex size-7 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-destructive"
                    >
                      <PikaIcon icon={DeleteDustbin01Icon} className="size-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                disabled={actionProps.length === 0}
                onClick={() => {
                  const created: DbAutomation = {
                    id: makeDbUid("auto"),
                    name: `Automation ${list.length + 1}`,
                    enabled: true,
                    trigger: { type: "add" },
                    actions: [defaultActionFor(actionProps[0])],
                  };
                  onUpdateAutomations([...list, created]);
                  setEditingId(created.id);
                }}
                className="gap-1.5 bg-brand-purple text-xs text-brand-purple-foreground hover:bg-brand-purple/90"
              >
                <PikaIcon icon={PlusIcon} className="size-3.5" />
                <span>New automation</span>
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
