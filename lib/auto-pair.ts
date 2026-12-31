/**
 * Shared smart auto-pairing rules for brackets and quotes used by both the
 * visual BlockNote editor and the raw Markdown source editor.
 */

export const AUTO_PAIR_MAP: Readonly<Record<string, string>> = {
  "(": ")",
  "[": "]",
  "{": "}",
  '"': '"',
  "'": "'",
  "`": "`",
};

const CLOSING_CHARS = new Set(Object.values(AUTO_PAIR_MAP));
const WORD_CHAR_RE = /[A-Za-z0-9]/;

export type AutoPairAction =
  | { kind: "wrap"; text: string; selectStartOffset: number; selectEndOffset: number }
  | { kind: "insert-pair"; text: string; cursorOffset: number }
  | { kind: "skip" }
  | { kind: "delete-pair" };

export interface AutoPairInput {
  key: string;
  prevChar: string;
  prevPrevChar?: string;
  nextChar: string;
  selectedText: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
}

/**
 * Returns the smart pairing action for a keystroke, or `null` when normal
 * browser/editor key handling should proceed unchanged.
 */
export function computeAutoPairAction(input: AutoPairInput): AutoPairAction | null {
  if (input.isComposing || input.ctrlKey || input.metaKey || input.altKey) {
    return null;
  }

  const { key, prevChar, prevPrevChar = "", nextChar, selectedText } = input;
  const hasSelection = selectedText.length > 0;

  // Backspace deletes an empty matched pair in a single stroke.
  if (key === "Backspace" && !hasSelection) {
    if (prevChar && AUTO_PAIR_MAP[prevChar] === nextChar) {
      return { kind: "delete-pair" };
    }
    return null;
  }

  // Only single printable characters participate in pairing / skip-over.
  if (key.length !== 1) return null;

  // Wrap selection cleanly when typing an opening bracket or quote.
  const closer = AUTO_PAIR_MAP[key];
  if (hasSelection && closer) {
    const wrapped = `${key}${selectedText}${closer}`;
    return {
      kind: "wrap",
      text: wrapped,
      selectStartOffset: 1,
      selectEndOffset: 1 + selectedText.length,
    };
  }

  // Skip over an existing closing bracket or matching quote.
  if (!hasSelection && CLOSING_CHARS.has(key) && nextChar === key) {
    return { kind: "skip" };
  }

  if (!closer) return null;

  // Avoid pairing apostrophes inside contractions (e.g. don't, it's, user's).
  if (key === "'" && WORD_CHAR_RE.test(prevChar)) {
    return null;
  }

  // Avoid interfering with typing triple-backtick code fences (```).
  if (key === "`" && prevChar === "`" && prevPrevChar === "`") {
    return null;
  }

  return {
    kind: "insert-pair",
    text: `${key}${closer}`,
    cursorOffset: 1,
  };
}
