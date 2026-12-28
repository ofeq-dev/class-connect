import { describe, expect, it } from "vitest";
import { isFreeWriting, paginate, sheetBlocks } from "./sheet-layout";

describe("Typed questions as a sheet", () => {
  it("gives each numbered question lines, and headings none", () => {
    expect(sheetBlocks("Unit 3\nAnswer in full.\n\n1. Where do you live?\n2) What do you like?\nGive a reason.", 3)).toEqual([
      { text: "Unit 3", lines: 0 },
      { text: "Answer in full.", lines: 0 },
      { text: "1. Where do you live?", lines: 3 },
      { text: "2) What do you like?\nGive a reason.", lines: 3 },
    ]);
  });

  it("gives none to a question with choices to circle, in English or Hebrew", () => {
    expect(sheetBlocks("1. She ___ to school.\na) go\nb) goes\n2. בחרו:\nא. חתול\nב. כלב", 3).map((b) => b.lines)).toEqual([0, 0]);
  });

  it("text after an empty line isn't part of the question", () => {
    expect(sheetBlocks("1. Why?\n\nPart B", 2)).toEqual([{ text: "1. Why?", lines: 2 }, { text: "Part B", lines: 0 }]);
  });

  it("splits a long passage without losing any of it", () => {
    const passage = Array.from({ length: 400 }, (_, i) => `word${i}`).join(" ");
    const blocks = sheetBlocks(passage, 3);
    expect(blocks.length).toBeGreaterThan(1);
    expect(blocks.map((b) => b.text).join(" ")).toBe(passage);
    expect(sheetBlocks("x".repeat(1500), 0).map((b) => b.text).join("")).toBe("x".repeat(1500));
  });

  it("knows free writing from questions", () => {
    expect(isFreeWriting("Write three sentences about your day.")).toBe(true);
    expect(isFreeWriting("Unit 3\n1. Why?")).toBe(false);
  });
});

describe("Page breaks", () => {
  it("fills pages in order without splitting a block", () => {
    expect(paginate([40, 40, 40, 90, 10], 100)).toEqual([[0, 1], [2], [3, 4]]);
  });

  it("puts a block that is too tall on its own page, and nothing on one page", () => {
    expect(paginate([10, 150, 10], 100)).toEqual([[0], [1], [2]]);
    expect(paginate([], 100)).toEqual([[]]);
  });
});
