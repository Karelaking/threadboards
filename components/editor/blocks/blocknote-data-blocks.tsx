"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { createReactBlockSpec } from "@blocknote/react";

import { InlineDbHostContext } from "@/components/editor/inline-db-host-context";
import { createDefaultCalendarDoc, serializeCalendarJson } from "@/lib/modus-calendar";
import { createDefaultChartDoc, serializeChartJson } from "@/lib/modus-chart";
import {
  createBlankDatabaseDoc,
  type ModusDatabaseDoc,
  parseDatabaseJson,
  serializeDatabaseJson,
} from "@/lib/modus-db";

const DatabaseWorkspace = dynamic(
  () => import("@/components/database/database-workspace").then((mod) => mod.DatabaseWorkspace),
  {
    ssr: false,
    loading: () => (
      <div className="h-32 w-full animate-pulse border-y border-border/60 bg-transparent" />
    ),
  },
);

const ModusChartBlockView = dynamic(
  () => import("@/components/blocks/modus-chart-block").then((mod) => mod.ModusChartBlockView),
  {
    ssr: false,
    loading: () => (
      <div className="h-64 w-full animate-pulse rounded-xl border border-border bg-surface" />
    ),
  },
);

const ModusCalendarBlockView = dynamic(
  () =>
    import("@/components/blocks/modus-calendar-block").then((mod) => mod.ModusCalendarBlockView),
  {
    ssr: false,
    loading: () => (
      <div className="h-80 w-full animate-pulse rounded-xl border border-border bg-surface" />
    ),
  },
);

const InlineModusDatabaseRenderer = React.memo(function InlineModusDatabaseRenderer({
  block,
  editor,
}: {
  block: { id: string; props: { dbJson: string } };
  editor: {
    updateBlock: (
      target: { id: string },
      update: { type: "modusDatabase"; props: { dbJson: string } },
    ) => void;
    removeBlocks: (targets: Array<{ id: string }>) => void;
  };
}) {
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  const hostCtx = React.useContext(InlineDbHostContext);
  const blockId = block.id;

  const latestJsonRef = React.useRef(block.props.dbJson);
  React.useEffect(() => {
    latestJsonRef.current = block.props.dbJson;
  }, [block.props.dbJson]);

  React.useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const stopKey = (ev: Event) => {
      ev.stopPropagation();
    };
    el.addEventListener("keydown", stopKey);
    el.addEventListener("keyup", stopKey);
    el.addEventListener("keypress", stopKey);
    return () => {
      el.removeEventListener("keydown", stopKey);
      el.removeEventListener("keyup", stopKey);
      el.removeEventListener("keypress", stopKey);
    };
  }, []);

  const doc = React.useMemo(
    () => parseDatabaseJson(block.props.dbJson || "", "Inline Database"),
    [block.props.dbJson],
  );

  const handleChangeDoc = React.useCallback(
    (updater: (prev: ModusDatabaseDoc) => ModusDatabaseDoc) => {
      const current = parseDatabaseJson(latestJsonRef.current || "", "Inline Database");
      const nextJson = serializeDatabaseJson(updater(current));
      latestJsonRef.current = nextJson;
      editor.updateBlock({ id: blockId }, { type: "modusDatabase", props: { dbJson: nextJson } });
    },
    [blockId, editor],
  );

  const handleOpenWikiLink = React.useCallback(
    (target: string) => {
      hostCtx.onOpenWikiLink?.(target);
    },
    [hostCtx],
  );

  const handleRemoveBlock = React.useCallback(() => {
    editor.removeBlocks([{ id: blockId }]);
  }, [blockId, editor]);

  return (
    <div
      ref={hostRef}
      data-slot="database-card"
      contentEditable={false}
      className="my-4 w-full bg-transparent p-0 text-foreground"
    >
      <DatabaseWorkspace
        doc={doc}
        onChangeDoc={handleChangeDoc}
        allFiles={hostCtx.vaultFiles}
        settings={hostCtx.settings}
        currentFilePath={hostCtx.currentFilePath}
        variant="inline"
        onOpenWikiLink={handleOpenWikiLink}
        onCreateStandaloneNote={hostCtx.onCreateStandaloneNote}
        onUpdateExternalFile={hostCtx.onUpdateExternalFile}
        onRemoveInlineBlock={handleRemoveBlock}
      />
    </div>
  );
});

export const createModusDatabaseBlock = createReactBlockSpec(
  {
    type: "modusDatabase" as const,
    propSchema: { dbJson: { default: "" } },
    content: "none" as const,
  },
  {
    render: (props) => (
      <InlineModusDatabaseRenderer
        block={props.block}
        editor={
          props.editor as unknown as {
            updateBlock: (
              target: { id: string },
              update: { type: "modusDatabase"; props: { dbJson: string } },
            ) => void;
            removeBlocks: (targets: Array<{ id: string }>) => void;
          }
        }
      />
    ),
    parse: (element) => {
      if (element.tagName === "PRE") {
        const code = element.querySelector("code.language-modus-db");
        if (code?.textContent) return { dbJson: code.textContent.trim() };
      }
      if (element.hasAttribute("data-modus-db")) {
        return { dbJson: element.getAttribute("data-modus-db") ?? "" };
      }
      return undefined;
    },
    toExternalHTML: (props) => {
      const json =
        props.block.props.dbJson ||
        serializeDatabaseJson(createBlankDatabaseDoc("Untitled Database"));
      return (
        <pre>
          <code className="language-modus-db">{json}</code>
        </pre>
      );
    },
  },
);

