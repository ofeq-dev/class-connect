import { describe, expect, it } from "vitest";
import { checkedIn, courseFacts, plural, sessionGroups, sessionName, startLabel, summaryRows } from "./course-page";

const TODAY = "2026-11-30"; // a Monday

describe("Session names", () => {
  it("names a Session by its date and start time", () => {
    expect(sessionName({ date: "2026-12-01", start: "09:00" })).toBe("Tue 1 Dec 09:00");
    expect(sessionName({ date: "2026-11-24", start: "16:00" })).toBe("Tue 24 Nov 16:00");
  });
});

describe("Course card facts", () => {
  it("gives the next Session, the Students and the open Comments", () => {
    expect(courseFacts({ nextSession: { date: "2026-12-01", start: "09:00" }, students: 31, openComments: 5 }, TODAY)).toEqual([
      "Next Session Tue 1 Dec 09:00",
      "31 Students",
      "5 open Comments",
    ]);
  });

  it("says today for a Session today, and counts one without a plural", () => {
    expect(courseFacts({ nextSession: { date: TODAY, start: "16:00" }, students: 1, openComments: 1 }, TODAY)).toEqual([
      "Next Session today 16:00",
      "1 Student",
      "1 open Comment",
    ]);
  });

  it("says when nothing is planned and nobody is on the Roster", () => {
    expect(courseFacts({ nextSession: null, students: 0, openComments: 0 }, TODAY)).toEqual([
      "No Sessions planned",
      "No Students yet",
      "No open Comments",
    ]);
  });

  it("leaves out Sessions and Comments when it's Homework only", () => {
    const c = { nextSession: { date: TODAY, start: "16:00" }, students: 28, openComments: 3, homeworkOnly: true };
    expect(courseFacts(c, TODAY)).toEqual(["Homework only", "28 Students"]);
  });

  it("pluralises", () => {
    expect(plural(0, "Student")).toBe("0 Students");
    expect(plural(2, "phone claimed", "phones claimed")).toBe("2 phones claimed");
    expect(plural(1, "phone claimed", "phones claimed")).toBe("1 phone claimed");
  });
});

describe("Course page Sessions", () => {
  const s = (id: number, date: string, start = "09:00") => ({ id, date, start });

  it("splits today's, upcoming (soonest first) and past (newest first)", () => {
    const groups = sessionGroups([s(1, "2026-11-24"), s(2, "2026-11-27"), s(3, TODAY), s(4, "2026-12-01"), s(5, "2026-12-03")], TODAY);
    expect(groups.todays.map((x) => x.id)).toEqual([3]);
    expect(groups.upcoming.map((x) => x.id)).toEqual([4, 5]);
    expect(groups.past.map((x) => x.id)).toEqual([2, 1]);
  });

  it("offers Start Session until the Check-in window has been opened, then Return to Session", () => {
    expect(startLabel("not-opened")).toBe("Start Session");
    expect(startLabel(null)).toBe("Start Session");
    expect(startLabel("open")).toBe("Return to Session");
    expect(startLabel("closed")).toBe("Return to Session");
  });

  it("counts Students checked in out of the Roster", () => {
    expect(checkedIn(0, 31)).toBe("0 of 31 checked in");
    expect(checkedIn(null, 31)).toBeNull();
  });
});

describe("Session summaries on the Course page", () => {
  const sessions = [
    { id: 1, date: "2026-11-24", start: "16:00" },
    { id: 2, date: "2026-11-27", start: "09:00" },
    { id: 3, date: TODAY, start: "09:00" },
    { id: 4, date: TODAY, start: "16:00" },
    { id: 5, date: "2026-12-01", start: "09:00" },
  ];
  const summaries = [
    { sessionId: 1, state: "published" as const },
    { sessionId: 2, state: "draft" as const },
    { sessionId: 3, state: "no-transcript" as const },
    { sessionId: 4, state: "no-transcript" as const },
    { sessionId: 5, state: "no-transcript" as const },
  ];

  it("lists only Sessions that have started, newest first, marking the ones that need the Lecturer", () => {
    const rows = summaryRows(summaries, sessions, new Date(`${TODAY}T10:00`));
    expect(rows.map((r) => [r.session.id, r.needsYou])).toEqual([
      [3, false],
      [2, true],
      [1, false],
    ]);
  });

  it("marks a failed summary as needing the Lecturer too", () => {
    const rows = summaryRows([{ sessionId: 1, state: "failed" }], sessions, new Date(`${TODAY}T10:00`));
    expect(rows[0]!.needsYou).toBe(true);
  });
});
