import { WIKI_LINK_INLINE_RE } from "@/components/editor/inline/blocknote-inline-specs";
import { parseBookmarkJson, serializeBookmarkJson } from "@/lib/modus-bookmark";
import { parseCalendarJson, serializeCalendarJson } from "@/lib/modus-calendar";
import { parseInlineExcalidrawJson, serializeInlineExcalidrawJson } from "@/lib/modus-canvas";
import { parseChartJson, serializeChartJson } from "@/lib/modus-chart";
import { parseCitationHref } from "@/lib/modus-citation";
import { parseCommentHref } from "@/lib/modus-comments";
import { parseDatabaseJson, serializeDatabaseJson } from "@/lib/modus-db";

export function extractPlainBlockText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((item) =>
      item && typeof item === "object" && "text" in item && typeof item.text === "string"
        ? item.text
        : "",
    )
    .join("");
}

/**
 * Builds the rich Modus replacement block for a parsed native `codeBlock`.
 * Shared between initial Markdown parsing and deferred live upgrade of pasted/typed code blocks.
 */
export function buildUpgradedCodeBlock(language: string, raw: string) {
  if (language === "modus-db") {
    return {
      type: "modusDatabase" as const,
      props: { dbJson: serializeDatabaseJson(parseDatabaseJson(raw, "Inline Database")) },
    };
  }
  if (language === "modus-chart") {
    return {
      type: "modusChart" as const,
      props: { chartJson: serializeChartJson(parseChartJson(raw)) },
    };
  }
  if (language === "modus-calendar") {
    return {
      type: "modusCalendar" as const,
      props: { calendarJson: serializeCalendarJson(parseCalendarJson(raw)) },
    };
  }
  if (language === "modus-bookmark") {
    return {
      type: "modusBookmark" as const,
      props: { bookmarkJson: serializeBookmarkJson(parseBookmarkJson(raw)) },
    };
  }
  if (language === "modus-excalidraw") {
    return {
      type: "modusExcalidraw" as const,
      props: { sceneJson: serializeInlineExcalidrawJson(parseInlineExcalidrawJson(raw)) },
    };
  }
  return {
    type: "modusCodeBlock" as const,
    props: { language: language || "text", code: raw },
  };
}

/**
 * Zero-allocation check for any native `codeBlock` anywhere in the BlockNote document tree.
 */
export function collectRawCodeBlockIds(nodes: unknown[], out?: string[] | null): string[] | null {
  let result = out ?? null;
  for (const node of nodes) {
    if (!node || typeof node !== "object") continue;
    const block = node as { id?: string; type?: string; children?: unknown[] };
    if (block.type === "codeBlock" && block.id) {
      if (!result) result = [];
      result.push(block.id);
    }
    if (Array.isArray(block.children) && block.children.length > 0) {
      result = collectRawCodeBlockIds(block.children, result);
    }
  }
  return result;
}

/**
 * Upgrades parsed inline `link` nodes with `#modus-cite=...` hrefs into interactive
 * `modusCitation` inline content specs, preserving lossless Markdown round-tripping.
 */
export function upgradeInlineCitationContent(content: unknown): unknown {
  if (Array.isArray(content)) {
    const out: unknown[] = [];
    for (const item of content) {
      if (item && typeof item === "object" && "type" in item) {
        const rec = item as {
          type?: unknown;
          href?: unknown;
          text?: unknown;
          styles?: Record<string, unknown>;
          content?: unknown;
        };
        if (rec.type === "link" && typeof rec.href === "string") {
          const data = parseCitationHref(rec.href);
          if (data) {
            out.push({
              type: "modusCitation",
              props: {
                text: extractPlainBlockText(rec.content),
                label: data.label,
                title: data.title,
                note: data.note,
                url: data.url,
              },
            });
            continue;
          }
          const commentThreadId = parseCommentHref(rec.href);
          if (commentThreadId) {
            out.push({
              type: "modusComment",
              props: { text: extractPlainBlockText(rec.content), threadId: commentThreadId },
            });
            continue;
          }
        }
        if (
          rec.type === "text" &&
          typeof rec.text === "string" &&
          !rec.styles?.code &&
          rec.text.includes("[[")
        ) {
          WIKI_LINK_INLINE_RE.lastIndex = 0;
          let lastIdx = 0;
          let matched = false;
          let m: RegExpExecArray | null;
          while ((m = WIKI_LINK_INLINE_RE.exec(rec.text)) !== null) {
            const target = m[1].trim();
            if (!target) continue;
            matched = true;
            if (m.index > lastIdx) {
              out.push({
                type: "text",
                text: rec.text.slice(lastIdx, m.index),
                styles: rec.styles ?? {},
              });
            }
            out.push({
              type: "modusPageLink",
              props: { target, label: (m[2] ?? "").trim() },
            });
            lastIdx = m.index + m[0].length;
          }
          if (matched) {
            if (lastIdx < rec.text.length) {
              out.push({
                type: "text",
                text: rec.text.slice(lastIdx),
                styles: rec.styles ?? {},
              });
            }
            continue;
          }
        }
      }
      out.push(item);
    }
    return out;
  }
  if (content && typeof content === "object" && "type" in content) {
    const tc = content as { type?: unknown; rows?: Array<{ cells?: unknown[] }> };
    if (tc.type === "tableContent" && Array.isArray(tc.rows)) {
      return {
        ...tc,
        rows: tc.rows.map((row) => ({
          ...row,
          cells: Array.isArray(row.cells)
            ? row.cells.map((cell) =>
                cell && typeof cell === "object" && "content" in cell
                  ? {
                      ...cell,
                      content: upgradeInlineCitationContent(
                        (cell as { content?: unknown }).content,
                      ),
                    }
                  : upgradeInlineCitationContent(cell),
              )
            : row.cells,
        })),
      };
    }
  }
  return content;
}

/**
 * Upgrades parsed `codeBlock` nodes into interactive databases, charts, or shadcn code blocks,
 * and upgrades inline citation links into interactive hover-card citations.
 */
export function upgradeModusDbCodeBlocks<
  T extends { type: string; props?: Record<string, unknown>; content?: unknown; children?: T[] },
>(blocks: T[]): T[] {
  return blocks.map((b) => {
    if (b.type === "codeBlock") {
      const raw = extractPlainBlockText(b.content);
      const language = typeof b.props?.language === "string" ? b.props.language : "text";
      return buildUpgradedCodeBlock(language, raw) as unknown as T;
    }
    const nextContent =
      b.content !== undefined ? upgradeInlineCitationContent(b.content) : b.content;
    const nextChildren =
      Array.isArray(b.children) && b.children.length > 0
        ? upgradeModusDbCodeBlocks(b.children)
        : b.children;
    if (nextContent !== b.content || nextChildren !== b.children) {
      return { ...b, content: nextContent, children: nextChildren };
    }
    return b;
  });
}