const ShadcnChartBlockRenderer = React.memo(function ShadcnChartBlockRenderer({
  block,
  editor,
}: {
  block: { id: string; props: { chartJson: string } };
  editor: {
    updateBlock: (
      target: { id: string },
      update: { type: "modusChart"; props: { chartJson: string } },
    ) => void;
    removeBlocks: (targets: Array<{ id: string }>) => void;
  };
}) {
  const hostCtx = React.useContext(InlineDbHostContext);
  const blockId = block.id;
  const handleChange = React.useCallback(
    (nextChartJson: string) => {
      editor.updateBlock(
        { id: blockId },
        { type: "modusChart", props: { chartJson: nextChartJson } },
      );
    },
    [blockId, editor],
  );
  const handleRemove = React.useCallback(() => {
    editor.removeBlocks([{ id: blockId }]);
  }, [blockId, editor]);
  return (
    <ModusChartBlockView
      chartJson={block.props.chartJson}
      editable={hostCtx.editable}
      onChange={handleChange}
      onRemove={handleRemove}
    />
  );
});

export const createModusChartBlock = createReactBlockSpec(
  {
    type: "modusChart" as const,
    propSchema: { chartJson: { default: "" } },
    content: "none" as const,
  },
  {
    render: (props) => (
      <ShadcnChartBlockRenderer
        block={props.block}
        editor={
          props.editor as unknown as {
            updateBlock: (
              target: { id: string },
              update: { type: "modusChart"; props: { chartJson: string } },
            ) => void;
            removeBlocks: (targets: Array<{ id: string }>) => void;
          }
        }
      />
    ),
    parse: (element) => {
      if (element.tagName === "PRE") {
        const code = element.querySelector("code.language-modus-chart");
        if (code?.textContent) return { chartJson: code.textContent.trim() };
      }
      if (element.hasAttribute("data-modus-chart")) {
        return { chartJson: element.getAttribute("data-modus-chart") ?? "" };
      }
      return undefined;
    },
    toExternalHTML: (props) => {
      const json = props.block.props.chartJson || serializeChartJson(createDefaultChartDoc("bar"));
      return (
        <pre>
          <code className="language-modus-chart">{json}</code>
        </pre>
      );
    },
  },
);

const ShadcnCalendarBlockRenderer = React.memo(function ShadcnCalendarBlockRenderer({
  block,
  editor,
}: {
  block: { id: string; props: { calendarJson: string } };
  editor: {
    updateBlock: (
      target: { id: string },
      update: { type: "modusCalendar"; props: { calendarJson: string } },
    ) => void;
    removeBlocks: (targets: Array<{ id: string }>) => void;
  };
}) {
  const hostCtx = React.useContext(InlineDbHostContext);
  const blockId = block.id;
  const handleChange = React.useCallback(
    (nextCalendarJson: string) => {
      editor.updateBlock(
        { id: blockId },
        { type: "modusCalendar", props: { calendarJson: nextCalendarJson } },
      );
    },
    [blockId, editor],
  );
  const handleRemove = React.useCallback(() => {
    editor.removeBlocks([{ id: blockId }]);
  }, [blockId, editor]);
  return (
    <ModusCalendarBlockView
      calendarJson={block.props.calendarJson}
      editable={hostCtx.editable}
      onChange={handleChange}
      onRemove={handleRemove}
    />
  );
});

export const createModusCalendarBlock = createReactBlockSpec(
  {
    type: "modusCalendar" as const,
    propSchema: { calendarJson: { default: "" } },
    content: "none" as const,
  },
  {
    render: (props) => (
      <ShadcnCalendarBlockRenderer
        block={props.block}
        editor={
          props.editor as unknown as {
            updateBlock: (
              target: { id: string },
              update: { type: "modusCalendar"; props: { calendarJson: string } },
            ) => void;
            removeBlocks: (targets: Array<{ id: string }>) => void;
          }
        }
      />
    ),
    parse: (element) => {
      if (element.tagName === "PRE") {
        const code = element.querySelector("code.language-modus-calendar");
        if (code?.textContent) return { calendarJson: code.textContent.trim() };
      }
      if (element.hasAttribute("data-modus-calendar")) {
        return { calendarJson: element.getAttribute("data-modus-calendar") ?? "" };
      }
      return undefined;
    },
    toExternalHTML: (props) => {
      const json =
        props.block.props.calendarJson ||
        serializeCalendarJson(createDefaultCalendarDoc("dayGridMonth"));
      return (
        <pre>
          <code className="language-modus-calendar">{json}</code>
        </pre>
      );
    },
  },
);
