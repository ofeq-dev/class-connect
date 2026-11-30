import { eq } from "drizzle-orm";
import type { AttendanceModule } from "../attendance";
import { localDate, type Clock } from "../clock";
import type { CourseModule } from "../course";
import type { Db } from "../db";
import type { FeedbackModule, ProjectorPoll } from "../feedback";
import type { LiveEvents } from "../live-events";
import type { WordLinksModule } from "../word-links";
import { DomainError } from "../errors";
import { projectorScreen } from "./schema";

/**
 * What the projector shows, and everything it may know. It follows what's happening, with no
 * modes to set:
 * - `checkIn`, exactly while a Check-in window is open: the Session's QR code and Word link, and the
 *   checked-in count out of the Roster (never a name or a Pending check-in).
 * - `poll`, the Poll that last opened, had its results shared or was put back up with Show on
 *   screen: its question, options and vote count, and its totals once shared. It stays up until
 *   something newer replaces it, or Clear screen. With `checkIn` too, the QR sits in the corner.
 */
export interface ProjectorView {
  courseName: string;
  checkIn: {
    sessionId: number;
    date: string;
    start: string;
    end: string;
    qrCode: string;
    wordLink: string;
    checkedIn: number;
    total: number;
  } | null;
  poll: (ProjectorPoll & { wordLink: string }) | null;
}

export interface ProjectorModule {
  view(courseId: number): ProjectorView;
  /** Clears the Poll or results from the projector; the QR stays while Check-in is open. */
  clearScreen(courseId: number): void;
  /**
   * Puts a Poll (open, closed or with its results shared) back on the projector, for after Clear
   * screen or after another Poll replaced it. A draft or scheduled Poll can't go up. Until midnight.
   */
  showPoll(courseId: number, pollId: number): void;
  /**
   * A projector's live connection opened for this Course. Returns its goodbye, called when the
   * connection closes. The Lecturer hears whenever the Course gains its first or loses its last.
   */
  connect(courseId: number): () => void;
  /** Whether any projector for this Course is connected now, wherever it runs. */
  connected(courseId: number): boolean;
}

export interface ProjectorDeps {
  db: Db;
  clock: Clock;
  events: LiveEvents;
  course: Pick<CourseModule, "courseSummary" | "readSession">;
  attendance: Pick<AttendanceModule, "openCheckIn" | "forLecturer">;
  feedback: Pick<FeedbackModule, "lastShown" | "results">;
  wordLinks: Pick<WordLinksModule, "forSession" | "forPoll">;
  timeZone: string;
}

export function createProjectorModule(deps: ProjectorDeps): ProjectorModule {
  const { db, clock, events, course, attendance, feedback, wordLinks, timeZone } = deps;
  /** Live connections per Course. In memory: a restart drops every stream, and each reconnects. */
  const connections = new Map<number, number>();

  const changed = (courseId: number, audiences: ("projector" | "lecturer")[]) => {
    for (const audience of audiences) events.publish(courseId, audience, { type: "projector.changed", id: courseId });
  };

  const screen = (courseId: number) => db.select().from(projectorScreen).where(eq(projectorScreen.courseId, courseId)).get();

  /** What went up last: a Poll opening or sharing its results, or Show on screen; today's only. */
  function lastUp(courseId: number): { pollId: number; at: Date } | null {
    const auto = feedback.lastShown(courseId);
    const row = screen(courseId);
    const byHand =
      row?.shownPollId != null && row.shownAt && localDate(row.shownAt, timeZone) === localDate(clock.now(), timeZone)
        ? { pollId: row.shownPollId, at: row.shownAt }
        : null;
    const shown = !auto ? byHand : !byHand ? auto : byHand.at >= auto.at ? byHand : auto;
    if (!shown || !row) return shown;
    // Show on screen in the same millisecond as Clear screen came after it; a Poll opening didn't.
    return shown === byHand ? (shown.at >= row.clearedAt ? shown : null) : shown.at > row.clearedAt ? shown : null;
  }

  return {
    view(courseId) {
      const { name } = course.courseSummary(courseId);
      const open = attendance.openCheckIn(courseId);
      let checkIn: ProjectorView["checkIn"] = null;
      if (open) {
        const { id, date, start, end, qrCode } = course.readSession(open.sessionId);
        const { present, total } = attendance.forLecturer(id);
        checkIn = { sessionId: id, date, start, end, qrCode, wordLink: wordLinks.forSession(id), checkedIn: present, total };
      }
      const shown = lastUp(courseId);
      const poll = shown
        ? { ...feedback.results(courseId, shown.pollId, "projector"), wordLink: wordLinks.forPoll(shown.pollId) }
        : null;
      return { courseName: name, checkIn, poll };
    },

    clearScreen(courseId) {
      course.courseSummary(courseId);
      const now = clock.now();
      db.insert(projectorScreen)
        .values({ courseId, clearedAt: now })
        .onConflictDoUpdate({ target: projectorScreen.courseId, set: { clearedAt: now } })
        .run();
      changed(courseId, ["projector", "lecturer"]);
    },

    showPoll(courseId, pollId) {
      const poll = feedback.results(courseId, pollId, "projector"); // throws for another Course's Poll
      if (poll.status !== "open" && poll.status !== "closed") {
        throw new DomainError("projector.poll-not-opened", "Open the Poll before putting it on screen.");
      }
      const now = clock.now();
      db.insert(projectorScreen)
        .values({ courseId, clearedAt: new Date(0), shownPollId: pollId, shownAt: now })
        .onConflictDoUpdate({ target: projectorScreen.courseId, set: { shownPollId: pollId, shownAt: now } })
        .run();
      changed(courseId, ["projector", "lecturer"]);
    },

    connect(courseId) {
      const before = connections.get(courseId) ?? 0;
      connections.set(courseId, before + 1);
      if (before === 0) changed(courseId, ["lecturer"]);
      let gone = false;
      return () => {
        if (gone) return;
        gone = true;
        const left = (connections.get(courseId) ?? 1) - 1;
        if (left > 0) connections.set(courseId, left);
        else {
          connections.delete(courseId);
          changed(courseId, ["lecturer"]);
        }
      };
    },

    connected(courseId) {
      return (connections.get(courseId) ?? 0) > 0;
    },
  };
}
