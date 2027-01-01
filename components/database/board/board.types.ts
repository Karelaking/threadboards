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
import { computeColumnCalc } from "@/lib/modus-db";
import type { FxValue } from "@/lib/modus-db-formula";
import type { VaultFileRecord } from "@/lib/modus-vault";

export interface DbBoardViewProps {
  doc: ModusDatabaseDoc;
  view: DbView;
  rows: DbRow[];
  hasActiveFilter?: boolean;
  formulaCache: Map<string, FxValue>;
  externalDbs?: DbExternalDbMap;
  vaultFiles: VaultFileRecord[];
  readOnlyMode?: boolean;
  onUpdateValue: (rowId: string, propId: string, nextVal: DbPropValue) => void;
  onAddOption: (propId: string, name: string, color?: DbOptionColor) => DbSelectOption | null;
  onChangeOptionColor: (propId: string, optionId: string, color: DbOptionColor) => void;
  onAddRowWithPreset: (preset: Record<string, DbPropValue>) => void;
  onOpenRow: (rowId: string) => void;
  onDuplicateRow?: (rowId: string) => void;
  onDeleteRow?: (rowId: string) => void;
  onAddSubitem?: (parentRowId: string) => void;
  onOpenVaultNote: (target: string) => void;
  onUpdateView?: (patch: Partial<DbView>) => void;
  onExecuteButton?: (rowId: string, prop: DbProperty) => void;
  onUpdatePeople?: (people: DbPerson[], defaultPersonId?: string) => void;
  onCreateLinkedRow?: (targetDbPath: string, title: string) => DbRow | null;
  onClearFilters?: () => void;
}

export function getColumnMetricText(
  doc: ModusDatabaseDoc,
  view: DbView,
  bucketRows: DbRow[],
  formulaCache: Map<string, FxValue>,
  externalDbs?: DbExternalDbMap,
): string {
  if (!view.colCalc) return String(bucketRows.length);
  const prop = doc.props.find((p) => p.id === view.colCalc?.prop);
  if (!prop) return String(bucketRows.length);
  return computeColumnCalc(doc, prop, bucketRows, view.colCalc.fn, formulaCache, externalDbs);
}
