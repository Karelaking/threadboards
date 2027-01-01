import {
  DB_OPTION_COLORS,
  type DbOptionColor,
  type DbProperty,
  type DbSelectOption,
  makeDbUid,
} from "@/lib/modus-db";

export function nextOptionColorForProp(prop: DbProperty): DbOptionColor {
  return DB_OPTION_COLORS[((prop.options?.length ?? 0) + 1) % DB_OPTION_COLORS.length];
}

export function createNewOptionObject(
  name: string,
  color: DbOptionColor,
  isStatus: boolean,
): DbSelectOption {
  return {
    id: makeDbUid("opt"),
    name,
    color,
    ...(isStatus ? { group: "todo" as const } : {}),
  };
}
