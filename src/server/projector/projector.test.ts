import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Session } from "../course";
import { aClaimedStudent, aCourse, aRoster, aSession, makeTestApp, type TestApp } from "../testing";

let t: TestApp;
let courseId: number;
let session: Session;
let topicId: number;

const CLASSROOM = { ipv4: "147.235.10.20", ipv6: null };
const MIN = 60_000;

beforeEach(() => {
  t = makeTestApp();
  courseId = aCourse(t).id;
  aRoster(t, courseId, 3);
  session = aSession(t, courseId);
  topicId = t.modules.feedback.listTopics(courseId)[0]!.id;
  t.fakes.events.clear();
});
afterEach(() => t.close());

const projector = () => t.modules.projector;
const view = () => projector().view(courseId);
const openCheckIn = (s = session) => t.modules.attendance.openWindow(s.id, CLASSROOM);
const aPoll = (question = "Ready?", opensAt: Date | "now" | null = "now") =>
  t.modules.feedback.createPoll(courseId, { topicId, question, options: ["Yes", "No"], opensAt });
/** What is up, in a word: the QR (and which Session's), and the Poll or its results. */
const onScreen = () => {
  const v = view();
  return {
    qr: v.checkIn?.sessionId ?? null,
    poll: v.poll ? `${v.poll.shared ? "results" : "poll"}: ${v.poll.question}` : null,
  };
};

