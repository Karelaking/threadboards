export interface FxDate extends Date {
  __fxHasTime?: boolean;
  __fxEnd?: FxDate | null;
}

export type FxValue = string | number | boolean | FxDate | Date | FxValue[] | null;

export type FxToken =
  | { t: "num"; v: number; at: number; end: number }
  | { t: "str"; v: string; at: number; end: number }
  | { t: "id"; v: string; at: number; end: number }
  | { t: "op"; v: string; at: number; end: number };

export type FxAst =
  | { k: "lit"; v: string | number | boolean }
  | { k: "name"; n: string }
  | { k: "call"; n: string; args: FxAst[] }
  | { k: "bin"; op: string; a: FxAst; b: FxAst }
  | { k: "neg"; a: FxAst }
  | { k: "not"; a: FxAst }
  | { k: "if"; c: FxAst; a: FxAst; b: FxAst };

export type FxContext = {
  getPropValue: (propNameOrId: string) => FxValue;
  hasProp?: (propNameOrId: string) => boolean;
  rowId?: string;
};

export interface FxHelpItem {
  signature: string;
  insert: string;
  description: string;
}

export const FX_FUNCTION_HELP: FxHelpItem[] = [
  { signature: 'prop("Name")', insert: 'prop("', description: "Property value" },
  { signature: "if(cond, then, else)", insert: "if(", description: "Conditional branch" },
  { signature: "ifs(c1, v1, c2, v2, ...)", insert: "ifs(", description: "Multiple conditions" },
  { signature: "and(a, b, ...)", insert: "and(", description: "All truthy" },
  { signature: "or(a, b, ...)", insert: "or(", description: "Any truthy" },
  { signature: "not(a)", insert: "not(", description: "Logical negation" },
  { signature: "empty(value)", insert: "empty(", description: "Whether value is empty" },
  { signature: "concat(a, b, ...)", insert: "concat(", description: "Join text or lists" },
  { signature: 'join(list, ", ")', insert: "join(", description: "Join list with separator" },
  { signature: "format(value)", insert: "format(", description: "Convert to text" },
  { signature: "length(value)", insert: "length(", description: "Character or list count" },
  { signature: "contains(text, sub)", insert: "contains(", description: "Substring or item check" },
  { signature: "test(text, regex)", insert: "test(", description: "Regex match check" },
  { signature: "replace(text, pat, rep)", insert: "replace(", description: "Replace first match" },
  {
    signature: "replaceAll(text, pat, rep)",
    insert: "replaceAll(",
    description: "Replace all matches",
  },
  { signature: "lower(text)", insert: "lower(", description: "Lowercase" },
  { signature: "upper(text)", insert: "upper(", description: "Uppercase" },
  { signature: "trim(text)", insert: "trim(", description: "Strip outer whitespace" },
  {
    signature: "slice(text, start, end)",
    insert: "slice(",
    description: "Substring or list slice",
  },
  { signature: "first(list)", insert: "first(", description: "First list item" },
  { signature: "last(list)", insert: "last(", description: "Last list item" },
  { signature: "unique(list)", insert: "unique(", description: "Deduplicate list" },
  { signature: "toNumber(value)", insert: "toNumber(", description: "Convert to number" },
  { signature: "round(num, digits)", insert: "round(", description: "Round number" },
  { signature: "floor(num)", insert: "floor(", description: "Round down" },
  { signature: "ceil(num)", insert: "ceil(", description: "Round up" },
  { signature: "abs(num)", insert: "abs(", description: "Absolute value" },
  { signature: "min(a, b, ...)", insert: "min(", description: "Minimum number" },
  { signature: "max(a, b, ...)", insert: "max(", description: "Maximum number" },
  { signature: "sum(a, b, ...)", insert: "sum(", description: "Sum numbers" },
  { signature: "mean(a, b, ...)", insert: "mean(", description: "Average" },
  { signature: "median(a, b, ...)", insert: "median(", description: "Median" },
  { signature: "now()", insert: "now()", description: "Current date & time" },
  { signature: "today()", insert: "today()", description: "Today's date" },
  { signature: 'dateAdd(date, n, "days")', insert: "dateAdd(", description: "Add time unit" },
  {
    signature: 'dateSubtract(date, n, "days")',
    insert: "dateSubtract(",
    description: "Subtract time unit",
  },
  {
    signature: 'dateBetween(d1, d2, "days")',
    insert: "dateBetween(",
    description: "Difference d1 - d2",
  },
  {
    signature: 'formatDate(date, "YYYY-MM-DD")',
    insert: "formatDate(",
    description: "Format date string",
  },
  { signature: "dateStart(date)", insert: "dateStart(", description: "Start of range" },
  { signature: "dateEnd(date)", insert: "dateEnd(", description: "End of range" },
  { signature: "dateRange(start, end)", insert: "dateRange(", description: "Create date range" },
  {
    signature: "year(date)",
    insert: "year(",
    description: "year / month / date / day / hour / minute",
  },
  { signature: "id()", insert: "id()", description: "Row ID" },
];
