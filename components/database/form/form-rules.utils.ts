import type { FieldValues } from "react-hook-form";

import {
  type DbFormAccent,
  type DbFormField,
  type DbFormFieldConditionOp,
  type DbOptionColor,
  type DbProperty,
  type DbPropType,
} from "@/lib/modus-db";

export const NOTES_FIELD_KEY = "__form_notes__";

export const ACCENT_OPTIONS: { value: DbFormAccent; label: string; colorVar: string }[] = [
  { value: "default", label: "Neutral", colorVar: "var(--border)" },
  { value: "purple", label: "Purple", colorVar: "var(--brand-purple)" },
  { value: "blue", label: "Blue", colorVar: "var(--notion-t-blue)" },
  { value: "green", label: "Green", colorVar: "var(--notion-t-green)" },
  { value: "orange", label: "Orange", colorVar: "var(--notion-t-orange)" },
  { value: "pink", label: "Pink", colorVar: "var(--notion-t-pink)" },
];

export const CREATE_FIELD_OPTIONS: {
  value: string;
  label: string;
  type: DbPropType;
  multiline?: boolean;
}[] = [
  { value: "text", label: "Short text", type: "text" },
  { value: "long_text", label: "Long text (paragraph)", type: "text", multiline: true },
  { value: "number", label: "Number / rating", type: "number" },
  { value: "select", label: "Single choice (radio / dropdown)", type: "select" },
  { value: "multi_select", label: "Multiple choice (checkboxes)", type: "multi_select" },
  { value: "status", label: "Status", type: "status" },
  { value: "date", label: "Date", type: "date" },
  { value: "checkbox", label: "Yes / No checkbox", type: "checkbox" },
  { value: "email", label: "Email address", type: "email" },
  { value: "url", label: "Website URL", type: "url" },
  { value: "phone", label: "Phone number", type: "phone" },
  { value: "person", label: "Person", type: "person" },
  { value: "files", label: "Files & attachments", type: "files" },
  { value: "relation", label: "Relation", type: "relation" },
];

export const CONDITION_OPS: {
  value: DbFormFieldConditionOp;
  label: string;
  needsValue: boolean;
}[] = [
  { value: "equals", label: "equals", needsValue: true },
  { value: "not_equals", label: "does not equal", needsValue: true },
  { value: "contains", label: "contains", needsValue: true },
  { value: "is_checked", label: "is checked", needsValue: false },
  { value: "not_empty", label: "is not empty", needsValue: false },
];

export const OPTION_COLOR_CYCLE: DbOptionColor[] = [
  "purple",
  "blue",
  "green",
  "orange",
  "pink",
  "yellow",
  "gray",
  "red",
  "brown",
];

export function isValueEmpty(val: unknown): boolean {
  if (val === undefined || val === null) return true;
  if (typeof val === "string") return val.trim().length === 0;
  if (typeof val === "boolean") return !val;
  if (Array.isArray(val)) return val.length === 0;
  return false;
}

export function getFieldKey(prop: DbProperty): string {
  return prop.type === "title" ? "__title__" : prop.id;
}

export function evaluateCondition(
  field: DbFormField,
  values: FieldValues,
  propsById: Map<string, DbProperty>,
): boolean {
  const cond = field.showIf;
  if (!cond) return true;
  const targetProp = propsById.get(cond.prop);
  if (!targetProp) return true;
  const raw = values[getFieldKey(targetProp)];
  const expected = (cond.value ?? "").trim().toLowerCase();

  switch (cond.op) {
    case "is_checked":
      return raw === true;
    case "not_empty":
      return !isValueEmpty(raw);
    case "equals": {
      if (Array.isArray(raw)) {
        return raw.some((entry) => String(entry).toLowerCase() === expected);
      }
      return (
        String(raw ?? "")
          .trim()
          .toLowerCase() === expected
      );
    }
    case "not_equals": {
      if (Array.isArray(raw)) {
        return !raw.some((entry) => String(entry).toLowerCase() === expected);
      }
      return (
        String(raw ?? "")
          .trim()
          .toLowerCase() !== expected
      );
    }
    case "contains": {
      if (Array.isArray(raw)) {
        return raw.some((entry) => String(entry).toLowerCase().includes(expected));
      }
      return String(raw ?? "")
        .toLowerCase()
        .includes(expected);
    }
    default:
      return true;
  }
}

export function compileSafeRegex(raw?: string): RegExp | null {
  if (!raw || !raw.trim()) return null;
  try {
    return new RegExp(raw);
  } catch {
    return null;
  }
}

export function buildDefaultValues(
  configuredFields: DbFormField[],
  propsById: Map<string, DbProperty>,
): Record<string, unknown> {
  const defaults: Record<string, unknown> = { [NOTES_FIELD_KEY]: "" };
  for (const field of configuredFields) {
    const prop = propsById.get(field.prop);
    if (!prop) continue;
    const key = getFieldKey(prop);
    const dv = field.defaultValue;
    if (prop.type === "checkbox") {
      defaults[key] = dv === "true";
    } else if (prop.type === "multi_select") {
      defaults[key] = dv
        ? dv
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
    } else if (prop.type === "number") {
      defaults[key] = dv ?? "";
    } else if (prop.type === "person" || prop.type === "files" || prop.type === "relation") {
      defaults[key] = [];
    } else {
      defaults[key] = dv ?? "";
    }
  }
  return defaults;
}

export function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function safeSlug(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "form"
  );
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
