/** A textarea's text and selection (start === end for a caret). */
export interface Edit {
  text: string;
  start: number;
  end: number;
}

export type Format = "heading" | "bold" | "list" | "timestamp";

/** The toolbar's buttons, in order. */
export const FORMATS: { kind: Format; label: string }[] = [
  { kind: "heading", label: "Heading" },
  { kind: "bold", label: "Bold" },
  { kind: "list", label: "List" },
  { kind: "timestamp", label: "Timestamp" },
];

const BOLD_PLACEHOLDER = "bold text";
const TIME_PLACEHOLDER = "00:00";

/** One toolbar button applied to the Markdown: the new text and what to select after it. */
export function applyFormat(edit: Edit, kind: Format): Edit {
  switch (kind) {
    case "bold":
      return bold(edit);
    case "heading":
      return eachLine(edit, (lines) => {
        const heading = /^#{1,6} /;
        const line = lines[0]!;
        return [line.startsWith("## ") ? line.slice(3) : `## ${line.replace(heading, "")}`];
      }, true);
    case "list":
      return eachLine(edit, (lines) => {
        const all = lines.every((l) => /^[-*] /.test(l));
        return lines.map((l) => (all ? l.slice(2) : `- ${l}`));
      });
    case "timestamp": {
      const text = `${edit.text.slice(0, edit.start)}[${TIME_PLACEHOLDER}]${edit.text.slice(edit.end)}`;
      return { text, start: edit.start + 1, end: edit.start + 1 + TIME_PLACEHOLDER.length };
    }
  }
}

function bold({ text, start, end }: Edit): Edit {
  if (start === end) {
    return { text: `${text.slice(0, start)}**${BOLD_PLACEHOLDER}**${text.slice(end)}`, start: start + 2, end: start + 2 + BOLD_PLACEHOLDER.length };
  }
  if (text.slice(start - 2, start) === "**" && text.slice(end, end + 2) === "**") {
    return { text: text.slice(0, start - 2) + text.slice(start, end) + text.slice(end + 2), start: start - 2, end: end - 2 };
  }
  return { text: `${text.slice(0, start)}**${text.slice(start, end)}**${text.slice(end)}`, start: start + 2, end: end + 2 };
}

/**
 * Rewrites the whole lines the selection touches (only the first, with `firstOnly`). A caret keeps
 * its place in its line; a selection grows to cover the rewritten lines.
 */
function eachLine(edit: Edit, rewrite: (lines: string[]) => string[], firstOnly = false): Edit {
  const { text, start, end } = edit;
  const from = text.lastIndexOf("\n", start - 1) + 1;
  const lastEnd = firstOnly ? start : end;
  const nl = text.indexOf("\n", lastEnd);
  const to = nl === -1 ? text.length : nl;
  const before = text.slice(from, to).split("\n");
  const after = rewrite(before);
  const block = after.join("\n");
  const out = text.slice(0, from) + block + text.slice(to);
  if (start === end) {
    // The caret moves with the change to the start of its line.
    const shift = after[0]!.length - before[0]!.length;
    const caret = Math.max(from, start + shift);
    return { text: out, start: caret, end: caret };
  }
  return { text: out, start: from, end: from + block.length };
}
