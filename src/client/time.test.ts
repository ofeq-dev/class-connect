import { describe, expect, it } from "vitest";
import { ageFade, clockTime, instantLabel, joinDateTime, parseTime, relativeTime, splitDateTime } from "./time";

describe("times are shown on the 24-hour clock", () => {
  it("shows an evening time as 21:05, not 9:05 pm", () => {
    expect(clockTime(new Date(2026, 10, 28, 21, 5))).toBe("21:05");
  });

  it("shows midnight as 00:00", () => {
    expect(clockTime(new Date(2026, 10, 28, 0, 0))).toBe("00:00");
  });

  it("labels an instant with its weekday, date and 24-hour time", () => {
    expect(instantLabel(new Date(2026, 10, 27, 23, 59))).toBe("Fri 27 Nov, 23:59");
  });
});

describe("relative time for the hover tooltip", () => {
  const now = new Date(2026, 10, 28, 21, 30);
  const ago = (ms: number) => new Date(now.getTime() - ms);

  it("says 'just now' under a minute", () => {
    expect(relativeTime(ago(20_000), now)).toBe("just now");
  });

  it("counts minutes", () => {
    expect(relativeTime(ago(12 * 60_000), now)).toBe("12 min ago");
  });

  it("counts hours", () => {
    expect(relativeTime(ago(3 * 3_600_000), now)).toBe("3 hr ago");
  });

  it("counts days", () => {
    expect(relativeTime(ago(4 * 86_400_000), now)).toBe("4 days ago");
  });

  it("looks ahead for future times", () => {
    expect(relativeTime(new Date(now.getTime() + 25 * 60_000), now)).toBe("in 25 min");
  });
});

describe("older Comments grey out", () => {
  const now = new Date(2026, 10, 28, 21, 30);
  const ago = (min: number) => new Date(now.getTime() - min * 60_000);

  it("leaves a fresh Comment at full strength", () => {
    expect(ageFade(ago(1), now)).toBe(0);
  });

  it("fades gradually through the Session", () => {
    const mid = ageFade(ago(20), now);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(ageFade(ago(40), now)).toBeGreaterThan(mid);
  });

  it("stops at fully faded after about an hour", () => {
    expect(ageFade(ago(90), now)).toBe(1);
    expect(ageFade(ago(60 * 24 * 7), now)).toBe(1);
  });
});

describe("typing a 24-hour time", () => {
  it.each([
    ["21:05", "21:05"],
    ["9:30", "09:30"],
    ["0930", "09:30"],
    ["930", "09:30"],
    ["9", "09:00"],
    ["21", "21:00"],
    ["21.05", "21:05"],
    [" 7:5 ", "07:05"],
    ["00:00", "00:00"],
    ["23:59", "23:59"],
  ])("reads %j as %s", (typed, value) => {
    expect(parseTime(typed)).toBe(value);
  });

  it.each(["", "24:00", "12:60", "abc", "9pm", "123456", "1:2:3"])("rejects %j", (typed) => {
    expect(parseTime(typed)).toBeNull();
  });
});

describe("a date and time field pair", () => {
  it("splits a datetime-local value", () => {
    expect(splitDateTime("2026-11-30T09:00")).toEqual({ date: "2026-11-30", time: "09:00" });
    expect(splitDateTime("")).toEqual({ date: "", time: "" });
  });

  it("joins them back, or gives nothing until both are filled", () => {
    expect(joinDateTime("2026-11-30", "09:00")).toBe("2026-11-30T09:00");
    expect(joinDateTime("2026-11-30", "")).toBe("");
    expect(joinDateTime("", "09:00")).toBe("");
  });
});
