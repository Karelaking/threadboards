"use client";

import * as React from "react";
import { cn } from "cn";
import { PikaIcon } from "@pikaicons/react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CalendarIcon,
  CheckTickSquareIcon,
  EyeOffIcon,
  EyeOnIcon,
  LinkChainHorizontalIcon,
  MultipleCrossCancelIcon,
  PhoneIcon,
  PlusIcon,
  Settings01Icon,
} from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { DbFormConfig, DbFormField, DbProperty, DbPropType } from "@/lib/db/db.types";
import { DB_PROP_LABELS, isOptionProp } from "@/lib/modus-db";
import {
  CREATE_FIELD_OPTIONS,
  OPTION_COLOR_CYCLE,
} from "@/components/database/form/form-rules.utils";

function DragGripIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      className={cn("size-4 shrink-0", className)}
    >
      <circle cx="5.5" cy="3.5" r="1.15" />
      <circle cx="10.5" cy="3.5" r="1.15" />
      <circle cx="5.5" cy="8" r="1.15" />
      <circle cx="10.5" cy="8" r="1.15" />
      <circle cx="5.5" cy="12.5" r="1.15" />
      <circle cx="10.5" cy="12.5" r="1.15" />
    </svg>
  );
}

export interface FormDocBuilderProps {
  docTitle: string;
  formConfig: DbFormConfig;
  configuredFields: DbFormField[];
  unconfiguredProps: DbProperty[];
  propsById: Map<string, DbProperty>;
  accentIndicatorVar: string;
  onUpdateFormConfig: (patch: Partial<DbFormConfig>) => void;
  onUpdateFields: (fields: DbFormField[]) => void;
  onUpdateField: (propId: string, patch: Partial<DbFormField>) => void;
  onUpdateProperty?: (propId: string, patch: Partial<DbProperty>) => void;
  onAddProperty?: (type: DbPropType, name?: string) => DbProperty | null;
  onExpandAdvanced?: (propId: string) => void;
}

/**
 * Calm, Tally-style document form builder backed directly by the database's
 * properties and view configuration. Supports true drag-and-drop block
 * reordering, keyboard reordering, inline question & option editing, and a
 * slash-ready "+ Add question" block picker.
 */
