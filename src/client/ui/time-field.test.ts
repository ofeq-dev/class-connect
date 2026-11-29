import { describe, expect, it } from "vitest";
import { formatTyping, stepTime } from "./time-field";

describe("the time field shows its colon while you type", () => {
  it.each([
    ["1", "1"],
    ["12", "12"],
    ["120", "12:0"],
    ["1200", "12:00"],
    ["0930", "09:30"],
  ])("%s shows as %s", (typed, shown) => {
    expect(formatTyping(typed)).toBe(shown);
  });

  it("takes a leading 3 to 9 as a one-digit hour", () => {
    expect(formatTyping("9")).toBe("9");
    expect(formatTyping("93")).toBe("9:3");
    expect(formatTyping("930")).toBe("9:30");
  });

  it("takes 24 and up as a one-digit hour and the start of the minutes", () => {
    expect(formatTyping("25")).toBe("2:5");
    expect(formatTyping("255")).toBe("2:55");
  });

  it("stops at four digits", () => {
    expect(formatTyping("12000")).toBe("12:00");
  });

  it("keeps a colon or dot the Lecturer typed", () => {
    expect(formatTyping("9:")).toBe("9:");
    expect(formatTyping("9.15")).toBe("9:15");
    expect(formatTyping("12:")).toBe("12:");
  });

  it("drops letters and other characters", () => {
    expect(formatTyping("1a2b")).toBe("12");
    expect(formatTyping(" ")).toBe("");
  });

  it("lets a backspace remove the colon", () => {
    // "12:0" with its last digit deleted is "12:", deleted again is "12".
    expect(formatTyping("12:")).toBe("12:");
    expect(formatTyping("12")).toBe("12");
  });
});

describe("arrow keys step the time by 5 minutes", () => {
  it("steps up and down", () => {
    expect(stepTime("12:00", 1)).toBe("12:05");
    expect(stepTime("12:00", -1)).toBe("11:55");
  });

  it("snaps an odd time to the 5-minute grid in the direction of the step", () => {
    expect(stepTime("12:03", 1)).toBe("12:05");
    expect(stepTime("12:03", -1)).toBe("12:00");
  });

  it("wraps around midnight", () => {
    expect(stepTime("23:55", 1)).toBe("00:00");
    expect(stepTime("00:00", -1)).toBe("23:55");
  });

  it("reads a half-typed time before stepping", () => {
    expect(stepTime("930", 1)).toBe("09:35");
  });

  it("starts from the fallback when the field is empty or not a time", () => {
    expect(stepTime("", 1, "16:00")).toBe("16:00");
    expect(stepTime("99", -1, "09:00")).toBe("09:00");
  });
});
