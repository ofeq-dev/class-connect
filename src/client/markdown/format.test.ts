import { describe, expect, it } from "vitest";
import { applyFormat, type Edit } from "./format";

/** Writes a text with the selection marked as [ and ] (or a lone | for a caret). */
function parse(marked: string): Edit {
  const caret = marked.indexOf("|");
  if (caret !== -1) return { text: marked.replace("|", ""), start: caret, end: caret };
  const start = marked.indexOf("[");
  const end = marked.indexOf("]") - 1;
  return { text: marked.replace("[", "").replace("]", ""), start, end };
}
function show({ text, start, end }: Edit): string {
  return start === end ? `${text.slice(0, start)}|${text.slice(start)}` : `${text.slice(0, start)}[${text.slice(start, end)}]${text.slice(end)}`;
}
const run = (kind: Parameters<typeof applyFormat>[1], marked: string) => show(applyFormat(parse(marked), kind));

describe("Bold", () => {
  it("wraps the selection and keeps it selected", () => {
    expect(run("bold", "a [word] here")).toBe("a **[word]** here");
  });
  it("unwraps a selection that is already bold", () => {
    expect(run("bold", "a **[word]** here")).toBe("a [word] here");
  });
  it("with nothing selected, inserts a placeholder and selects it", () => {
    expect(run("bold", "a |")).toBe("a **[bold text]**");
  });
});

describe("Heading", () => {
  it("makes the caret's line a heading", () => {
    expect(run("heading", "one\ntw|o\nthree")).toBe("one\n## tw|o\nthree");
  });
  it("turns a heading back into a line", () => {
    expect(run("heading", "## Tit|le")).toBe("Tit|le");
  });
  it("replaces a heading of another level", () => {
    expect(run("heading", "# Tit|le")).toBe("## Tit|le");
  });
});

describe("List", () => {
  it("makes every selected line a list item", () => {
    expect(run("list", "[one\ntwo]\nthree")).toBe("[- one\n- two]\nthree");
  });
  it("turns list items back into lines when every line is one", () => {
    expect(run("list", "[- one\n- two]")).toBe("[one\ntwo]");
  });
  it("works on the caret's line", () => {
    expect(run("list", "a\nb|")).toBe("a\n- b|");
  });
});

describe("Timestamp", () => {
  it("inserts a time to fill in, selected, at the caret", () => {
    expect(run("timestamp", "- Intro |")).toBe("- Intro [[00:00]]");
  });
  it("replaces the selection", () => {
    expect(run("timestamp", "x [y] z")).toBe("x [[00:00]] z");
  });
});
