"use client";

import * as React from "react";
import { PikaIcon } from "@pikaicons/react";
import { MultipleCrossCancelIcon, PlusIcon } from "@pikaicons/core-free";

import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import {
  DB_PERSON_PROPS,
  DB_RELATIVE_DATES,
  DB_STATUS_GROUP_LABELS,
  type DbExternalDbMap,
  type DbFilterGroupNode,
  type DbFilterNode,
  type DbFilterRule,
  type DbProperty,
  type DbStatusGroup,
  type DbView,
  FILTER_OPS_BY_KIND,
  formatYmd,
  getFilterOpKindForProp,
  isFilterGroupNode,
  isOptionProp,
  makeDbUid,
  type ModusDatabaseDoc,
} from "@/lib/modus-db";
import type { FxValue } from "@/lib/modus-db-formula";

function updateNodeAtPath(
  items: DbFilterNode[],
  path: number[],
  updater: (list: DbFilterNode[], idx: number) => void,
): DbFilterNode[] {
  const clone = structuredClone(items);
  let cur: DbFilterNode[] = clone;
  for (let i = 0; i < path.length - 1; i++) {
    const child = cur[path[i]];
    if (!child || !isFilterGroupNode(child)) return clone;
    cur = child.items;
  }
  updater(cur, path[path.length - 1]);
  return clone;
}

