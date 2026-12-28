import { describe, expect, it } from "vitest";
import { splitEvenly, startsGraded } from "./assignment-form";

describe("The Assignment form", () => {
  it("splits 100 evenly in whole points", () => {
    expect([1, 3, 6].map(splitEvenly)).toEqual([[100], [34, 33, 33], [17, 17, 17, 17, 16, 16]]);
    for (let n = 1; n <= 10; n++) expect(splitEvenly(n).reduce((a, b) => a + b)).toBe(100);
  });

  it("starts graded only when the newest Assignment is, whatever the order", () => {
    expect(startsGraded([])).toBe(false);
    expect(startsGraded([], true)).toBe(true);
    expect(startsGraded([{ id: 1, graded: false }], true)).toBe(false);
    expect(startsGraded([{ id: 9, graded: true }, { id: 2, graded: false }])).toBe(true);
    expect(startsGraded([{ id: 2, graded: true }, { id: 9, graded: false }])).toBe(false);
  });
});
