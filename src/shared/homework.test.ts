import { describe, expect, it } from "vitest";
import { isPoints, levelOfPoints, sumPoints, surpriseOf, usualGrade } from "./homework";

describe("points and grades", () => {
  it("points are whole or half, from 0 to the maximum", () => {
    expect([0, 7.5, 10].every((p) => isPoints(p, 10))).toBe(true);
    expect([-1, 10.5, 7.25, NaN, "5", null, undefined].some((p) => isPoints(p, 10))).toBe(false);
  });

  it("the level follows from the points", () => {
    expect([0, 0.5, 9.5, 10].map((p) => levelOfPoints(p, 10))).toEqual(["not-yet", "partly", "partly", "secure"]);
  });

  it("the grade is the sum", () => {
    expect(sumPoints([{ points: 40 }, { points: 32.5 }, { points: null }])).toBe(72.5);
  });

  it("the usual grade is the median, from two grades on", () => {
    expect([[], [90], [90, 80], [90, 10, 88]].map(usualGrade)).toEqual([null, null, 85, 88]);
  });

  it("a grade is surprising from 20 away, either way, and never without a usual one", () => {
    expect([65, 66, 85, 100].map((g) => surpriseOf(g, 85))).toEqual(["lower", null, null, null]);
    expect(surpriseOf(75, 55)).toBe("higher");
    expect(surpriseOf(0, null)).toBeNull();
  });
});