describe("What the projector shows", () => {
  it("shows nothing but the Course name until something happens", () => {
    expect(view()).toEqual({ courseName: "Software Engineering", checkIn: null, poll: null });
  });

  it("shows the QR code and the checked-in count exactly while the Check-in window is open", () => {
    openCheckIn();
    aClaimedStudent(t, courseId, "1001");
    t.modules.attendance.checkIn(session.id, t.modules.course.findRosterEntry(courseId, "1001")!.id, "147.235.10.99", "device-1001");
    aClaimedStudent(t, courseId, "1002");
    t.modules.attendance.checkIn(session.id, t.modules.course.findRosterEntry(courseId, "1002")!.id, "2.54.1.1", "device-1002"); // Pending: not counted

    expect(view().checkIn).toEqual({
      sessionId: session.id,
      date: session.date,
      start: session.start,
      end: session.end,
      qrCode: session.qrCode,
      wordLink: t.modules.wordLinks.forSession(session.id),
      checkedIn: 1,
      total: 3,
    });

    t.modules.attendance.closeWindow(session.id);
    expect(view().checkIn).toBeNull();
    openCheckIn(); // Reopen check-in
    expect(onScreen().qr).toBe(session.id);
  });

  it("takes the QR down when the Check-in window closes by itself at midnight", () => {
    openCheckIn();
    t.fakes.clock.set("2026-11-30T22:00:01.000Z"); // past midnight in Jerusalem
    expect(view().checkIn).toBeNull();
  });

  it("shows only the QR of the Session whose Check-in opened last: opening one closes the other", () => {
    const later = aSession(t, courseId, { start: "12:00", end: "13:30" });
    openCheckIn(later);
    t.fakes.clock.advance(MIN);
    openCheckIn(session);
    expect(onScreen().qr).toBe(session.id);
    expect(t.modules.attendance.forLecturer(later.id).window.state).toBe("closed");

    t.modules.attendance.closeWindow(session.id);
    expect(onScreen().qr).toBeNull(); // the earlier Session's QR doesn't come back
  });

  it("puts a Poll up as soon as it opens, over the QR (which moves to the corner)", () => {
    openCheckIn();
    const poll = aPoll();
    expect(onScreen()).toEqual({ qr: session.id, poll: "poll: Ready?" });
    expect(view().poll).toMatchObject({ id: poll.id, status: "open", wordLink: t.modules.wordLinks.forPoll(poll.id) });
  });

  it("puts a Poll up when it opens on schedule", () => {
    aPoll("Later?", new Date(t.fakes.clock.now().getTime() + 5 * MIN));
    expect(onScreen().poll).toBeNull();
    t.fakes.clock.advance(5 * MIN);
    expect(onScreen().poll).toBe("poll: Later?");
  });

  it("puts a Poll up when it is opened by hand from a draft", () => {
    const draft = aPoll("Draft?", null);
    expect(onScreen().poll).toBeNull();
    t.modules.feedback.openPoll(courseId, draft.id);
    expect(onScreen().poll).toBe("poll: Draft?");
  });

  it("keeps a closed Poll up without its totals, until Share results puts the results up", () => {
    const poll = aPoll();
    const dana = aClaimedStudent(t, courseId, "1001").rosterEntry;
    t.modules.feedback.vote(poll.id, dana.id, poll.options[0]!.id);
    t.modules.feedback.closePoll(courseId, poll.id);
    expect(view().poll).toMatchObject({ status: "closed", shared: false, votes: 1, options: [{ votes: null }, { votes: null }] });

    t.modules.feedback.shareResults(courseId, poll.id);
    expect(view().poll).toMatchObject({ shared: true, options: [{ votes: 1 }, { votes: 0 }] });
  });

  it("shows the latest thing: a new Poll replaces shared results, and sharing older results puts them back up", () => {
    const first = aPoll("First?");
    t.modules.feedback.closePoll(courseId, first.id);
    t.fakes.clock.advance(MIN);
    aPoll("Second?");
    expect(onScreen().poll).toBe("poll: Second?");
    t.fakes.clock.advance(MIN);
    t.modules.feedback.shareResults(courseId, first.id);
    expect(onScreen().poll).toBe("results: First?");
  });

  it("puts a Poll back up when it is Reopened or Restarted", () => {
    const first = aPoll("First?");
    t.modules.feedback.closePoll(courseId, first.id);
    t.fakes.clock.advance(MIN);
    const second = aPoll("Second?");
    t.modules.feedback.closePoll(courseId, second.id);
    t.fakes.clock.advance(MIN);
    t.modules.feedback.reopenPoll(courseId, first.id);
    expect(onScreen().poll).toBe("poll: First?");
    t.modules.feedback.closePoll(courseId, first.id);
    t.fakes.clock.advance(MIN);
    t.modules.feedback.restartPoll(courseId, second.id);
    expect(onScreen().poll).toBe("poll: Second?");
  });

  it("starts each day clear: yesterday's Poll or results aren't up today", () => {
    const poll = aPoll();
    t.modules.feedback.closePoll(courseId, poll.id);
    t.modules.feedback.shareResults(courseId, poll.id);
    t.fakes.clock.set("2026-11-30T22:00:01.000Z"); // past midnight in Jerusalem
    expect(onScreen().poll).toBeNull();
  });

  it("ignores another Course's Check-in and Polls", () => {
    const other = aCourse(t, "Algorithms").id;
    t.modules.attendance.openWindow(aSession(t, other).id, CLASSROOM);
    t.modules.feedback.createPoll(other, {
      topicId: t.modules.feedback.listTopics(other)[0]!.id,
      question: "Theirs?",
      options: ["a", "b"],
      opensAt: "now",
    });
    expect(onScreen()).toEqual({ qr: null, poll: null });
  });
});

describe("Clear screen", () => {
  it("clears the Poll or its results but leaves the QR while Check-in is open", () => {
    openCheckIn();
    const poll = aPoll();
    t.fakes.clock.advance(MIN);
    projector().clearScreen(courseId);
    expect(onScreen()).toEqual({ qr: session.id, poll: null });

    t.modules.feedback.closePoll(courseId, poll.id); // closing isn't something new to show
    expect(onScreen().poll).toBeNull();
    t.fakes.clock.advance(MIN);
    t.modules.feedback.shareResults(courseId, poll.id);
    expect(onScreen().poll).toBe("results: Ready?");
    t.fakes.clock.advance(MIN);
    projector().clearScreen(courseId);
    expect(onScreen()).toEqual({ qr: session.id, poll: null });
  });

  it("lets the next Poll that opens go up again", () => {
    aPoll("First?");
    t.fakes.clock.advance(1);
    projector().clearScreen(courseId);
    t.fakes.clock.advance(1);
    aPoll("Second?");
    expect(onScreen().poll).toBe("poll: Second?");
  });

  it("tells the projector and the Lecturer's screens", () => {
    projector().clearScreen(courseId);
    expect(t.fakes.events.published).toEqual([
      { courseId, audience: "projector", notice: { type: "projector.changed", id: courseId } },
      { courseId, audience: "lecturer", notice: { type: "projector.changed", id: courseId } },
    ]);
  });

  it("is only for this Course's projector", () => {
    const other = aCourse(t, "Algorithms").id;
    aPoll();
    projector().clearScreen(other);
    expect(onScreen().poll).toBe("poll: Ready?");
  });
});

