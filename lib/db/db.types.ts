export const DB_FILE_EXTENSION = ".db.md";

export type DbPropType =
  | "title"
  | "text"
  | "number"
  | "select"
  | "multi_select"
  | "status"
  | "date"
  | "checkbox"
  | "url"
  | "email"
  | "phone"
  | "person"
  | "created_time"
  | "last_edited_time"
  | "created_by"
  | "last_edited_by"
  | "formula"
  | "relation"
  | "rollup"
  | "files"
  | "button"
  | "unique_id";

export type DbViewType =
  | "table"
  | "board"
  | "timeline"
  | "chart"
  | "calendar"
  | "gallery"
  | "list"
  | "form"
  | "feed";

export type DbOptionColor =
  | "default"
  | "gray"
  | "brown"
  | "orange"
  | "yellow"
  | "green"
  | "blue"
  | "purple"
  | "pink"
  | "red";

export type DbStatusGroup = "todo" | "doing" | "done";
export type DbNumberFormat = "number" | "comma" | "percent" | "usd" | "inr" | "won";

export type DbCalcFn =
  | "count_all"
  | "count_values"
  | "unique"
  | "empty"
  | "not_empty"
  | "percent_empty"
  | "percent_not_empty"
  | "sum"
  | "average"
  | "median"
  | "min"
  | "max"
  | "range"
  | "checked"
  | "unchecked"
  | "percent_checked"
  | "percent_unchecked"
  | "earliest"
  | "latest"
  | "date_range";

export type DbRollupCalc =
  | "show"
  | "show_unique"
  | "count"
  | "count_values"
  | "unique"
  | "empty"
  | "not_empty"
  | "percent_empty"
  | "percent_not_empty"
  | "sum"
  | "avg"
  | "median"
  | "min"
  | "max"
  | "range"
  | "checked"
  | "unchecked"
  | "percent_checked"
  | "percent_unchecked"
  | "percent_done"
  | "earliest"
  | "latest"
  | "date_range";

export interface DbPerson {
  id: string;
  name: string;
  email?: string;
  color?: DbOptionColor;
}

export interface DbFileItem {
  name: string;
  src: string;
  type?: string;
  size?: number;
}

export interface DbButtonSetAction {
  prop: string;
  value: string;
}

export interface DbButtonAction {
  kind: "set" | "open" | "url";
  sets?: DbButtonSetAction[];
  url?: string;
}

export interface DbSelectOption {
  id: string;
  name: string;
  color: DbOptionColor;
  group?: DbStatusGroup;
}

export interface DbProperty {
  id: string;
  name: string;
  type: DbPropType;
  options?: DbSelectOption[];
  defaultOption?: string;
  defaultBackfilled?: string;
  format?: DbNumberFormat;
  expr?: string;
  prefix?: string;
  next?: number;
  /** Relation: `"__self__"` or `.db.md` vault path. Omit/empty supports legacy note-path links. */
  targetDbPath?: string;
  pairPropId?: string;
  /** Rollup configuration */
  relPropId?: string;
  targetPropId?: string;
  rollupCalc?: DbRollupCalc;
  /** Button configuration */
  buttonLabel?: string;
  buttonAction?: DbButtonAction;
}

export interface DbFilterRule {
  id: string;
  prop: string;
  op: string;
  value: string;
}

export interface DbFilterGroupNode {
  id: string;
  group: "and" | "or";
  items: DbFilterNode[];
}

export type DbFilterNode = DbFilterRule | DbFilterGroupNode;

export interface DbSortRule {
  prop: string;
  desc?: boolean;
}

export interface DbGroupConfig {
  by?: "relative" | "day" | "week" | "month" | "year" | "alpha" | "exact" | "group";
  step?: number;
  sort?: "" | "asc" | "desc";
  hideEmpty?: boolean;
  collapsed?: string[];
  hidden?: string[];
}

export interface DbColCalcConfig {
  prop: string;
  fn: DbCalcFn;
}

export interface DbTimelineConfig {
  unit: "day" | "week" | "month" | "quarter" | "year";
  showTable?: boolean;
  endProp?: string;
  cols?: string[];
  showDeps?: boolean;
}

export interface DbChartConfig {
  kind: "bar" | "hbar" | "line" | "donut";
  xProp?: string;
  yProp?: string;
  agg: "count" | "sum" | "avg" | "min" | "max";
  groupProp?: string;
  xUnit?: "day" | "week" | "month" | "year";
  byGroup?: boolean;
  sort?: "default" | "val_desc" | "val_asc" | "label_asc" | "label_desc";
  omitEmpty?: boolean;
  palette?: "auto" | "mono" | "vivid" | "warm" | "cool";
  height?: "compact" | "medium" | "tall";
  showLegend?: boolean;
  showValues?: boolean;
  showGrid?: boolean;
}

