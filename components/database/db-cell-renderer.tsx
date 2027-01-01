"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import {
  CalendarIcon,
  DownloadBarDownIcon,
  EnvelopeIcon,
  ExternalLinkSquareIcon,
  File02Icon,
  FileIcon,
  LightningThunderElectricOnIcon,
  LinkChainHorizontalIcon,
  MultipleCrossCancelIcon,
  PhoneIcon,
  PhotoImageIcon,
  PlusIcon,
  UploadUpIcon,
} from "@pikaicons/core-free";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  addDaysToYmd,
  computeRollupResult,
  DB_OPTION_COLORS,
  DB_PERSON_PROPS,
  DB_READONLY_PROPS,
  type DbExternalDbMap,
  type DbFileItem,
  type DbOptionColor,
  type DbPerson,
  type DbProperty,
  type DbPropValue,
  type DbRow,
  type DbSelectOption,
  formatYmd,
  getFileItems,
  getPersonName,
  getPropDisplayText,
  getPropOption,
  getRelationRows,
  getRelationTargetDoc,
  getRowPropValue,
  isOptionProp,
  makeDbUid,
  type ModusDatabaseDoc,
  parseDateRangeValue,
  sanitizeExternalCellUrl,
} from "@/lib/modus-db";
import { type FxValue, parseLooseDateRangeString } from "@/lib/modus-db-formula";
import {
  getActiveSafTreeUri,
  pickAndSaveNativeSafAsset,
  saveVaultAsset,
  type VaultFileRecord,
} from "@/lib/modus-vault";

import {
  DbAssetImage,
  isImageFileItem,
  openResolvedDbFile,
  readBlobAsDataUrl,
  sanitizeSafeFileUrl,
} from "@/components/database/cells/cell-files";
import {
  createNewOptionObject,
  nextOptionColorForProp,
} from "@/components/database/cells/cell-options.utils";
import {
  CheckGlyph,
  DbEmptyState,
  DbOptionPill,
  DbPropTypeIcon,
  getNotionColorVars,
  OptionColorSwatches,
  QUICK_ROW_EMOJIS,
  RowIconPicker,
} from "@/components/database/cells/cell-primitives";

export {
  createNewOptionObject,
  DbEmptyState,
  DbOptionPill,
  DbPropTypeIcon,
  getNotionColorVars,
  nextOptionColorForProp,
  OptionColorSwatches,
  QUICK_ROW_EMOJIS,
  RowIconPicker,
};

export interface DbCellValueProps {
  doc: ModusDatabaseDoc;
  row: DbRow;
  prop: DbProperty;
  formulaCache?: Map<string, FxValue>;
  externalDbs?: DbExternalDbMap;
  vaultFiles: VaultFileRecord[];
  compact?: boolean;
  readOnlyMode?: boolean;
  onUpdateValue: (rowId: string, propId: string, nextVal: DbPropValue) => void;
  onUpdateRowIcon?: (rowId: string, nextIcon: string) => void;
  onAddOption?: (propId: string, name: string, color?: DbOptionColor) => DbSelectOption | null;
  onChangeOptionColor?: (propId: string, optionId: string, color: DbOptionColor) => void;
  onOpenRow?: (rowId: string) => void;
  onOpenVaultNote?: (target: string) => void;
  onExecuteButton?: (rowId: string, prop: DbProperty) => void;
  onUpdatePeople?: (people: DbPerson[], defaultPersonId?: string) => void;
  onCreateLinkedRow?: (targetDbPath: string, title: string) => DbRow | null;
}