export function DbFilterTreeBuilder({
  doc,
  view,
  formulaCache,
  externalDbs,
  onUpdateNodes,
  onClearAll,
}: {
  doc: ModusDatabaseDoc;
  view: DbView;
  formulaCache: Map<string, FxValue>;
  externalDbs?: DbExternalDbMap;
  onUpdateNodes: (nodes: DbFilterNode[], rootOp?: "and" | "or") => void;
  onClearAll: () => void;
}) {
  const rootNodes: DbFilterNode[] =
    view.filterTree && view.filterTree.length > 0 ? view.filterTree : view.filters;

  const makeRuleForProp = (prop: DbProperty): DbFilterRule => {
    const kind = getFilterOpKindForProp(doc, prop, formulaCache, externalDbs);
    return {
      id: makeDbUid("f"),
      prop: prop.id,
      op: FILTER_OPS_BY_KIND[kind][0].op,
      value: "",
    };
  };

  const renderRuleValue = (
    prop: DbProperty,
    rule: DbFilterRule,
    updateVal: (val: string) => void,
  ) => {
    const noVal = ["empty", "not_empty", "checked", "unchecked"].includes(rule.op);
    if (noVal) return null;
    const kind = getFilterOpKindForProp(doc, prop, formulaCache, externalDbs);

    if (kind === "option" || (kind === "multi" && isOptionProp(prop.type))) {
      return (
        <NativeSelect
          size="sm"
          value={rule.value}
          onChange={(e) => updateVal(e.target.value)}
          className="h-7 min-w-28 text-xs"
        >
          <NativeSelectOption value="">Any</NativeSelectOption>
          {prop.type === "status" &&
            (Object.keys(DB_STATUS_GROUP_LABELS) as DbStatusGroup[]).map((gk) => (
              <NativeSelectOption key={`g:${gk}`} value={`g:${gk}`}>
                Group: {DB_STATUS_GROUP_LABELS[gk]}
              </NativeSelectOption>
            ))}
          {(prop.options ?? []).map((opt) => (
            <NativeSelectOption key={opt.id} value={opt.id}>
              {opt.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      );
    }

    if (DB_PERSON_PROPS.has(prop.type)) {
      return (
        <NativeSelect
          size="sm"
          value={rule.value}
          onChange={(e) => updateVal(e.target.value)}
          className="h-7 min-w-28 text-xs"
        >
          <NativeSelectOption value="">Any person</NativeSelectOption>
          {(doc.people ?? []).map((person) => (
            <NativeSelectOption key={person.id} value={person.id}>
              {person.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      );
    }

    if (kind === "date") {
      const isExact = /^\d{4}-\d{2}-\d{2}/.test(rule.value);
      return (
        <div className="flex items-center gap-1">
          <NativeSelect
            size="sm"
            value={isExact ? "__exact__" : rule.value}
            onChange={(e) =>
              updateVal(e.target.value === "__exact__" ? formatYmd(new Date()) : e.target.value)
            }
            className="h-7 min-w-28 text-xs"
          >
            <NativeSelectOption value="">Pick date…</NativeSelectOption>
            {Object.entries(DB_RELATIVE_DATES).map(([k, spec]) => (
              <NativeSelectOption key={k} value={k}>
                {spec.label}
              </NativeSelectOption>
            ))}
            <NativeSelectOption value="__exact__">Exact date…</NativeSelectOption>
          </NativeSelect>
          {isExact && (
            <Input
              type="date"
              value={rule.value.slice(0, 10)}
              onChange={(e) => updateVal(e.target.value)}
              className="h-7 w-32 text-xs"
            />
          )}
        </div>
      );
    }

    return (
      <Input
        type={kind === "number" ? "number" : "text"}
        value={rule.value}
        onChange={(e) => updateVal(e.target.value)}
        placeholder="Value…"
        className="h-7 min-w-24 flex-1 text-xs"
      />
    );
  };

  const renderGroupList = (
    nodes: DbFilterNode[],
    path: number[],
    joinOp: "and" | "or",
    depth: number,
  ) => {
    const canNest = depth < 3;
    return (
      <div className="space-y-1.5">
        {nodes.map((node, i) => {
          const itemPath = [...path, i];
          const prefix =
            i === 0 ? (
              <span className="w-12 text-right text-[11px] font-medium text-muted-foreground">
                Where
              </span>
            ) : i === 1 ? (
              <NativeSelect
                size="sm"
                value={joinOp}
                onChange={(e) => {
                  const nextJoin = e.target.value as "and" | "or";
                  if (path.length === 0) {
                    onUpdateNodes(rootNodes, nextJoin);
                  } else {
                    const updated = updateNodeAtPath(rootNodes, path, (list, idx) => {
                      const g = list[idx];
                      if (g && isFilterGroupNode(g)) g.group = nextJoin;
                    });
                    onUpdateNodes(updated, view.filterOp);
                  }
                }}
                className="h-7 w-14 text-[11px]"
              >
                <NativeSelectOption value="and">And</NativeSelectOption>
                <NativeSelectOption value="or">Or</NativeSelectOption>
              </NativeSelect>
            ) : (
              <span className="w-12 text-right text-[11px] font-medium text-muted-foreground">
                {joinOp === "or" ? "Or" : "And"}
              </span>
            );

          if (isFilterGroupNode(node)) {
            return (
              <div key={node.id} className="flex items-start gap-1.5">
                <div className="pt-1">{prefix}</div>
                <div className="flex-1 rounded-lg border border-border bg-surface/40 p-2">
                  {renderGroupList(node.items, itemPath, node.group, depth + 1)}
                  <div className="mt-1.5 flex items-center justify-between gap-2 pt-1 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        const updated = updateNodeAtPath(rootNodes, itemPath, (list, idx) => {
                          const g = list[idx];
                          if (g && isFilterGroupNode(g)) {
                            list.splice(idx, 1, ...g.items);
                          }
                        });
                        onUpdateNodes(updated, view.filterOp);
                      }}
                      className="cursor-pointer text-muted-foreground hover:text-foreground"
                    >
                      Ungroup
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const updated = updateNodeAtPath(rootNodes, itemPath, (list, idx) => {
                          list.splice(idx, 1);
                        });
                        onUpdateNodes(updated, view.filterOp);
                      }}
                      className="cursor-pointer text-muted-foreground hover:text-destructive"
                    >
                      Remove group
                    </button>
                  </div>
                </div>
              </div>
            );
          }

          const prop = doc.props.find((p) => p.id === node.prop) ?? doc.props[0];
          if (!prop) return null;
          const kind = getFilterOpKindForProp(doc, prop, formulaCache, externalDbs);
          const ops = FILTER_OPS_BY_KIND[kind];

          return (
            <div key={node.id} className="flex flex-wrap items-center gap-1.5">
              {prefix}
              <NativeSelect
                size="sm"
                value={prop.id}
                onChange={(e) => {
                  const nextProp = doc.props.find((p) => p.id === e.target.value);
                  if (!nextProp) return;
                  const updated = updateNodeAtPath(rootNodes, itemPath, (list, idx) => {
                    list[idx] = makeRuleForProp(nextProp);
                  });
                  onUpdateNodes(updated, view.filterOp);
                }}
                className="h-7 min-w-28 text-xs"
              >
                {doc.props.map((p) => (
                  <NativeSelectOption key={p.id} value={p.id}>
                    {p.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>

              <NativeSelect
                size="sm"
                value={node.op}
                onChange={(e) => {
                  const nextOp = e.target.value;
                  const updated = updateNodeAtPath(rootNodes, itemPath, (list, idx) => {
                    const r = list[idx];
                    if (r && !isFilterGroupNode(r)) r.op = nextOp;
                  });
                  onUpdateNodes(updated, view.filterOp);
                }}
                className="h-7 min-w-28 text-xs"
              >
                {ops.map((o) => (
                  <NativeSelectOption key={o.op} value={o.op}>
                    {o.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>

              {renderRuleValue(prop, node, (nextVal) => {
                const updated = updateNodeAtPath(rootNodes, itemPath, (list, idx) => {
                  const r = list[idx];
                  if (r && !isFilterGroupNode(r)) r.value = nextVal;
                });
                onUpdateNodes(updated, view.filterOp);
              })}

              {canNest && (
                <button
                  type="button"
                  title="Turn into nested filter group"
                  onClick={() => {
                    const updated = updateNodeAtPath(rootNodes, itemPath, (list, idx) => {
                      const wrapped: DbFilterGroupNode = {
                        id: makeDbUid("fg"),
                        group: joinOp === "or" ? "and" : "or",
                        items: [list[idx]],
                      };
                      list[idx] = wrapped;
                    });
                    onUpdateNodes(updated, view.filterOp);
                  }}
                  className="inline-flex h-7 cursor-pointer items-center rounded border border-border px-1.5 text-[10px] text-muted-foreground hover:bg-surface hover:text-foreground"
                >
                  Group
                </button>
              )}

              <button
                type="button"
                aria-label="Remove rule"
                onClick={() => {
                  const updated = updateNodeAtPath(rootNodes, itemPath, (list, idx) => {
                    list.splice(idx, 1);
                  });
                  onUpdateNodes(updated, view.filterOp);
                }}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-destructive"
              >
                <PikaIcon icon={MultipleCrossCancelIcon} className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          );
        })}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              const targetProp = doc.props[1] ?? doc.props[0];
              if (!targetProp) return;
              const newRule = makeRuleForProp(targetProp);
              if (path.length === 0) {
                onUpdateNodes([...rootNodes, newRule], view.filterOp);
              } else {
                const updated = updateNodeAtPath(rootNodes, path, (list, idx) => {
                  const g = list[idx];
                  if (g && isFilterGroupNode(g)) g.items.push(newRule);
                });
                onUpdateNodes(updated, view.filterOp);
              }
            }}
            className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium text-brand-purple hover:bg-brand-purple-soft"
          >
            <PikaIcon icon={PlusIcon} className="size-3" />
            <span>Add rule</span>
          </button>

          {canNest && (
            <button
              type="button"
              onClick={() => {
                const targetProp = doc.props[1] ?? doc.props[0];
                if (!targetProp) return;
                const grp: DbFilterGroupNode = {
                  id: makeDbUid("fg"),
                  group: joinOp === "or" ? "and" : "or",
                  items: [makeRuleForProp(targetProp)],
                };
                if (path.length === 0) {
                  onUpdateNodes([...rootNodes, grp], view.filterOp);
                } else {
                  const updated = updateNodeAtPath(rootNodes, path, (list, idx) => {
                    const g = list[idx];
                    if (g && isFilterGroupNode(g)) g.items.push(grp);
                  });
                  onUpdateNodes(updated, view.filterOp);
                }
              }}
              className="cursor-pointer rounded px-1.5 py-1 text-[11px] font-medium text-muted-foreground hover:bg-surface hover:text-foreground"
            >
              + Add filter group
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-foreground">
          Filters (supports nested AND/OR groups)
        </span>
        {rootNodes.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="cursor-pointer text-[11px] text-muted-foreground hover:text-destructive"
          >
            Clear all
          </button>
        )}
      </div>
      {renderGroupList(rootNodes, [], view.filterOp, 1)}
    </div>
  );
}