export type DbFormFieldConditionOp =
  | "equals"
  | "not_equals"
  | "contains"
  | "is_checked"
  | "not_empty";

export interface DbFormFieldCondition {
  prop: string;
  op: DbFormFieldConditionOp;
  value?: string;
}

export type DbFormAccent = "default" | "purple" | "blue" | "green" | "orange" | "pink";

export interface DbFormField {
  prop: string;
  label?: string;
  description?: string;
  placeholder?: string;
  required?: boolean;
  hidden?: boolean;
  multiline?: boolean;
  width?: "full" | "half";
  min?: number;
  max?: number;
  step?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  patternMessage?: string;
  defaultValue?: string;
  showIf?: DbFormFieldCondition;
}

export interface DbFormTallySource {
  formId: string;
  publicUrl?: string;
  embedUrl?: string;
  status?: "DRAFT" | "PUBLISHED";
  workspaceId?: string;
  lastSyncAt?: string;
  lastSubmissionId?: string;
  questionMap?: Record<string, string>;
  publishedSignature?: string;
}

export interface DbFormConfig {
  title?: string;
  description?: string;
  fields?: DbFormField[];
  submitLabel?: string;
  successTitle?: string;
  successMessage?: string;
  allowAnother?: boolean;
  redirectUrl?: string;
  showProgress?: boolean;
  acceptingResponses?: boolean;
  closedMessage?: string;
  responseLimit?: number;
  accent?: DbFormAccent;
  includeNotes?: boolean;
  notesLabel?: string;
  tally?: DbFormTallySource;
}

export interface DbFeedConfig {
  showBody?: boolean;
}

export interface DbAutomationAction {
  prop: string;
  value?: DbPropValue;
  now?: boolean;
  clear?: boolean;
}

export interface DbAutomation {
  id: string;
  name: string;
  enabled: boolean;
  trigger: { type: "add" } | { type: "edit"; prop: string; to?: string };
  actions: DbAutomationAction[];
}

export interface DbSubitemsConfig {
  parentProp: string;
  childrenProp: string;
}

export interface DbDepsConfig {
  blockedByProp: string;
  blockingProp: string;
  shift: "overlap" | "gap" | "none";
  weekends?: boolean;
  dateProp?: string;
}

export interface DbView {
  id: string;
  name: string;
  type: DbViewType;
  filters: DbFilterRule[];
  filterTree?: DbFilterNode[];
  filterOp: "and" | "or";
  sorts: DbSortRule[];
  hidden: string[];
  order: string[];
  widths: Record<string, number>;
  wrapCols?: string[];
  freezeCol?: string;
  group?: string;
  groupCfg?: DbGroupConfig;
  groupByStatusGroup?: boolean;
  subGroup?: string;
  subGroupCfg?: DbGroupConfig;
  colCalc?: DbColCalcConfig;
  dateProp?: string;
  calMode?: "month" | "week" | "day" | "list";
  cardSize?: "small" | "medium" | "large";
  coverProp?: "body" | "none" | string;
  openMode?: "side" | "center" | "full";
  subMode?: "nested" | "parents" | "flat";
  subOpen?: string[];
  locked?: boolean;
  calc?: Record<string, DbCalcFn>;
  timeline?: DbTimelineConfig;
  chart?: DbChartConfig;
  form?: DbFormConfig;
  feed?: DbFeedConfig;
}

export type DbPropValue = string | number | boolean | string[] | DbFileItem[] | null | undefined;

export interface DbRowTallySource {
  formId: string;
  submissionId: string;
  submittedAt?: string;
  respondentId?: string;
}

export interface DbRow {
  id: string;
  title: string;
  icon?: string;
  cover?: string;
  coverPos?: number;
  props: Record<string, DbPropValue>;
  body: string;
  linkedNotePath?: string;
  isTemplate?: boolean;
  createdBy?: string;
  lastEditedBy?: string;
  createdAt: string;
  updatedAt: string;
  tallySource?: DbRowTallySource;
}

export interface ModusDatabaseDoc {
  schemaVersion: 1;
  title: string;
  description?: string;
  props: DbProperty[];
  views: DbView[];
  rows: DbRow[];
  people?: DbPerson[];
  defaultPersonId?: string;
  automations?: DbAutomation[];
  subitems?: DbSubitemsConfig;
  deps?: DbDepsConfig;
  defaultTemplateId?: string;
  locked?: boolean;
  linkedSourcePath?: string;
}

export type DbExternalDbMap = Record<string, ModusDatabaseDoc>;

export const SELF_DB_TARGET = "__self__";