export function DbCellValue({
  doc,
  row,
  prop,
  formulaCache,
  externalDbs,
  vaultFiles,
  compact = false,
  readOnlyMode = false,
  onUpdateValue,
  onUpdateRowIcon,
  onAddOption,
  onChangeOptionColor,
  onOpenRow,
  onOpenVaultNote,
  onExecuteButton,
  onUpdatePeople,
  onCreateLinkedRow,
}: DbCellValueProps) {
  const [editingText, setEditingText] = React.useState(false);
  const [draft, setDraft] = React.useState("");
  const [popoverOpen, setPopoverOpen] = React.useState(false);
  const [newOptName, setNewOptName] = React.useState("");
  const [relationQuery, setRelationQuery] = React.useState("");
  const [looseDateDraft, setLooseDateDraft] = React.useState("");
  const [fileUrlDraft, setFileUrlDraft] = React.useState("");
  const [lightboxFile, setLightboxFile] = React.useState<DbFileItem | null>(null);
  const [newPersonName, setNewPersonName] = React.useState("");
  const [newLinkedTitle, setNewLinkedTitle] = React.useState("");
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const startDateId = React.useId();
  const endDateId = React.useId();

  const val = getRowPropValue(doc, row, prop, formulaCache, undefined, externalDbs);
  const readOnly = readOnlyMode || DB_READONLY_PROPS.has(prop.type);

  React.useEffect(() => {
    if (editingText) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editingText]);

  if (prop.type === "button") {
    const label = prop.buttonLabel?.trim() || prop.name || "Run";
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={readOnlyMode}
        onClick={(e) => {
          e.stopPropagation();
          onExecuteButton?.(row.id, prop);
        }}
        className="h-6 gap-1 rounded-md border-border/80 bg-surface/60 px-2 text-[11px] font-medium hover:border-brand-purple/40 hover:bg-brand-purple-soft/50 hover:text-brand-purple"
      >
        <PikaIcon
          icon={LightningThunderElectricOnIcon}
          className="size-3 shrink-0"
          aria-hidden="true"
        />
        <span className="truncate">{label}</span>
      </Button>
    );
  }

  if (prop.type === "checkbox") {
    const checked = Boolean(val);
    return (
      <input
        type="checkbox"
        aria-label={prop.name}
        disabled={readOnly}
        checked={checked}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => onUpdateValue(row.id, prop.id, e.target.checked)}
        className="size-4 cursor-pointer rounded accent-brand-purple focus-visible:outline-2 focus-visible:outline-brand-purple disabled:cursor-default disabled:opacity-60"
      />
    );
  }

  if (prop.type === "select" || prop.type === "status") {
    const current = getPropOption(prop, val);
    return (
      <Popover open={popoverOpen} onOpenChange={(open) => !readOnly && setPopoverOpen(open)}>
        <PopoverTrigger
          disabled={readOnly}
          onClick={(e) => e.stopPropagation()}
          className="inline-flex min-h-6 max-w-full cursor-pointer items-center gap-1 rounded px-0.5 text-left transition-colors hover:bg-surface/80 focus-visible:outline-2 focus-visible:outline-brand-purple disabled:cursor-default"
        >
          {current ? (
            <DbOptionPill option={current} isStatus={prop.type === "status"} />
          ) : (
            <span className="text-xs text-muted-foreground/50">—</span>
          )}
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={6}
          className="w-60 p-1.5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex flex-col gap-0.5">
            {(prop.options ?? []).map((opt) => {
              const active = opt.id === val;
              return (
                <div
                  key={opt.id}
                  className={`flex items-center justify-between gap-1 rounded-md px-1.5 py-1 ${
                    active ? "bg-brand-purple-soft/80" : "hover:bg-surface"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateValue(row.id, prop.id, active ? "" : opt.id);
                      setPopoverOpen(false);
                    }}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left text-xs"
                  >
                    <DbOptionPill option={opt} isStatus={prop.type === "status"} />
                  </button>
                  {onChangeOptionColor && (
                    <OptionColorSwatches
                      option={opt}
                      propId={prop.id}
                      onChangeOptionColor={onChangeOptionColor}
                    />
                  )}
                </div>
              );
            })}
          </div>
          {onAddOption && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const clean = newOptName.trim();
                if (!clean) return;
                const color =
                  DB_OPTION_COLORS[((prop.options?.length ?? 0) + 1) % DB_OPTION_COLORS.length];
                const created = onAddOption(prop.id, clean, color);
                if (created) {
                  onUpdateValue(row.id, prop.id, created.id);
                  setNewOptName("");
                  setPopoverOpen(false);
                }
              }}
              className="mt-1.5 flex items-center gap-1 border-t border-border/70 pt-1.5"
            >
              <Input
                value={newOptName}
                onChange={(e) => setNewOptName(e.target.value)}
                placeholder="New option..."
                className="h-7 text-xs"
              />
              <button
                type="submit"
                aria-label="Add option"
                className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border bg-surface hover:text-brand-purple"
              >
                <PikaIcon icon={PlusIcon} className="size-3.5" aria-hidden="true" />
              </button>
            </form>
          )}
        </PopoverContent>
      </Popover>
    );
  }

  if (prop.type === "multi_select") {
    const selectedIds = Array.isArray(val) ? val.map(String) : [];
    const selectedSet = new Set(selectedIds);
    const selectedOpts = selectedIds
      .map((id) => getPropOption(prop, id))
      .filter((o): o is DbSelectOption => Boolean(o));

    return (
      <Popover open={popoverOpen} onOpenChange={(open) => !readOnly && setPopoverOpen(open)}>
        <PopoverTrigger
          disabled={readOnly}
          onClick={(e) => e.stopPropagation()}
          className="inline-flex min-h-6 max-w-full cursor-pointer flex-wrap items-center gap-1 rounded px-0.5 text-left transition-colors hover:bg-surface/80 focus-visible:outline-2 focus-visible:outline-brand-purple disabled:cursor-default"
        >
          {selectedOpts.length > 0 ? (
            selectedOpts.map((opt) => <DbOptionPill key={opt.id} option={opt} />)
          ) : (
            <span className="text-xs text-muted-foreground/50">—</span>
          )}
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={6}
          className="w-60 p-1.5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex flex-col gap-0.5">
            {(prop.options ?? []).map((opt) => {
              const active = selectedSet.has(opt.id);
              return (
                <div
                  key={opt.id}
                  className={`flex items-center justify-between gap-1 rounded-md px-1.5 py-1 ${
                    active ? "bg-brand-purple-soft/80" : "hover:bg-surface"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      const next = active
                        ? selectedIds.filter((id) => id !== opt.id)
                        : [...selectedIds, opt.id];
                      onUpdateValue(row.id, prop.id, next);
                    }}
                    className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-1.5 text-left text-xs"
                  >
                    <DbOptionPill option={opt} />
                    {active && <CheckGlyph className="size-3 shrink-0 text-brand-purple" />}
                  </button>
                  {onChangeOptionColor && (
                    <OptionColorSwatches
                      option={opt}
                      propId={prop.id}
                      onChangeOptionColor={onChangeOptionColor}
                    />
                  )}
                </div>
              );
            })}
          </div>
          {onAddOption && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const clean = newOptName.trim();
                if (!clean) return;
                const color =
                  DB_OPTION_COLORS[((prop.options?.length ?? 0) + 1) % DB_OPTION_COLORS.length];
                const created = onAddOption(prop.id, clean, color);
                if (created) {
                  onUpdateValue(row.id, prop.id, [...selectedIds, created.id]);
                  setNewOptName("");
                }
              }}
              className="mt-1.5 flex items-center gap-1 border-t border-border/70 pt-1.5"
            >
              <Input
                value={newOptName}
                onChange={(e) => setNewOptName(e.target.value)}
                placeholder="Add tag..."
                className="h-7 text-xs"
              />
              <button
                type="submit"
                aria-label="Add tag"
                className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border bg-surface hover:text-brand-purple"
              >
                <PikaIcon icon={PlusIcon} className="size-3.5" aria-hidden="true" />
              </button>
            </form>
          )}
        </PopoverContent>
      </Popover>
    );
  }

  if (DB_PERSON_PROPS.has(prop.type)) {
    const selectedIds = Array.isArray(val) ? val.map(String).filter(Boolean) : [];
    const people = doc.people ?? [];
    const renderChips = () =>
      selectedIds.length > 0 ? (
        selectedIds.map((pid) => {
          const person = people.find((p) => p.id === pid);
          const name = person?.name ?? getPersonName(doc, pid);
          const vars = getNotionColorVars(person?.color ?? "blue");
          return (
            <span
              key={pid}
              style={{ backgroundColor: vars.bg, color: vars.fg }}
              className="inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium"
            >
              <span
                style={{ backgroundColor: vars.fg, color: "var(--background)" }}
                className="inline-flex size-3.5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold uppercase"
              >
                {name.slice(0, 1)}
              </span>
              <span className="truncate">{name}</span>
            </span>
          );
        })
      ) : (
        <span className="text-xs text-muted-foreground/50">—</span>
      );

    if (readOnly || prop.type !== "person") {
      return <div className="flex min-h-6 flex-wrap items-center gap-1">{renderChips()}</div>;
    }

    const selectedSet = new Set(selectedIds);
    return (
      <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
        <PopoverTrigger
          onClick={(e) => e.stopPropagation()}
          className="inline-flex min-h-6 max-w-full cursor-pointer flex-wrap items-center gap-1 rounded px-0.5 text-left transition-colors hover:bg-surface/80 focus-visible:outline-2 focus-visible:outline-brand-purple"
        >
          {renderChips()}
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={6}
          className="w-60 space-y-1.5 p-2"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-1 text-[11px] font-semibold text-foreground">Assign people</div>
          <div className="flex max-h-44 flex-col gap-0.5 overflow-y-auto">
            {people.length === 0 ? (
              <p className="px-2 py-2 text-[11px] text-muted-foreground">
                No workspace people yet. Add someone below.
              </p>
            ) : (
              people.map((person) => {
                const active = selectedSet.has(person.id);
                const vars = getNotionColorVars(person.color ?? "blue");
                return (
                  <button
                    key={person.id}
                    type="button"
                    onClick={() => {
                      const next = active
                        ? selectedIds.filter((id) => id !== person.id)
                        : [...selectedIds, person.id];
                      onUpdateValue(row.id, prop.id, next);
                    }}
                    className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-xs ${
                      active ? "bg-brand-purple-soft text-brand-purple" : "hover:bg-surface"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span
                        style={{ backgroundColor: vars.fg, color: "var(--background)" }}
                        className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold uppercase"
                      >
                        {person.name.slice(0, 1)}
                      </span>
                      <span className="truncate">{person.name}</span>
                    </span>
                    {active && <CheckGlyph className="size-3 shrink-0 text-brand-purple" />}
                  </button>
                );
              })
            )}
          </div>
          {onUpdatePeople && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const clean = newPersonName.trim();
                if (!clean) return;
                const existing = people.find((p) => p.name.toLowerCase() === clean.toLowerCase());
                if (existing) {
                  if (!selectedSet.has(existing.id)) {
                    onUpdateValue(row.id, prop.id, [...selectedIds, existing.id]);
                  }
                  setNewPersonName("");
                  return;
                }
                const newPerson: DbPerson = {
                  id: makeDbUid("u"),
                  name: clean,
                  color: DB_OPTION_COLORS[(people.length + 2) % DB_OPTION_COLORS.length],
                };
                onUpdatePeople([...people, newPerson], doc.defaultPersonId ?? newPerson.id);
                onUpdateValue(row.id, prop.id, [...selectedIds, newPerson.id]);
                setNewPersonName("");
              }}
              className="flex items-center gap-1 border-t border-border/70 pt-1.5"
            >
              <Input
                value={newPersonName}
                onChange={(e) => setNewPersonName(e.target.value)}
                placeholder="Add person…"
                className="h-7 text-xs"
              />
              <button
                type="submit"
                aria-label="Add person"
                className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border bg-surface hover:text-brand-purple"
              >
                <PikaIcon icon={PlusIcon} className="size-3.5" aria-hidden="true" />
              </button>
            </form>
          )}
        </PopoverContent>
      </Popover>
    );
  }

  if (prop.type === "date") {
    const parsed = parseDateRangeValue(val);
    const hasTime = Boolean(
      (parsed?.start && parsed.start.length > 10) || (parsed?.end && parsed.end.length > 10),
    );
    const display = getPropDisplayText(doc, row, prop, formulaCache, externalDbs);
    const applyDate = (startRaw: string, endRaw: string) => {
      if (!startRaw) {
        onUpdateValue(row.id, prop.id, "");
        return;
      }
      if (!endRaw || endRaw <= startRaw) {
        onUpdateValue(row.id, prop.id, startRaw);
      } else {
        onUpdateValue(row.id, prop.id, `${startRaw}/${endRaw}`);
      }
    };

    return (
      <Popover
        open={popoverOpen}
        onOpenChange={(open) => {
          if (readOnly) return;
          setPopoverOpen(open);
          if (open) setLooseDateDraft(typeof val === "string" ? val.replace("/", " → ") : "");
        }}
      >
        <PopoverTrigger
          disabled={readOnly}
          onClick={(e) => e.stopPropagation()}
          className="inline-flex min-h-6 max-w-full cursor-pointer items-center gap-1 rounded px-0.5 text-left text-xs transition-colors hover:bg-surface/80 focus-visible:outline-2 focus-visible:outline-brand-purple disabled:cursor-default"
        >
          {display ? (
            <span
              style={{
                backgroundColor: getNotionColorVars("blue").bg,
                color: getNotionColorVars("blue").fg,
              }}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums"
            >
              <PikaIcon icon={CalendarIcon} className="size-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{display}</span>
            </span>
          ) : (
            <span className="text-muted-foreground/50">—</span>
          )}
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={6}
          className="w-auto min-w-72 space-y-2.5 p-3"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-1">
            {(
              [
                { label: "Today", offset: 0 },
                { label: "Tomorrow", offset: 1 },
                { label: "+7 days", offset: 7 },
              ] as const
            ).map((preset) => {
              const ymd = addDaysToYmd(formatYmd(new Date()), preset.offset);
              const isSelected = parsed?.start.slice(0, 10) === ymd && !parsed?.end;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    onUpdateValue(row.id, prop.id, ymd);
                    setPopoverOpen(false);
                  }}
                  className={`flex-1 cursor-pointer rounded-md border px-1.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand-purple ${
                    isSelected
                      ? "border-brand-purple/50 bg-brand-purple-soft text-brand-purple"
                      : "border-border bg-surface/60 text-muted-foreground hover:bg-surface hover:text-foreground"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const parsedLoose = parseLooseDateRangeString(looseDateDraft);
              if (parsedLoose) {
                onUpdateValue(row.id, prop.id, parsedLoose);
                setPopoverOpen(false);
              }
            }}
            className="flex items-center gap-1"
          >
            <Input
              value={looseDateDraft}
              onChange={(e) => setLooseDateDraft(e.target.value)}
              placeholder="e.g. 2026-12-01 → 12-05 or 09:30"
              aria-label="Quick date text"
              className="h-7 flex-1 text-[11px]"
            />
          </form>

          {(() => {
            const parseLocalYmd = (ymd?: string): Date | undefined => {
              if (!ymd || ymd.length < 10) return undefined;
              const [y, m, d] = ymd.slice(0, 10).split("-").map(Number);
              if (!y || !m || !d) return undefined;
              return new Date(y, m - 1, d);
            };
            const fromDate = parseLocalYmd(parsed?.start);
            const toDate = parseLocalYmd(parsed?.end);
            return (
              <div className="rounded-lg border border-border/70 bg-background/80 p-1">
                <Calendar
                  mode="range"
                  selected={fromDate ? { from: fromDate, to: toDate } : undefined}
                  defaultMonth={fromDate}
                  onSelect={(range) => {
                    if (!range?.from) {
                      applyDate("", "");
                      return;
                    }
                    const sD = formatYmd(range.from);
                    const sTime =
                      hasTime && parsed?.start.length === 16
                        ? `T${parsed.start.slice(11)}`
                        : hasTime
                          ? "T09:00"
                          : "";
                    const eD = range.to && formatYmd(range.to) !== sD ? formatYmd(range.to) : "";
                    const eTime =
                      eD && hasTime && parsed?.end?.length === 16
                        ? `T${parsed.end.slice(11)}`
                        : eD && hasTime
                          ? "T17:00"
                          : "";
                    applyDate(`${sD}${sTime}`, eD ? `${eD}${eTime}` : "");
                  }}
                />
              </div>
            );
          })()}

          {hasTime && parsed && (
            <div className="grid grid-cols-2 gap-1.5">
              <div className="space-y-0.5">
                <label
                  htmlFor={startDateId}
                  className="text-[10px] font-medium text-muted-foreground"
                >
                  Start time
                </label>
                <Input
                  id={startDateId}
                  type="time"
                  aria-label="Start time"
                  value={parsed.start.length === 16 ? parsed.start.slice(11) : "09:00"}
                  onChange={(e) => {
                    const d = parsed.start.slice(0, 10) || formatYmd(new Date());
                    applyDate(`${d}T${e.target.value || "09:00"}`, parsed.end ?? "");
                  }}
                  className="h-7 w-full text-xs"
                />
              </div>
              {parsed.end && (
                <div className="space-y-0.5">
                  <label
                    htmlFor={endDateId}
                    className="text-[10px] font-medium text-muted-foreground"
                  >
                    End time
                  </label>
                  <Input
                    id={endDateId}
                    type="time"
                    aria-label="End time"
                    value={parsed.end.length === 16 ? parsed.end.slice(11) : "17:00"}
                    onChange={(e) => {
                      const endD = parsed.end.slice(0, 10);
                      applyDate(parsed.start, `${endD}T${e.target.value || "17:00"}`);
                    }}
                    className="h-7 w-full text-xs"
                  />
                </div>
              )}
            </div>
          )}

          <label className="flex cursor-pointer items-center justify-between rounded-md border border-border/60 bg-surface/40 px-2.5 py-1.5 text-[11px]">
            <span>Include time</span>
            <Checkbox
              checked={hasTime}
              onCheckedChange={(checked) => {
                if (!parsed) return;
                if (checked) {
                  const s = parsed.start.length === 10 ? `${parsed.start}T09:00` : parsed.start;
                  const en =
                    parsed.end && parsed.end.length === 10 ? `${parsed.end}T17:00` : parsed.end;
                  applyDate(s, en);
                } else {
                  applyDate(parsed.start.slice(0, 10), parsed.end ? parsed.end.slice(0, 10) : "");
                }
              }}
              className="data-checked:border-brand-purple data-checked:bg-brand-purple data-checked:text-brand-purple-foreground"
            />
          </label>

          {parsed && (
            <button
              type="button"
              onClick={() => {
                onUpdateValue(row.id, prop.id, "");
                setPopoverOpen(false);
              }}
              className="w-full cursor-pointer rounded-md border border-border py-1 text-xs text-muted-foreground hover:bg-surface hover:text-foreground"
            >
              Clear date
            </button>
          )}
        </PopoverContent>
      </Popover>
    );
  }

  if (prop.type === "files") {
    const items = getFileItems(val);
    const triggerAddFiles = async (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      const next: DbFileItem[] = [...items];
      for (const file of Array.from(fileList)) {
        if (file.size > 20 * 1024 * 1024) continue;
        try {
          let src: string;
          try {
            src = await saveVaultAsset(file);
          } catch {
            if (file.size > 15 * 1024 * 1024) continue;
            src = await readBlobAsDataUrl(file);
          }
          next.push({
            name: file.name,
            src,
            type: file.type || undefined,
            size: file.size,
          });
        } catch {
          // Ignore unreadable file
        }
      }
      onUpdateValue(row.id, prop.id, next);
    };

    const handleUploadClick = () => {
      if (getActiveSafTreeUri()) {
        void pickAndSaveNativeSafAsset("*/*")
          .then((imported) => {
            if (!imported) return;
            onUpdateValue(row.id, prop.id, [
              ...items,
              {
                name: imported.fileName,
                src: imported.assetUrl,
                type: imported.mimeType || undefined,
                size: imported.size,
              },
            ]);
          })
          .catch(() => {
            // Fall back to standard WebView file chooser if native picker fails.
            fileInputRef.current?.click();
          });
        return;
      }
      fileInputRef.current?.click();
    };

    return (
      <>
        <div className="flex min-h-6 max-w-full flex-wrap items-center gap-1">
          {items.map((item, idx) => {
            const img = isImageFileItem(item);
            return (
              <button
                key={`${item.name}-${idx}`}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (img) {
                    setLightboxFile(item);
                  } else {
                    void openResolvedDbFile(item.src);
                  }
                }}
                title={item.name}
                className="inline-flex max-w-full cursor-pointer items-center gap-1 rounded-md border border-border/70 bg-surface/60 px-1.5 py-0.5 text-[11px] font-medium text-foreground hover:border-brand-purple/40"
              >
                {img ? (
                  <DbAssetImage
                    src={item.src}
                    alt={item.name}
                    className="size-4 rounded-xs object-cover"
                  />
                ) : (
                  <PikaIcon icon={FileIcon} className="size-3 shrink-0 text-muted-foreground" />
                )}
                <span className="max-w-28 truncate">{item.name}</span>
              </button>
            );
          })}
          {!readOnly && (
            <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
              <PopoverTrigger
                onClick={(e) => e.stopPropagation()}
                aria-label="Manage files"
                className="inline-flex min-h-6 cursor-pointer items-center gap-1 rounded px-1 text-xs text-muted-foreground hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple"
              >
                <PikaIcon icon={PhotoImageIcon} className="size-3 shrink-0" aria-hidden="true" />
                {items.length === 0 && <span className="text-muted-foreground/70">Add file</span>}
              </PopoverTrigger>
              <PopoverContent
                align="start"
                sideOffset={6}
                className="w-72 space-y-2 p-2.5"
                onClick={(e) => e.stopPropagation()}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    void triggerAddFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-foreground">Files & media</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleUploadClick}
                    className="h-7 gap-1 px-2 text-[11px]"
                  >
                    <PikaIcon icon={UploadUpIcon} className="size-3" aria-hidden="true" />
                    <span>Upload</span>
                  </Button>
                </div>

                {items.length > 0 && (
                  <div className="max-h-40 space-y-1 overflow-y-auto">
                    {items.map((f, idx) => (
                      <div
                        key={`${f.name}-${idx}`}
                        className="flex items-center justify-between gap-1.5 rounded-md border border-border/60 bg-surface/40 px-2 py-1 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (isImageFileItem(f)) {
                              setLightboxFile(f);
                            } else {
                              void openResolvedDbFile(f.src);
                            }
                          }}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left hover:underline"
                        >
                          <span className="truncate">{f.name}</span>
                        </button>
                        {(() => {
                          const safeHref = sanitizeSafeFileUrl(f.src);
                          if (!safeHref) return null;
                          return (
                            <a
                              href={safeHref}
                              download={f.name}
                              aria-label={`Download ${f.name}`}
                              className="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-foreground"
                            >
                              <PikaIcon
                                icon={DownloadBarDownIcon}
                                className="size-3"
                                aria-hidden="true"
                              />
                            </a>
                          );
                        })()}
                        <button
                          type="button"
                          aria-label={`Remove ${f.name}`}
                          onClick={() =>
                            onUpdateValue(
                              row.id,
                              prop.id,
                              items.filter((_, i) => i !== idx),
                            )
                          }
                          className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-destructive"
                        >
                          <PikaIcon
                            icon={MultipleCrossCancelIcon}
                            className="size-3"
                            aria-hidden="true"
                          />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const clean = sanitizeExternalCellUrl(fileUrlDraft);
                    if (!clean) return;
                    const name = clean.split(/[?#]/)[0].split("/").filter(Boolean).pop() || clean;
                    onUpdateValue(row.id, prop.id, [...items, { name, src: clean }]);
                    setFileUrlDraft("");
                  }}
                  className="flex items-center gap-1 border-t border-border/70 pt-2"
                >
                  <Input
                    value={fileUrlDraft}
                    onChange={(e) => setFileUrlDraft(e.target.value)}
                    placeholder="Embed image or file URL…"
                    className="h-7 flex-1 text-xs"
                  />
                  <Button type="submit" variant="outline" size="sm" className="h-7 px-2 text-xs">
                    Add
                  </Button>
                </form>
              </PopoverContent>
            </Popover>
          )}
        </div>

        <Dialog open={Boolean(lightboxFile)} onOpenChange={(o) => !o && setLightboxFile(null)}>
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle className="truncate text-sm">{lightboxFile?.name}</DialogTitle>
            </DialogHeader>
            {lightboxFile && (
              <div className="flex max-h-[70vh] items-center justify-center overflow-auto rounded-lg bg-surface/40 p-2">
                <DbAssetImage
                  src={lightboxFile.src}
                  alt={lightboxFile.name}
                  className="max-h-[65vh] rounded-md object-contain"
                />
              </div>
            )}
          </DialogContent>
        </Dialog>
      </>
    );
  }

  if (prop.type === "relation") {
    const targetDoc = getRelationTargetDoc(doc, prop, externalDbs);
    const linkedIds = Array.isArray(val) ? val.map(String) : [];
    const linkedSet = new Set(linkedIds);
    const q = relationQuery.trim().toLowerCase();

    // Database-to-database relations (self DB or external .db.md)
    if (targetDoc) {
      const linkedRows = getRelationRows(doc, row, prop, externalDbs);
      const candidates = targetDoc.rows
        .filter((r) => !r.isTemplate && (targetDoc !== doc || r.id !== row.id))
        .filter((r) => !q || (r.title || "Untitled").toLowerCase().includes(q));
      const isSelf = targetDoc === doc;

      return (
        <div className="flex min-h-6 max-w-full flex-wrap items-center gap-1">
          {linkedRows.map((relRow) => (
            <span
              key={relRow.id}
              style={{
                backgroundColor: getNotionColorVars("purple").bg,
                color: getNotionColorVars("purple").fg,
              }}
              className="inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium"
            >
              <span>{relRow.icon || "↗"}</span>
              {isSelf && onOpenRow ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenRow(relRow.id);
                  }}
                  className="cursor-pointer truncate hover:underline focus-visible:outline-2 focus-visible:outline-brand-purple"
                >
                  {relRow.title || "Untitled"}
                </button>
              ) : prop.targetDbPath && onOpenVaultNote ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenVaultNote(prop.targetDbPath!);
                  }}
                  className="cursor-pointer truncate hover:underline"
                >
                  {relRow.title || "Untitled"}
                </button>
              ) : (
                <span className="truncate">{relRow.title || "Untitled"}</span>
              )}
            </span>
          ))}
          {!readOnly && (
            <Popover
              open={popoverOpen}
              onOpenChange={(open) => {
                setPopoverOpen(open);
                if (!open) {
                  setRelationQuery("");
                  setNewLinkedTitle("");
                }
              }}
            >
              <PopoverTrigger
                onClick={(e) => e.stopPropagation()}
                aria-label={linkedRows.length > 0 ? "Edit linked rows" : "Link row"}
                className="inline-flex min-h-6 cursor-pointer items-center gap-1 rounded px-1 text-left text-xs text-muted-foreground transition-colors hover:bg-surface/80 hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple"
              >
                <PikaIcon
                  icon={LinkChainHorizontalIcon}
                  className="size-3 shrink-0"
                  aria-hidden="true"
                />
                {linkedRows.length === 0 && <span className="text-muted-foreground/70">Link</span>}
              </PopoverTrigger>
              <PopoverContent
                align="start"
                sideOffset={6}
                className="w-64 space-y-1.5 p-2"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-1 text-[11px] font-semibold text-foreground">
                  Link from {targetDoc.title}
                </div>
                <Input
                  type="search"
                  value={relationQuery}
                  onChange={(e) => setRelationQuery(e.target.value)}
                  placeholder="Filter rows…"
                  className="h-7 text-xs"
                />
                <div className="max-h-48 space-y-0.5 overflow-y-auto">
                  {candidates.length === 0 ? (
                    <p className="px-2 py-2.5 text-center text-[11px] text-muted-foreground">
                      No matching rows
                    </p>
                  ) : (
                    candidates.map((cand) => {
                      const active = linkedSet.has(cand.id);
                      return (
                        <button
                          key={cand.id}
                          type="button"
                          onClick={() => {
                            const next = active
                              ? linkedIds.filter((id) => id !== cand.id)
                              : [...linkedIds, cand.id];
                            onUpdateValue(row.id, prop.id, next);
                          }}
                          className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                            active ? "bg-brand-purple-soft text-brand-purple" : "hover:bg-surface"
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span className="shrink-0 text-xs">{cand.icon || "📄"}</span>
                            <span className="truncate">{cand.title || "Untitled"}</span>
                          </span>
                          {active && <CheckGlyph className="size-3 shrink-0 text-brand-purple" />}
                        </button>
                      );
                    })
                  )}
                </div>
                {onCreateLinkedRow && prop.targetDbPath && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const clean = newLinkedTitle.trim();
                      if (!clean) return;
                      const created = onCreateLinkedRow(prop.targetDbPath!, clean);
                      if (created) {
                        onUpdateValue(row.id, prop.id, [...linkedIds, created.id]);
                        setNewLinkedTitle("");
                      }
                    }}
                    className="flex items-center gap-1 border-t border-border/70 pt-1.5"
                  >
                    <Input
                      value={newLinkedTitle}
                      onChange={(e) => setNewLinkedTitle(e.target.value)}
                      placeholder="New row title…"
                      className="h-7 flex-1 text-xs"
                    />
                    <button
                      type="submit"
                      aria-label="Create and link row"
                      className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border bg-surface hover:text-brand-purple"
                    >
                      <PikaIcon icon={PlusIcon} className="size-3.5" aria-hidden="true" />
                    </button>
                  </form>
                )}
              </PopoverContent>
            </Popover>
          )}
        </div>
      );
    }

    // Legacy vault Markdown note links fallback
    const matchingFiles = q
      ? vaultFiles.filter(
          (f) => f.title.toLowerCase().includes(q) || f.path.toLowerCase().includes(q),
        )
      : vaultFiles;

    return (
      <div className="flex min-h-6 max-w-full flex-wrap items-center gap-1">
        {linkedIds.map((target) => (
          <span
            key={target}
            style={{
              backgroundColor: getNotionColorVars("purple").bg,
              color: getNotionColorVars("purple").fg,
            }}
            className="inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium"
          >
            <PikaIcon icon={File02Icon} className="size-3 shrink-0" aria-hidden="true" />
            {onOpenVaultNote ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenVaultNote(target);
                }}
                className="cursor-pointer truncate hover:underline focus-visible:outline-2 focus-visible:outline-brand-purple"
              >
                {target.replace(/\.md$/i, "")}
              </button>
            ) : (
              <span className="truncate">{target.replace(/\.md$/i, "")}</span>
            )}
          </span>
        ))}
        {!readOnly && (
          <Popover
            open={popoverOpen}
            onOpenChange={(open) => {
              setPopoverOpen(open);
              if (!open) setRelationQuery("");
            }}
          >
            <PopoverTrigger
              onClick={(e) => e.stopPropagation()}
              aria-label={linkedIds.length > 0 ? "Edit linked notes" : "Link note"}
              className="inline-flex min-h-6 cursor-pointer items-center gap-1 rounded px-1 text-left text-xs text-muted-foreground transition-colors hover:bg-surface/80 hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand-purple"
            >
              <PikaIcon
                icon={LinkChainHorizontalIcon}
                className="size-3 shrink-0"
                aria-hidden="true"
              />
              {linkedIds.length === 0 && (
                <span className="text-muted-foreground/70">Link note</span>
              )}
            </PopoverTrigger>
            <PopoverContent
              align="start"
              sideOffset={6}
              className="w-64 space-y-1.5 p-2"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-1 text-[11px] font-semibold text-foreground">Link vault notes</div>
              {vaultFiles.length > 6 && (
                <Input
                  type="search"
                  value={relationQuery}
                  onChange={(e) => setRelationQuery(e.target.value)}
                  placeholder="Filter notes…"
                  aria-label="Filter vault notes"
                  className="h-7 text-xs"
                />
              )}
              <div className="max-h-52 space-y-0.5 overflow-y-auto">
                {matchingFiles.length === 0 ? (
                  <p className="px-2 py-3 text-center text-[11px] text-muted-foreground">
                    No matching notes
                  </p>
                ) : (
                  matchingFiles.map((f) => {
                    const active = linkedSet.has(f.path);
                    return (
                      <button
                        key={f.path}
                        type="button"
                        onClick={() => {
                          const next = active
                            ? linkedIds.filter((item) => item !== f.path)
                            : [...linkedIds, f.path];
                          onUpdateValue(row.id, prop.id, next);
                        }}
                        className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                          active ? "bg-brand-purple-soft text-brand-purple" : "hover:bg-surface"
                        }`}
                      >
                        <span className="truncate">{f.title}</span>
                        {active && <CheckGlyph className="size-3 shrink-0 text-brand-purple" />}
                      </button>
                    );
                  })
                )}
              </div>
            </PopoverContent>
          </Popover>
        )}
      </div>
    );
  }

  if (prop.type === "rollup") {
    const relProp = doc.props.find((p) => p.id === prop.relPropId && p.type === "relation");
    const targetDoc = relProp ? getRelationTargetDoc(doc, relProp, externalDbs) : null;
    const targetProp = targetDoc?.props.find((p) => p.id === prop.targetPropId);
    const calc = prop.rollupCalc ?? "show";
    if (
      (calc === "show" || calc === "show_unique") &&
      targetDoc &&
      targetProp &&
      isOptionProp(targetProp.type)
    ) {
      const res = computeRollupResult(doc, row, prop, formulaCache, new Set(), externalDbs);
      const opts = res.list
        .map((name) => targetProp.options?.find((o) => o.name === name))
        .filter((o): o is DbSelectOption => Boolean(o));
      if (opts.length > 0) {
        return (
          <div className="flex min-h-6 flex-wrap items-center gap-1">
            {opts.map((o, i) => (
              <DbOptionPill
                key={`${o.id}-${i}`}
                option={o}
                isStatus={targetProp.type === "status"}
              />
            ))}
          </div>
        );
      }
    }
    const text = getPropDisplayText(doc, row, prop, formulaCache, externalDbs);
    return (
      <span className="min-w-0 truncate text-xs font-medium text-muted-foreground tabular-nums">
        {text || <span className="text-muted-foreground/50">—</span>}
      </span>
    );
  }

  if (editingText && !readOnly) {
    const commitDraft = () => {
      setEditingText(false);
      if (prop.type === "number") {
        const clean = draft.trim();
        if (!clean) {
          onUpdateValue(row.id, prop.id, null);
        } else {
          const num = parseFloat(clean.replace(/[,₹$₩%\s]/g, ""));
          if (Number.isFinite(num)) onUpdateValue(row.id, prop.id, num);
        }
      } else {
        onUpdateValue(row.id, prop.id, draft);
      }
    };

    return (
      <Input
        ref={inputRef}
        type={prop.type === "email" ? "email" : prop.type === "phone" ? "tel" : "text"}
        value={draft}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitDraft}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key === "Enter") {
            e.preventDefault();
            commitDraft();
          } else if (e.key === "Escape") {
            e.preventDefault();
            setEditingText(false);
          }
        }}
        className="h-7 w-full rounded border-brand-purple/50 bg-background px-1.5 text-xs shadow-none"
      />
    );
  }

  const displayText = getPropDisplayText(doc, row, prop, formulaCache, externalDbs);
  const safeUrl =
    prop.type === "url" && typeof val === "string" ? sanitizeExternalCellUrl(val) : null;

  return (
    <div className="group/cell flex min-h-6 w-full items-center justify-between gap-1.5 rounded px-0.5">
      {prop.type === "title" && onUpdateRowIcon && !compact && (
        <RowIconPicker
          icon={row.icon}
          disabled={readOnly}
          onSelect={(em) => onUpdateRowIcon(row.id, em)}
        />
      )}

      {prop.type === "url" && safeUrl ? (
        <a
          href={safeUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          style={{
            backgroundColor: getNotionColorVars("blue").bg,
            color: getNotionColorVars("blue").fg,
          }}
          className="inline-flex min-w-0 items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-[11px] font-medium underline-offset-2 hover:underline"
        >
          <PikaIcon icon={LinkChainHorizontalIcon} className="size-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{displayText}</span>
        </a>
      ) : prop.type === "email" && displayText ? (
        <a
          href={`mailto:${displayText}`}
          onClick={(e) => e.stopPropagation()}
          style={{
            backgroundColor: getNotionColorVars("green").bg,
            color: getNotionColorVars("green").fg,
          }}
          className="inline-flex min-w-0 items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-[11px] font-medium underline-offset-2 hover:underline"
        >
          <PikaIcon icon={EnvelopeIcon} className="size-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{displayText}</span>
        </a>
      ) : prop.type === "phone" && displayText ? (
        <a
          href={`tel:${displayText.replace(/[^\d+]/g, "")}`}
          onClick={(e) => e.stopPropagation()}
          style={{
            backgroundColor: getNotionColorVars("brown").bg,
            color: getNotionColorVars("brown").fg,
          }}
          className="inline-flex min-w-0 items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums underline-offset-2 hover:underline"
        >
          <PikaIcon icon={PhoneIcon} className="size-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{displayText}</span>
        </a>
      ) : readOnly ? (
        <span
          className={`min-w-0 flex-1 truncate text-xs tabular-nums ${
            prop.type === "unique_id"
              ? "inline-flex w-fit rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
              : prop.type === "formula"
                ? "font-medium text-brand-purple"
                : "text-muted-foreground"
          }`}
        >
          {displayText || <span className="text-muted-foreground/50">—</span>}
        </span>
      ) : (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setDraft(val == null ? "" : String(val));
            setEditingText(true);
          }}
          className="min-w-0 flex-1 cursor-text truncate rounded px-1 py-0.5 text-left text-xs hover:bg-surface/75 focus-visible:outline-2 focus-visible:outline-brand-purple"
        >
          <span
            className={
              prop.type === "title"
                ? "font-medium text-foreground"
                : prop.type === "number"
                  ? "inline-block rounded bg-surface/80 px-1.5 py-0.5 font-medium tabular-nums text-foreground"
                  : "text-foreground"
            }
          >
            {displayText || (
              <span className="text-muted-foreground/50">
                {prop.type === "title" ? "Untitled" : "—"}
              </span>
            )}
          </span>
        </button>
      )}

      {prop.type === "title" && onOpenRow && !compact && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenRow(row.id);
          }}
          aria-label={`Open ${row.title || "Untitled"} in side peek`}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-border/80 bg-card px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase opacity-0 shadow-2xs transition-opacity group-hover/cell:opacity-100 group-focus-within/cell:opacity-100 pointer-coarse:opacity-85 hover:border-brand-purple/40 hover:text-brand-purple focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-brand-purple"
        >
          <PikaIcon icon={ExternalLinkSquareIcon} className="size-2.5" aria-hidden="true" />
          <span>Open</span>
        </button>
      )}
    </div>
  );
}