describe("Show on screen", () => {
  it("puts a cleared Poll back up, and its results once shared", () => {
    const poll = aPoll();
    t.fakes.clock.advance(MIN);
    projector().clearScreen(courseId);
    t.fakes.clock.advance(MIN);
    projector().showPoll(courseId, poll.id);
    expect(onScreen().poll).toBe("poll: Ready?");

    t.modules.feedback.closePoll(courseId, poll.id);
    t.modules.feedback.shareResults(courseId, poll.id);
    t.fakes.clock.advance(MIN);
    projector().clearScreen(courseId);
    t.fakes.clock.advance(MIN);
    projector().showPoll(courseId, poll.id);
    expect(onScreen().poll).toBe("results: Ready?");
  });

  it("puts back a Poll that another Poll replaced, until something newer goes up", () => {
    const first = aPoll("First?");
    t.fakes.clock.advance(MIN);
    aPoll("Second?");
    t.fakes.clock.advance(MIN);
    projector().showPoll(courseId, first.id);
    expect(onScreen().poll).toBe("poll: First?");
    t.fakes.clock.advance(MIN);
    aPoll("Third?");
    expect(onScreen().poll).toBe("poll: Third?");
  });

  it("refuses a Poll that hasn't opened, and another Course's Poll", () => {
    const draft = aPoll("Later?", null);
    expect(() => projector().showPoll(courseId, draft.id)).toThrow("Open the Poll before putting it on screen.");
    const other = aCourse(t, "Algorithms").id;
    const open = aPoll();
    expect(() => projector().showPoll(other, open.id)).toThrow();
  });

  it("lasts until midnight, so the next day starts with a clear projector", () => {
    const poll = aPoll();
    t.fakes.clock.advance(MIN);
    projector().clearScreen(courseId);
    projector().showPoll(courseId, poll.id); // the same millisecond: it still goes up
    expect(onScreen().poll).toBe("poll: Ready?");
    t.fakes.clock.set("2026-11-30T22:00:01.000Z"); // past midnight in Jerusalem
    expect(onScreen().poll).toBeNull();
  });

  it("tells the projector and the Lecturer's screens", () => {
    const poll = aPoll();
    t.fakes.events.clear();
    projector().showPoll(courseId, poll.id);
    expect(t.fakes.events.published).toEqual([
      { courseId, audience: "projector", notice: { type: "projector.changed", id: courseId } },
      { courseId, audience: "lecturer", notice: { type: "projector.changed", id: courseId } },
    ]);
  });
});

describe("Whether a projector is connected", () => {
  it("is no until a projector's live connection opens, and yes while one is open", () => {
    expect(projector().connected(courseId)).toBe(false);
    const leave = projector().connect(courseId);
    expect(projector().connected(courseId)).toBe(true);
    leave();
    expect(projector().connected(courseId)).toBe(false);
  });

  it("stays yes while any of several projectors is still connected", () => {
    const classroomPc = projector().connect(courseId);
    const laptopWindow = projector().connect(courseId);
    laptopWindow();
    laptopWindow(); // a second goodbye from the same connection changes nothing
    expect(projector().connected(courseId)).toBe(true);
    classroomPc();
    expect(projector().connected(courseId)).toBe(false);
  });

  it("is per Course", () => {
    const other = aCourse(t, "Algorithms").id;
    projector().connect(other);
    expect(projector().connected(courseId)).toBe(false);
    expect(projector().connected(other)).toBe(true);
  });

  it("tells the Lecturer's screens when it changes, and only then", () => {
    const first = projector().connect(courseId);
    const second = projector().connect(courseId);
    second();
    first();
    const toLecturer = { courseId, audience: "lecturer", notice: { type: "projector.changed", id: courseId } };
    expect(t.fakes.events.published).toEqual([toLecturer, toLecturer]);
  });
});
