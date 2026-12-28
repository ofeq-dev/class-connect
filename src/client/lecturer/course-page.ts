/** The Courses page's cards and the Course page's Sessions and Session summaries, as plain logic. */
import { sessionName as sharedSessionName } from "../../shared/sessions";
import { wallClock } from "../Time";

type When = { date: string; start: string };

/** "1 Student", "31 Students"; give the plural when it isn't the noun plus "s". */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const sessionName = (s: When) => sharedSessionName(s.date, s.start);

/** What a Course card says: "Next Session Tue 1 Dec 09:00", "31 Students", "5 open Comments". */
export function courseFacts(
  c: { nextSession: When | null; students: number; openComments: number; homeworkOnly?: boolean },
  today: string,
): string[] {
  const next = c.nextSession;
  if (c.homeworkOnly) return ["Homework only", c.students === 0 ? "No Students yet" : plural(c.students, "Student")];
  return [
    !next ? "No Sessions planned" : next.date === today ? `Next Session today ${next.start}` : `Next Session ${sessionName(next)}`,
    c.students === 0 ? "No Students yet" : plural(c.students, "Student"),
    c.openComments === 0 ? "No open Comments" : plural(c.openComments, "open Comment"),
  ];
}

/** Today's Sessions, then upcoming ones soonest first, then past ones newest first. */
export function sessionGroups<S extends When>(sessions: S[], today: string) {
  const byTime = [...sessions].sort((a, b) => `${a.date} ${a.start}`.localeCompare(`${b.date} ${b.start}`));
  return {
    todays: byTime.filter((s) => s.date === today),
    upcoming: byTime.filter((s) => s.date > today),
    past: byTime.filter((s) => s.date < today).reverse(),
  };
}

/** Start Session opens the Check-in window; once it has been opened, the button goes back to the live screen. */
export const startLabel = (checkIn: "not-opened" | "open" | "closed" | null) =>
  checkIn === "open" || checkIn === "closed" ? "Return to Session" : "Start Session";

/** "0 of 31 checked in", once a Session has a headcount. */
export const checkedIn = (headcount: number | null, students: number) =>
  headcount === null ? null : `${headcount} of ${students} checked in`;

type SummaryState = "no-transcript" | "ready" | "summarising" | "failed" | "draft" | "published";

/**
 * The Session summaries list: only Sessions that have started, newest first. A draft waiting to be
 * reviewed, or a failed one, needs the Lecturer.
 */
export function summaryRows<S extends When & { id: number }, R extends { sessionId: number; state: SummaryState }>(
  summaries: R[],
  sessions: S[],
  now: Date,
) {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  return summaries
    .flatMap((row) => {
      const session = byId.get(row.sessionId);
      return session && wallClock(session.date, session.start).getTime() <= now.getTime() ? [{ ...row, session }] : [];
    })
    .sort((a, b) => `${b.session.date} ${b.session.start}`.localeCompare(`${a.session.date} ${a.session.start}`))
    .map((row) => ({ ...row, needsYou: row.state === "draft" || row.state === "failed" }));
}
