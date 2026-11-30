import { describe, expect, it } from "vitest";
import { sessionName } from "./sessions";

describe("sessionName", () => {
  it("names a Session by its weekday, date and start time", () => {
    expect(sessionName("2026-12-01", "09:00")).toBe("Tue 1 Dec 09:00");
    expect(sessionName("2027-01-31", "18:30")).toBe("Sun 31 Jan 18:30");
  });

  it("says Today for a Session on today's date", () => {
    expect(sessionName("2026-11-29", "16:00", "2026-11-29")).toBe("Today 16:00");
    expect(sessionName("2026-11-30", "16:00", "2026-11-29")).toBe("Mon 30 Nov 16:00");
  });

  it("never numbers Sessions, whatever the date's time zone", () => {
    // Pure calendar arithmetic: the browser's zone can't move the weekday.
    expect(sessionName("2026-03-29", "00:00")).toBe("Sun 29 Mar 00:00");
  });
});
