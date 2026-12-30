import { splitMarkdownFrontmatter } from "@/lib/modus-page-style";

function cleanInlineMarkdown(line: string): string {
  return line
    .replace(/^[-*+]\s*(\[[ xX]\]\s*)?/, "")
    .replace(/^>\s*/, "")
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, alias?: string) =>
      (alias ?? target).trim(),
    )
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isSkippableLine(line: string): boolean {
  return (
    /^#{1,6}\s+/.test(line) ||
    /^[-*+]\s*\[[ xX]\]\s*$/.test(line) ||
    /^(---|\*\*\*|___)\s*$/.test(line)
  );
}

function truncate(text: string, maxLength: number): string {
  return text.length > maxLength ? `${text.slice(0, maxLength - 1).trimEnd()}…` : text;
}

/**
 * Extracts a short, plain-text preview line from a note body, skipping frontmatter,
 * fenced blocks (charts, databases, code), and leading Markdown headings.
 */
export function getNoteExcerpt(content: string, maxLength = 88): string {
  if (!content) return "";
  const { body } = splitMarkdownFrontmatter(content);
  let inFence = false;

  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence || !line || isSkippableLine(line)) continue;
    const cleaned = cleanInlineMarkdown(line);
    if (cleaned) return truncate(cleaned, maxLength);
  }

  return "";
}

/** Extracts up to `maxLines` readable preview lines for a linked-page peek card. */
export function getNotePreviewLines(content: string, maxLines = 3, maxChars = 260): string[] {
  if (!content) return [];
  const { body } = splitMarkdownFrontmatter(content);
  const lines: string[] = [];
  let inFence = false;
  let budget = maxChars;

  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence || !line || isSkippableLine(line)) continue;
    const cleaned = cleanInlineMarkdown(line);
    if (!cleaned) continue;
    lines.push(truncate(cleaned, Math.min(110, budget)));
    budget -= cleaned.length;
    if (lines.length >= maxLines || budget <= 0) break;
  }

  return lines;
}

/**
 * Finds the most relevant line in `content` that references `targetTitle` or `targetPath`,
 * returning a cleaned excerpt for backlink context. Falls back to the note's first excerpt.
 */
export function getBacklinkContext(
  content: string,
  targetTitle: string,
  targetPath?: string,
  maxLength = 130,
): string {
  if (!content) return "";
  const { body } = splitMarkdownFrontmatter(content);
  const titleKey = targetTitle.trim().toLowerCase().replace(/\.md$/i, "");
  const pathKey = targetPath?.trim().toLowerCase().replace(/\.md$/i, "");
  let inFence = false;

  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence || !line || isSkippableLine(line)) continue;
    const wikiLinks = Array.from(line.matchAll(/\[\[([^\]]+)\]\]/g), (m) => m[1]);
    const hasLink = wikiLinks.some((inner) => {
      const target = inner.split("|")[0].split("#")[0].trim().toLowerCase().replace(/\.md$/i, "");
      return (
        (titleKey && (target === titleKey || target.endsWith(`/${titleKey}`))) ||
        (pathKey && (target === pathKey || target.endsWith(`/${pathKey}`)))
      );
    });
    if (!hasLink) continue;
    const cleaned = cleanInlineMarkdown(line);
    if (cleaned) return truncate(cleaned, maxLength);
  }

  return getNoteExcerpt(content, maxLength);
}
