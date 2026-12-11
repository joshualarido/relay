/** Pure text helpers for the Markdown description editor. */

export type TextEdit = { text: string; start: number; end: number };

/** Wraps the selection in `**`. With no selection, inserts `****` and puts the caret between. */
export function wrapBold(text: string, start: number, end: number): TextEdit {
  const selected = text.slice(start, end);
  const next = `${text.slice(0, start)}**${selected}**${text.slice(end)}`;
  return { text: next, start: start + 2, end: end + 2 };
}

const listLine = /^(\s*)([-*+]|(\d+)([.)]))(\s+)(.*)$/;

/**
 * Enter on a list line: continues the list with the next marker. Enter on an empty item ends
 * the list by clearing its marker. Returns null when the caret line is not a list item.
 */
export function continueList(text: string, caret: number): TextEdit | null {
  const lineStart = text.lastIndexOf("\n", caret - 1) + 1;
  const lineEndIndex = text.indexOf("\n", caret);
  const lineEnd = lineEndIndex === -1 ? text.length : lineEndIndex;
  const match = listLine.exec(text.slice(lineStart, lineEnd));
  if (!match) return null;
  const [, indent, bullet, number, delimiter, space, content] = match;
  const markerEnd = lineStart + indent.length + bullet.length + space.length;
  if (caret < markerEnd) return null;
  if (!content.trim()) {
    const next = text.slice(0, lineStart) + text.slice(lineEnd);
    return { text: next, start: lineStart, end: lineStart };
  }
  const marker = number ? `${Number(number) + 1}${delimiter}` : bullet;
  const insert = `\n${indent}${marker} `;
  const next = text.slice(0, caret) + insert + text.slice(caret);
  const at = caret + insert.length;
  return { text: next, start: at, end: at };
}

/** The first non-empty line, with leading Markdown markers and emphasis marks removed. */
export function descriptionSummary(text: string): string {
  const line = text.split("\n").find((l) => l.trim()) ?? "";
  return line
    .trim()
    .replace(/^#{1,6}\s+/, "")
    .replace(/^([-*+]|\d+[.)])\s+/, "")
    .replace(/(\*\*|__|`)/g, "")
    .trim();
}
