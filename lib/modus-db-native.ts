import { invoke } from "@tauri-apps/api/core";

import { isTauriRuntime } from "@/lib/platform";

export interface NativeDbRowInput {
  id: string;
  values: Record<string, unknown>;
}

export type NativeDbFilterNode =
  | {
      id?: string;
      group: "and" | "or";
      items: NativeDbFilterNode[];
    }
  | {
      id?: string;
      prop: string;
      op: string;
      value: string;
    };

export interface NativeDbSortRule {
  prop: string;
  desc?: boolean;
}

export interface NativeDbColCalcRequest {
  prop: string;
  fn_name: string;
}

export interface NativeDbQueryRequest {
  rows: NativeDbRowInput[];
  filter?: NativeDbFilterNode | null;
  sorts?: NativeDbSortRule[];
  search?: string | null;
  group_by?: string | null;
  calcs?: NativeDbColCalcRequest[];
  offset?: number;
  limit?: number | null;
}

export interface NativeDbQueryResponse {
  total_rows: number;
  filtered_rows: number;
  rows: NativeDbRowInput[];
  groups: Array<{ key: string; count: number; row_ids: string[] }>;
  calcs: Array<{ prop: string; fn_name: string; value: unknown }>;
}

export interface NativeDbFormulaBatchRequest {
  expr: string;
  rows: NativeDbRowInput[];
  prop_name_to_id: Record<string, string>;
}

export interface NativeDbFormulaBatchResponse {
  values: Record<string, unknown>;
  error: string | null;
}

export interface NativeDbCsvParseResult {
  headers: string[];
  rows: string[][];
}

export function isDbEngineNativeAvailable(): boolean {
  return isTauriRuntime();
}

export async function dbQueryViewNative(
  req: NativeDbQueryRequest,
): Promise<NativeDbQueryResponse> {
  return invoke<NativeDbQueryResponse>("db_query_view_native", { req });
}

export async function dbEvalFormulaBatchNative(
  req: NativeDbFormulaBatchRequest,
): Promise<NativeDbFormulaBatchResponse> {
  return invoke<NativeDbFormulaBatchResponse>("db_eval_formula_batch_native", { req });
}

export async function dbParseCsvNative(input: string): Promise<NativeDbCsvParseResult> {
  return invoke<NativeDbCsvParseResult>("db_parse_csv_native", { input });
}