export function FormDocBuilder({
  docTitle,
  formConfig,
  configuredFields,
  unconfiguredProps,
  propsById,
  accentIndicatorVar,
  onUpdateFormConfig,
  onUpdateFields,
  onUpdateField,
  onUpdateProperty,
  onAddProperty,
  onExpandAdvanced,
}: FormDocBuilderProps) {
  const [draggingPropId, setDraggingPropId] = React.useState<string | null>(null);
  const [dropTarget, setDropTarget] = React.useState<{
    propId: string;
    position: "before" | "after";
  } | null>(null);
  const [expandedOptionsPropId, setExpandedOptionsPropId] = React.useState<string | null>(null);
  const [optionDrafts, setOptionDrafts] = React.useState<Record<string, string>>({});
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [pickerQuery, setPickerQuery] = React.useState("");
  const focusPropIdRef = React.useRef<string | null>(null);
  const pickerInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    const targetId = focusPropIdRef.current;
    if (!targetId) return;
    const el = document.getElementById(`doc-q-label-${targetId}`);
    if (el instanceof HTMLInputElement) {
      el.focus();
      el.select();
      focusPropIdRef.current = null;
    }
  }, [configuredFields]);

  const reorderField = React.useCallback(
    (sourceId: string, targetId: string, position: "before" | "after") => {
      if (sourceId === targetId) return;
      const sourceIndex = configuredFields.findIndex((f) => f.prop === sourceId);
      const targetIndex = configuredFields.findIndex((f) => f.prop === targetId);
      if (sourceIndex === -1 || targetIndex === -1) return;
      const next = [...configuredFields];
      const [moved] = next.splice(sourceIndex, 1);
      const adjustedTarget = sourceIndex < targetIndex ? targetIndex - 1 : targetIndex;
      const insertAt = position === "after" ? adjustedTarget + 1 : adjustedTarget;
      next.splice(insertAt, 0, moved);
      onUpdateFields(next);
    },
    [configuredFields, onUpdateFields],
  );

  const moveByOffset = React.useCallback(
    (idx: number, delta: -1 | 1) => {
      const targetIdx = idx + delta;
      if (targetIdx < 0 || targetIdx >= configuredFields.length) return;
      const next = [...configuredFields];
      [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
      onUpdateFields(next);
    },
    [configuredFields, onUpdateFields],
  );

  const handleCreateBlock = React.useCallback(
    (opt: (typeof CREATE_FIELD_OPTIONS)[number]) => {
      if (!onAddProperty) return;
      const rawName = pickerQuery.replace(/^\//, "").trim();
      const created = onAddProperty(opt.type, rawName || opt.label);
      if (!created) return;
      onUpdateFields([
        ...configuredFields,
        {
          prop: created.id,
          label: rawName || opt.label,
          ...(opt.multiline ? { multiline: true } : {}),
        },
      ]);
      setPickerQuery("");
      setPickerOpen(false);
      focusPropIdRef.current = created.id;
    },
    [configuredFields, onAddProperty, onUpdateFields, pickerQuery],
  );

  const filteredOptions = React.useMemo(() => {
    const q = pickerQuery.replace(/^\//, "").trim().toLowerCase();
    if (!q) return CREATE_FIELD_OPTIONS;
    return CREATE_FIELD_OPTIONS.filter(
      (opt) => opt.label.toLowerCase().includes(q) || opt.type.toLowerCase().includes(q),
    );
  }, [pickerQuery]);

  const handleAddOption = React.useCallback(
    (prop: DbProperty) => {
      const draft = (optionDrafts[prop.id] ?? "").trim();
      if (!draft || !onUpdateProperty) return;
      const existing = prop.options ?? [];
      if (existing.some((o) => o.name.toLowerCase() === draft.toLowerCase())) {
        setOptionDrafts((prev) => ({ ...prev, [prop.id]: "" }));
        return;
      }
      const nextColor = OPTION_COLOR_CYCLE[existing.length % OPTION_COLOR_CYCLE.length];
      onUpdateProperty(prop.id, {
        options: [
          ...existing,
          {
            id: `opt_${Date.now().toString(36)}_${existing.length}`,
            name: draft,
            color: nextColor,
          },
        ],
      });
      setOptionDrafts((prev) => ({ ...prev, [prop.id]: "" }));
    },
    [onUpdateProperty, optionDrafts],
  );

  const handleRemoveOption = React.useCallback(
    (prop: DbProperty, optionId: string) => {
      if (!onUpdateProperty) return;
      onUpdateProperty(prop.id, {
        options: (prop.options ?? []).filter((o) => o.id !== optionId),
      });
    },
    [onUpdateProperty],
  );

  const renderPreviewShell = (field: DbFormField, prop: DbProperty) => {
    const placeholder = field.placeholder?.trim();
    if (prop.type === "checkbox") {
      return (
        <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
          <PikaIcon icon={CheckTickSquareIcon} className="size-4 opacity-70" aria-hidden="true" />
          <span>{placeholder || "Checkbox option"}</span>
        </div>
      );
    }

    if (isOptionProp(prop.type)) {
      const opts = prop.options ?? [];
      return (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-1.5">
            {opts.length === 0 ? (
              <span className="text-xs text-muted-foreground">No options yet</span>
            ) : (
              opts.map((opt) => (
                <span
                  key={opt.id}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-xs text-foreground/85"
                >
                  <span>{opt.name}</span>
                  {onUpdateProperty && (
                    <button
                      type="button"
                      aria-label={`Remove option ${opt.name}`}
                      onClick={() => handleRemoveOption(prop, opt.id)}
                      className="cursor-pointer rounded-sm text-muted-foreground hover:text-destructive focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <PikaIcon
                        icon={MultipleCrossCancelIcon}
                        className="size-3"
                        aria-hidden="true"
                      />
                    </button>
                  )}
                </span>
              ))
            )}
          </div>
          {onUpdateProperty && (
            <div className="flex max-w-xs items-center gap-1.5">
              <Input
                value={optionDrafts[prop.id] ?? ""}
                onChange={(e) =>
                  setOptionDrafts((prev) => ({ ...prev, [prop.id]: e.target.value }))
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddOption(prop);
                  }
                }}
                placeholder="Add option…"
                aria-label={`Add option for ${prop.name}`}
                className="h-8 bg-background text-xs"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleAddOption(prop)}
                className="h-8 shrink-0 px-2.5 text-xs"
              >
                Add
              </Button>
            </div>
          )}
        </div>
      );
    }

    if (field.multiline) {
      return (
        <Textarea
          value=""
          readOnly
          tabIndex={-1}
          rows={2}
          placeholder={placeholder || "Long answer text"}
          className="pointer-events-none resize-none border-border/80 bg-surface/40 text-xs text-muted-foreground"
        />
      );
    }

    const icon =
      prop.type === "date"
        ? CalendarIcon
        : prop.type === "phone"
          ? PhoneIcon
          : prop.type === "url"
            ? LinkChainHorizontalIcon
            : null;

    return (
      <div className="flex h-9 w-full max-w-md items-center gap-2 rounded-lg border border-border/80 bg-surface/40 px-3 text-xs text-muted-foreground">
        {icon && (
          <PikaIcon icon={icon} className="size-3.5 shrink-0 opacity-75" aria-hidden="true" />
        )}
        <span className="truncate">
          {placeholder ||
            (prop.type === "number"
              ? "0"
              : prop.type === "email"
                ? "name@example.com"
                : prop.type === "url"
                  ? "https://"
                  : prop.type === "date"
                    ? "Select a date"
                    : "Short answer text")}
        </span>
      </div>
    );
  };

  return (
    <div className="mx-auto flex w-full max-w-[44rem] flex-col rounded-xl border border-border bg-card px-5 py-7 sm:px-9 sm:py-9">
      {/* Accent rule matching database form accent */}
      <div
        aria-hidden="true"
        className="mb-5 h-0.5 w-10 rounded-full"
        style={{ backgroundColor: accentIndicatorVar }}
      />

      {/* Document-style editable title & description */}
      <div className="flex flex-col gap-1.5 border-b border-border/70 pb-6">
        <Input
          value={formConfig.title ?? ""}
          onChange={(e) => onUpdateFormConfig({ title: e.target.value })}
          placeholder={docTitle || "Form title"}
          aria-label="Form title"
          className="h-auto border-0 bg-transparent px-0 py-0.5 font-heading text-2xl font-semibold tracking-[-0.025em] text-foreground shadow-none placeholder:text-muted-foreground/55 focus-visible:ring-0 sm:text-[2rem]"
        />
        <Textarea
          value={formConfig.description ?? ""}
          onChange={(e) => onUpdateFormConfig({ description: e.target.value })}
          placeholder="Add a short description for respondents…"
          aria-label="Form description"
          rows={1}
          className="min-h-7 resize-none border-0 bg-transparent px-0 py-0.5 text-sm leading-relaxed text-muted-foreground shadow-none placeholder:text-muted-foreground/55 focus-visible:ring-0"
        />
      </div>

      {/* Draggable Question Blocks */}
      <div className="flex flex-col gap-1.5 py-5">
        {configuredFields.length === 0 && (
          <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">
            No questions yet. Add a question below or type{" "}
            <code className="rounded bg-surface px-1 py-0.5 font-mono text-foreground">/</code> to
            choose a block type.
          </p>
        )}

        {configuredFields.map((field, idx) => {
          const prop = propsById.get(field.prop);
          if (!prop) return null;
          const isDragging = draggingPropId === field.prop;
          const isDropBefore =
            dropTarget?.propId === field.prop && dropTarget.position === "before";
          const isDropAfter = dropTarget?.propId === field.prop && dropTarget.position === "after";
          const isDetailsOpen = expandedOptionsPropId === field.prop;

          return (
            <div
              key={field.prop}
              draggable
              onDragStart={(e) => {
                setDraggingPropId(field.prop);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", field.prop);
              }}
              onDragOver={(e) => {
                if (!draggingPropId || draggingPropId === field.prop) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                const rect = e.currentTarget.getBoundingClientRect();
                const position = e.clientY - rect.top > rect.height / 2 ? "after" : "before";
                setDropTarget({ propId: field.prop, position });
              }}
              onDragLeave={() => {
                setDropTarget((prev) => (prev?.propId === field.prop ? null : prev));
              }}
              onDrop={(e) => {
                e.preventDefault();
                const sourceId = draggingPropId || e.dataTransfer.getData("text/plain");
                if (sourceId && dropTarget) {
                  reorderField(sourceId, field.prop, dropTarget.position);
                }
                setDraggingPropId(null);
                setDropTarget(null);
              }}
              onDragEnd={() => {
                setDraggingPropId(null);
                setDropTarget(null);
              }}
              className={cn(
                "group/block relative -mx-2 rounded-lg px-2 py-3 transition-colors hover:bg-surface/45 focus-within:bg-surface/45",
                isDragging && "opacity-45",
                field.hidden && "opacity-60",
              )}
            >
              {isDropBefore && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-2 -top-0.5 h-0.5 rounded-full bg-brand-purple"
                />
              )}
              {isDropAfter && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-2 -bottom-0.5 h-0.5 rounded-full bg-brand-purple"
                />
              )}

              <div className="flex items-start gap-2">
                {/* Drag Grip + Mobile/Keyboard Reorder */}
                <div className="mt-0.5 flex shrink-0 items-center">
                  <span
                    title="Drag to reorder"
                    className="flex size-7 cursor-grab items-center justify-center rounded-md text-muted-foreground/55 transition-colors hover:bg-muted hover:text-foreground active:cursor-grabbing pointer-coarse:size-9"
                  >
                    <DragGripIcon />
                  </span>
                </div>

                {/* Inline Question Content */}
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      id={`doc-q-label-${field.prop}`}
                      value={field.label ?? prop.name}
                      onChange={(e) => onUpdateField(field.prop, { label: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.altKey && e.key === "ArrowUp") {
                          e.preventDefault();
                          moveByOffset(idx, -1);
                        } else if (e.altKey && e.key === "ArrowDown") {
                          e.preventDefault();
                          moveByOffset(idx, 1);
                        }
                      }}
                      aria-label={`Question label for ${prop.name}`}
                      placeholder={prop.name}
                      className="h-auto min-w-[10rem] flex-1 border-0 bg-transparent px-0 py-0 text-sm font-semibold text-foreground shadow-none placeholder:text-muted-foreground/55 focus-visible:ring-0"
                    />
                    {field.required && (
                      <span
                        aria-label="Required"
                        className="text-sm font-semibold text-destructive"
                      >
                        *
                      </span>
                    )}
                    <span className="text-[11px] text-muted-foreground">
                      {DB_PROP_LABELS[prop.type]}
                    </span>
                    {field.hidden && (
                      <span className="text-[11px] text-muted-foreground">(hidden)</span>
                    )}
                  </div>

                  {field.description?.trim() && !isDetailsOpen && (
                    <p className="text-xs text-muted-foreground">{field.description}</p>
                  )}

                  {renderPreviewShell(field, prop)}

                  {/* Inline quick-settings drawer */}
                  {isDetailsOpen && (
                    <div className="mt-1 grid grid-cols-1 gap-3 rounded-lg border border-border bg-background p-3 sm:grid-cols-2">
                      <div className="flex flex-col gap-1">
                        <Label
                          htmlFor={`doc-ph-${field.prop}`}
                          className="text-[11px] text-muted-foreground"
                        >
                          Placeholder
                        </Label>
                        <Input
                          id={`doc-ph-${field.prop}`}
                          value={field.placeholder ?? ""}
                          onChange={(e) =>
                            onUpdateField(field.prop, { placeholder: e.target.value })
                          }
                          placeholder="Hint shown inside field"
                          className="h-8 text-xs"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label
                          htmlFor={`doc-desc-${field.prop}`}
                          className="text-[11px] text-muted-foreground"
                        >
                          Helper text
                        </Label>
                        <Input
                          id={`doc-desc-${field.prop}`}
                          value={field.description ?? ""}
                          onChange={(e) =>
                            onUpdateField(field.prop, { description: e.target.value })
                          }
                          placeholder="Optional guidance"
                          className="h-8 text-xs"
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
                        <div className="flex items-center gap-4">
                          <div className="flex items-center gap-2">
                            <Switch
                              id={`doc-req-${field.prop}`}
                              size="sm"
                              checked={Boolean(field.required)}
                              onCheckedChange={(c) =>
                                onUpdateField(field.prop, { required: Boolean(c) })
                              }
                            />
                            <Label
                              htmlFor={`doc-req-${field.prop}`}
                              className="cursor-pointer text-xs text-foreground/85"
                            >
                              Required
                            </Label>
                          </div>
                          {(prop.type === "title" || prop.type === "text") && (
                            <div className="flex items-center gap-2">
                              <Switch
                                id={`doc-ml-${field.prop}`}
                                size="sm"
                                checked={Boolean(field.multiline)}
                                onCheckedChange={(c) =>
                                  onUpdateField(field.prop, { multiline: Boolean(c) })
                                }
                              />
                              <Label
                                htmlFor={`doc-ml-${field.prop}`}
                                className="cursor-pointer text-xs text-foreground/85"
                              >
                                Long answer
                              </Label>
                            </div>
                          )}
                        </div>
                        {onExpandAdvanced && (
                          <button
                            type="button"
                            onClick={() => onExpandAdvanced(field.prop)}
                            className="cursor-pointer text-[11px] font-medium text-brand-purple hover:underline hover:underline-offset-4"
                          >
                            Validation &amp; logic
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Block Controls */}
                <div className="flex shrink-0 items-center gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within/block:opacity-100 sm:group-hover/block:opacity-100">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={idx === 0}
                    aria-label={`Move ${prop.name} up`}
                    onClick={() => moveByOffset(idx, -1)}
                    className="pointer-coarse:size-9"
                  >
                    <PikaIcon icon={ArrowUpIcon} aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={idx === configuredFields.length - 1}
                    aria-label={`Move ${prop.name} down`}
                    onClick={() => moveByOffset(idx, 1)}
                    className="pointer-coarse:size-9"
                  >
                    <PikaIcon icon={ArrowDownIcon} aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Options for ${prop.name}`}
                    aria-expanded={isDetailsOpen}
                    onClick={() => setExpandedOptionsPropId(isDetailsOpen ? null : field.prop)}
                    className="pointer-coarse:size-9"
                  >
                    <PikaIcon icon={Settings01Icon} aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={field.hidden ? `Show ${prop.name}` : `Hide ${prop.name}`}
                    onClick={() => onUpdateField(field.prop, { hidden: !field.hidden })}
                    className="pointer-coarse:size-9"
                  >
                    <PikaIcon icon={field.hidden ? EyeOffIcon : EyeOnIcon} aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Remove ${prop.name} from form`}
                    onClick={() =>
                      onUpdateFields(configuredFields.filter((f) => f.prop !== field.prop))
                    }
                    className="hover:text-destructive pointer-coarse:size-9"
                  >
                    <PikaIcon icon={MultipleCrossCancelIcon} aria-hidden="true" />
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Tally-style inline "+ Add question" / slash picker */}
      {onAddProperty && (
        <div className="flex flex-col gap-2 border-t border-border/70 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              ref={pickerInputRef}
              value={pickerQuery}
              onFocus={() => setPickerOpen(true)}
              onChange={(e) => {
                setPickerQuery(e.target.value);
                setPickerOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setPickerOpen(false);
                } else if (e.key === "Enter" && filteredOptions.length > 0) {
                  e.preventDefault();
                  handleCreateBlock(filteredOptions[0]);
                }
              }}
              placeholder="Type / to insert a question block…"
              aria-label="Add question block"
              className="h-9 flex-1 border-dashed border-border bg-background/60 text-xs placeholder:text-muted-foreground/70"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setPickerOpen((prev) => !prev);
                pickerInputRef.current?.focus();
              }}
              className="h-9 shrink-0 cursor-pointer gap-1.5 text-xs pointer-coarse:min-h-10"
            >
              <PikaIcon icon={PlusIcon} className="size-3.5" aria-hidden="true" />
              <span>Add question</span>
            </Button>
          </div>

          {pickerOpen && (
            <div
              aria-label="Question block types"
              className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-popover p-1.5 sm:grid-cols-3"
            >
              {filteredOptions.length === 0 ? (
                <p className="col-span-full px-2 py-2 text-xs text-muted-foreground">
                  No matching question type.
                </p>
              ) : (
                filteredOptions.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => handleCreateBlock(opt)}
                    className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-popover-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <span className="truncate font-medium">{opt.label}</span>
                  </button>
                ))
              )}
            </div>
          )}

          {unconfiguredProps.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[11px] text-muted-foreground">Existing columns:</span>
              {unconfiguredProps.map((prop) => (
                <button
                  key={prop.id}
                  type="button"
                  onClick={() => onUpdateFields([...configuredFields, { prop: prop.id }])}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-[11px] text-foreground/80 transition-colors hover:border-brand-purple/40 hover:text-foreground"
                >
                  <PikaIcon icon={PlusIcon} className="size-3" aria-hidden="true" />
                  <span>{prop.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Editable Submit Button Preview */}
      <div className="mt-6 flex items-center gap-3 pt-1">
        <div className="inline-flex h-10 items-center rounded-lg bg-brand-purple px-4 text-sm font-medium text-brand-purple-foreground">
          <Input
            value={formConfig.submitLabel ?? ""}
            onChange={(e) => onUpdateFormConfig({ submitLabel: e.target.value })}
            placeholder="Submit"
            aria-label="Submit button label"
            className="h-auto w-28 border-0 bg-transparent px-0 py-0 text-center text-sm font-medium text-brand-purple-foreground shadow-none placeholder:text-brand-purple-foreground/75 focus-visible:ring-0"
          />
        </div>
        <span className="text-[11px] text-muted-foreground">
          Click to edit button label · syncs to Tally
        </span>
      </div>
    </div>
  );
}
