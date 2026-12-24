import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RosterEntry, Session } from "../course";
import { DomainError } from "../errors";
import type { LecturerPoll } from ".";
import { aCourse, aRoster, aSession, makeTestApp, type TestApp } from "../testing";

let t: TestApp;
let courseId: number;
let session: Session;
let topicId: number;
let roster: RosterEntry[];

const MIN = 60_000;

beforeEach(() => {
  t = makeTestApp(); // the fake Clock: Monday 2026-11-30, 10:00 Israel time
  courseId = aCourse(t).id;
  session = aSession(t, courseId);
  roster = aRoster(t, courseId, 3);
  topicId = t.modules.feedback.listTopics(courseId).find((x) => x.kind === "session")!.id;
  t.fakes.events.clear();
});
afterEach(() => t.close());

const feedback = () => t.modules.feedback;
const refusal = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    if (err instanceof DomainError) return err.code;
    throw err;
  }
  throw new Error("expected a refusal");
};
const pace = (input: Partial<Parameters<ReturnType<typeof feedback>["createPoll"]>[1]> = {}) =>
  feedback().createPoll(courseId, {
    topicId,
    question: "How is the pace so far?",
    options: ["Too slow", "About right", "Too fast"],
    ...input,
  });
const status = (p: { id: number }) => feedback().results(courseId, p.id, "lecturer").status;
const notices = () => t.fakes.events.published.map((r) => [r.audience, r.notice.type, r.notice.id]);
const optionId = (p: LecturerPoll, label: string) => p.options.find((o) => o.label === label)!.id;

describe("Polls", () => {
  it("is created as a draft on a Topic, with its options in order", () => {
    const p = pace();
    expect(p).toMatchObject({
      topicId,
      topicName: "Today 10:00",
      question: "How is the pace so far?",
      status: "draft",
      complete: true,
      opensAt: null,
      closesAt: null,
      votes: 0,
      rerunnable: false,
      closedPoll: null,
    });
    expect(p.options.map((o) => o.label)).toEqual(["Too slow", "About right", "Too fast"]);
  });

  it("refuses more than six options; an incomplete draft saves but can't open or be scheduled", () => {
    expect(refusal(() => pace({ options: ["a", "b", "c", "d", "e", "f", "g"] }))).toBe("poll.too-many-options");
    const half = pace({ question: "  ", options: ["Only one", " "] });
    expect(half).toMatchObject({ question: "", complete: false, status: "draft" });
    expect(half.options.map((o) => o.label)).toEqual(["Only one"]);
    expect(refusal(() => feedback().openPoll(courseId, half.id))).toBe("poll.incomplete");
    expect(refusal(() => pace({ options: ["Only one"], opensAt: new Date("2026-11-30T08:05:00Z") }))).toBe(
      "poll.incomplete",
    );
    expect(refusal(() => pace({ options: ["Only one"], opensAt: "now" }))).toBe("poll.incomplete");
  });

  it("finishes a draft later", () => {
    const half = pace({ question: "", options: [] });
    const done = feedback().updatePoll(courseId, half.id, { topicId, question: "Ready?", options: ["Yes", "No"] });
    expect(done).toMatchObject({ question: "Ready?", complete: true });
  });

  it("refuses an archived Topic, or one of another Course", () => {
    const named = feedback().addTopic(courseId, "Midterm");
    feedback().archiveTopic(courseId, named.id);
    expect(refusal(() => pace({ topicId: named.id }))).toBe("poll.topic-archived");
    const other = aCourse(t, "Other");
    aSession(t, other.id);
    const theirs = feedback().listTopics(other.id)[0]!.id;
    expect(() => pace({ topicId: theirs })).toThrow(/Topic/);
  });

  it("opens and closes by hand; Open won't reopen a closed Poll, which can be copied as a new draft", () => {
    const p = pace();
    feedback().openPoll(courseId, p.id);
    expect(status(p)).toBe("open");
    feedback().closePoll(courseId, p.id);
    expect(status(p)).toBe("closed");
    expect(refusal(() => feedback().openPoll(courseId, p.id))).toBe("poll.closed");
    const copy = feedback().copyPoll(courseId, p.id);
    expect(copy).toMatchObject({ status: "draft", question: p.question, votes: 0 });
    expect(copy.id).not.toBe(p.id);
  });

  describe("a correct answer", () => {
    const quiz = (input = {}) =>
      pace({ question: "2 + 2?", options: ["3", "4", "5"], correctOption: 1, explanation: " Count them. ", ...input });
    const seenBy = (id: number) => [
      feedback().results(courseId, id, "projector"),
      feedback().results(courseId, id, { rosterEntryId: roster[0]!.id }),
    ];

    it("is the Lecturer's alone until the results are shared", () => {
      const p = quiz({ opensAt: "now" });
      expect(p).toMatchObject({ correctOptionId: optionId(p, "4"), explanation: "Count them." });
      const hidden = { correctOptionId: null, explanation: null };
      for (const v of seenBy(p.id)) expect(v).toMatchObject(hidden);
      feedback().closePoll(courseId, p.id);
      for (const v of seenBy(p.id)) {
        expect(v).toMatchObject(hidden);
        expect(JSON.stringify(v)).not.toContain("Count them");
      }
      feedback().shareResults(courseId, p.id);
      for (const v of seenBy(p.id)) {
        expect(v).toMatchObject({ correctOptionId: optionId(p, "4"), explanation: "Count them." });
      }
    });

    it("is optional, and an explanation without one is dropped", () => {
      expect(pace({ explanation: "Because" })).toMatchObject({ correctOptionId: null, explanation: null });
    });

    it("stays on the marked answer when blank ones before it are dropped, and can't be a blank one", () => {
      const p = quiz({ options: ["", "3", " ", "4"], correctOption: 3 });
      expect(p.correctOptionId).toBe(optionId(p, "4"));
      for (const correctOption of [0, 9, -1, 1.5]) {
        expect(refusal(() => quiz({ options: ["", "3", "4"], correctOption }))).toBe("poll.bad-correct-option");
      }
    });

    it("can change while open with the Votes kept, but not once shared", () => {
      const p = quiz({ opensAt: "now" });
      feedback().vote(p.id, roster[0]!.id, optionId(p, "3"));
      const input = { topicId, question: p.question, options: ["3", "4", "5"] };
      const edited = feedback().updatePoll(courseId, p.id, { ...input, correctOption: 2, explanation: "New" });
      expect(edited).toMatchObject({ votes: 1, correctOptionId: optionId(p, "5"), explanation: "New" });
      expect(feedback().updatePoll(courseId, p.id, input)).toMatchObject({ votes: 1, correctOptionId: null, explanation: null });
      feedback().closePoll(courseId, p.id);
      feedback().shareResults(courseId, p.id);
      expect(refusal(() => feedback().updatePoll(courseId, p.id, { ...input, correctOption: 1 }))).toBe("poll.shared");
    });

    it("is copied with the Poll", () => {
      const copy = feedback().copyPoll(courseId, quiz().id);
      expect(copy).toMatchObject({ correctOptionId: optionId(copy, "4"), explanation: "Count them." });
    });

    it("refuses an explanation over 500 characters", () => {
      expect(refusal(() => quiz({ explanation: "x".repeat(501) }))).toBe("poll.explanation-too-long");
    });
  });

  it("refuses to close a Poll that isn't open", () => {
    expect(refusal(() => feedback().closePoll(courseId, pace().id))).toBe("poll.not-open");
  });

  it("opens and closes on schedule, read from the Clock with no write", () => {
    const p = pace({ opensAt: new Date("2026-11-30T08:05:00Z"), closeAfterMinutes: 3 });
    expect(feedback().results(courseId, p.id, "lecturer")).toMatchObject({
      status: "scheduled",
      opensAt: "2026-11-30T08:05:00.000Z",
      closesAt: "2026-11-30T08:08:00.000Z",
    });
    t.fakes.clock.advance(5 * MIN);
    expect(status(p)).toBe("open");
    t.fakes.clock.advance(3 * MIN);
    expect(status(p)).toBe("closed");
  });

  it("lets the manual action win: opening early, and closing before the scheduled close", () => {
    const p = pace({ opensAt: new Date("2026-11-30T08:30:00Z"), closeAfterMinutes: 10 });
    t.fakes.clock.advance(MIN);
    feedback().openPoll(courseId, p.id);
    // "After N min" counts from when it actually opened.
    expect(feedback().results(courseId, p.id, "lecturer")).toMatchObject({
      status: "open",
      opensAt: "2026-11-30T08:01:00.000Z",
      closesAt: "2026-11-30T08:11:00.000Z",
    });
    t.fakes.clock.advance(2 * MIN);
    feedback().closePoll(courseId, p.id);
    expect(feedback().results(courseId, p.id, "lecturer")).toMatchObject({ status: "closed", closesAt: "2026-11-30T08:03:00.000Z" });
    // The schedule no longer applies.
    t.fakes.clock.set("2026-11-30T08:30:00Z");
    expect(status(p)).toBe("closed");
  });

  it("opens now with a close after N minutes", () => {
    const p = pace({ opensAt: "now", closeAfterMinutes: 2 });
    expect(status(p)).toBe("open");
    t.fakes.clock.advance(2 * MIN);
    expect(status(p)).toBe("closed");
  });

  it("lists this Session's Polls for the console: its own Topic, General and named Topics, not other Sessions'", () => {
    const earlier = aSession(t, courseId, { date: "2026-11-23" });
    const earlierTopic = feedback().listTopics(courseId).find((x) => x.sessionId === earlier.id)!.id;
    const general = feedback().listTopics(courseId).find((x) => x.kind === "general")!.id;
    pace({ topicId: earlierTopic, question: "Old" });
    pace({ topicId: general, question: "General one" });
    pace({ question: "Today" });
    expect(feedback().sessionPolls(session.id).map((p) => p.question)).toEqual(["General one", "Today"]);
  });

  it("gives the next scheduled open or close after a moment", () => {
    expect(feedback().nextMoment(t.fakes.clock.now())).toBeNull();
    pace({ opensAt: new Date("2026-11-30T08:05:00Z"), closeAfterMinutes: 3 });
    pace({ opensAt: "now" }); // closes by hand: no moment
    const now = t.fakes.clock.now();
    expect(feedback().nextMoment(now)?.toISOString()).toBe("2026-11-30T08:05:00.000Z");
    expect(feedback().nextMoment(new Date("2026-11-30T08:05:00Z"))?.toISOString()).toBe("2026-11-30T08:08:00.000Z");
    expect(feedback().nextMoment(new Date("2026-11-30T08:08:00Z"))).toBeNull();
  });
});

describe("Votes", () => {
  let p: LecturerPoll;
  beforeEach(() => {
    p = pace({ opensAt: "now" });
  });

  it("one Vote per Roster entry, changeable while open; the Lecturer sees live totals with no voters", () => {
    feedback().vote(p.id, roster[0]!.id, optionId(p, "Too fast"));
    feedback().vote(p.id, roster[1]!.id, optionId(p, "Too fast"));
    feedback().vote(p.id, roster[1]!.id, optionId(p, "About right"));
    const live = feedback().results(courseId, p.id, "lecturer");
    expect(live.votes).toBe(2);
    expect(live.options.map((o) => [o.label, o.votes])).toEqual([
      ["Too slow", 0],
      ["About right", 1],
      ["Too fast", 1],
    ]);
    expect(JSON.stringify(live)).not.toMatch(/Dana|Omar|rosterEntry/);
  });

  it("refuses a Vote on a closed Poll, on one not yet open, an option of another Poll, or a Student of another Course", () => {
    const later = pace();
    expect(refusal(() => feedback().vote(later.id, roster[0]!.id, later.options[0]!.id))).toBe("vote.not-open");
    expect(refusal(() => feedback().vote(p.id, roster[0]!.id, later.options[0]!.id))).toBe("vote.bad-option");
    const stranger = aRoster(t, aCourse(t, "Other").id, 1)[0]!;
    expect(() => feedback().vote(p.id, stranger.id, p.options[0]!.id)).toThrow(/Roster entry/);
    feedback().closePoll(courseId, p.id);
    expect(refusal(() => feedback().vote(p.id, roster[0]!.id, p.options[0]!.id))).toBe("vote.not-open");
  });

  it("a Student sees their own Vote but no totals until the Lecturer shares the results of the closed Poll", () => {
    feedback().vote(p.id, roster[0]!.id, optionId(p, "Too fast"));
    feedback().vote(p.id, roster[1]!.id, optionId(p, "About right"));
    const mine = () => feedback().results(courseId, p.id, { rosterEntryId: roster[0]!.id });
    expect(mine()).toMatchObject({ status: "open", shared: false, myVote: optionId(p, "Too fast"), votes: null });
    expect(mine().options.every((o) => o.votes === null)).toBe(true);
    feedback().closePoll(courseId, p.id);
    expect(mine()).toMatchObject({ status: "closed", shared: false, myVote: optionId(p, "Too fast"), votes: null });
    expect(mine().options.every((o) => o.votes === null)).toBe(true);
    feedback().shareResults(courseId, p.id);
    expect(mine()).toMatchObject({ status: "closed", shared: true, votes: 2 });
    expect(mine().options.map((o) => o.votes)).toEqual([0, 1, 1]);
  });

  it("shares results only of a closed Poll, once and for good; the Lecturer always sees the totals", () => {
    expect(refusal(() => feedback().shareResults(courseId, p.id))).toBe("poll.not-closed");
    feedback().vote(p.id, roster[0]!.id, optionId(p, "Too fast"));
    feedback().closePoll(courseId, p.id);
    expect(feedback().results(courseId, p.id, "lecturer")).toMatchObject({ shared: false, votes: 1 });
    expect(feedback().shareResults(courseId, p.id)).toMatchObject({ shared: true, votes: 1 });
    expect(feedback().shareResults(courseId, p.id)).toMatchObject({ shared: true });
  });

  it("a Poll closed on its timer is not shared, and a copy starts unshared", () => {
    const timed = pace({ opensAt: "now", closeAfterMinutes: 1 });
    t.fakes.clock.advance(MIN);
    expect(feedback().results(courseId, timed.id, "lecturer")).toMatchObject({ status: "closed", shared: false });
    feedback().shareResults(courseId, timed.id);
    expect(feedback().copyPoll(courseId, timed.id)).toMatchObject({ status: "draft", shared: false });
  });

  it("the projector sees the question, options and vote count while open, the totals once shared, never voters", () => {
    feedback().vote(p.id, roster[0]!.id, optionId(p, "Too fast"));
    const open = feedback().results(courseId, p.id, "projector");
    expect(open).toEqual({
      id: p.id,
      correctOptionId: null,
      explanation: null,
      question: "How is the pace so far?",
      status: "open",
      shared: false,
      votes: 1,
      options: [
        { id: p.options[0]!.id, label: "Too slow", votes: null },
        { id: p.options[1]!.id, label: "About right", votes: null },
        { id: p.options[2]!.id, label: "Too fast", votes: null },
      ],
    });
    feedback().closePoll(courseId, p.id);
    expect(feedback().results(courseId, p.id, "projector").options.every((o) => o.votes === null)).toBe(true);
    feedback().shareResults(courseId, p.id);
    expect(feedback().results(courseId, p.id, "projector").options.map((o) => o.votes)).toEqual([0, 0, 1]);
  });

  it("lists a Student's open Polls, then closed ones newest first, shared or not; never drafts or scheduled ones", () => {
    pace({ question: "Draft" });
    pace({ question: "Later", opensAt: new Date("2026-11-30T09:00:00Z") });
    const old = pace({ question: "Old", opensAt: "now" });
    t.fakes.clock.advance(MIN);
    feedback().closePoll(courseId, old.id);
    feedback().reopenPoll(courseId, p.id); // opening Old closed it
    feedback().vote(p.id, roster[0]!.id, p.options[0]!.id);
    const mine = feedback().studentPolls(courseId, roster[0]!.id);
    expect(mine.open.map((x) => [x.question, x.myVote])).toEqual([["How is the pace so far?", p.options[0]!.id]]);
    expect(mine.closed.map((x) => x.question)).toEqual(["Old"]);
  });
});

describe("Poll notices", () => {
  it("open and close reach everyone and the projector; a Vote only the Lecturer and the projector; drafts only the Lecturer", () => {
    const p = pace();
    expect(notices()).toEqual([["lecturer", "poll.changed", p.id]]);
    t.fakes.events.clear();
    feedback().openPoll(courseId, p.id);
    expect(notices()).toEqual([
      ["all", "poll.changed", p.id],
      ["projector", "poll.changed", p.id],
    ]);
    t.fakes.events.clear();
    feedback().vote(p.id, roster[0]!.id, p.options[0]!.id);
    expect(notices()).toEqual([
      ["lecturer", "poll.changed", p.id],
      ["projector", "poll.changed", p.id],
    ]);
    t.fakes.events.clear();
    feedback().closePoll(courseId, p.id);
    expect(notices()).toEqual([
      ["all", "poll.changed", p.id],
      ["projector", "poll.changed", p.id],
    ]);
    t.fakes.events.clear();
    feedback().shareResults(courseId, p.id);
    expect(notices()).toEqual([
      ["all", "poll.changed", p.id],
      ["projector", "poll.changed", p.id],
    ]);
  });

  it("announces scheduled opens and closes that fall in a span, changing nothing", () => {
    const p = pace({ opensAt: new Date("2026-11-30T08:05:00Z"), closeAfterMinutes: 3 });
    t.fakes.events.clear();
    feedback().announce(new Date("2026-11-30T08:00:00Z"), new Date("2026-11-30T08:04:59Z"));
    expect(notices()).toEqual([]);
    feedback().announce(new Date("2026-11-30T08:04:59Z"), new Date("2026-11-30T08:05:00Z"));
    expect(notices()).toEqual([
      ["all", "poll.changed", p.id],
      ["projector", "poll.changed", p.id],
    ]);
  });
});

describe("One open Poll per Course", () => {
  it("opening a Poll closes the open one and says which", () => {
    const a = pace({ opensAt: "now" });
    expect(a.closedPoll).toBeNull();
    t.fakes.clock.advance(MIN);
    const b = pace({ question: "Ready for the exercise?" });
    const opened = feedback().openPoll(courseId, b.id);
    expect(opened.closedPoll).toEqual({ id: a.id, question: "How is the pace so far?" });
    expect([status(a), status(b)]).toEqual(["closed", "open"]);
    expect(feedback().results(courseId, a.id, "lecturer").closesAt).toBe("2026-11-30T08:01:00.000Z");
  });

  it("creating a Poll that opens now closes the open one", () => {
    const a = pace({ opensAt: "now" });
    const b = pace({ question: "Second", opensAt: "now" });
    expect(b.closedPoll).toEqual({ id: a.id, question: a.question });
    expect([status(a), status(b)]).toEqual(["closed", "open"]);
  });

  it("a Poll opening on schedule closes the open one, read from the Clock", () => {
    const a = pace({ opensAt: "now" });
    const b = pace({ question: "Scheduled", opensAt: new Date("2026-11-30T08:05:00Z") });
    expect(b.closedPoll).toBeNull();
    expect(status(a)).toBe("open");
    t.fakes.clock.advance(5 * MIN);
    expect([status(a), status(b)]).toEqual(["closed", "open"]);
    expect(refusal(() => feedback().vote(a.id, roster[0]!.id, a.options[0]!.id))).toBe("vote.not-open");
  });

  it("announces the Poll a scheduled open closes, too", () => {
    const a = pace({ opensAt: "now" });
    const b = pace({ question: "Scheduled", opensAt: new Date("2026-11-30T08:05:00Z") });
    t.fakes.events.clear();
    feedback().announce(new Date("2026-11-30T08:04:59Z"), new Date("2026-11-30T08:05:00Z"));
    expect(notices()).toEqual(
      expect.arrayContaining([
        ["all", "poll.changed", a.id],
        ["all", "poll.changed", b.id],
      ]),
    );
  });

  it("another Course's open Poll stays open", () => {
    const other = aCourse(t, "Other");
    aSession(t, other.id);
    const theirTopic = feedback().listTopics(other.id).find((x) => x.kind === "session")!.id;
    const theirs = feedback().createPoll(other.id, { topicId: theirTopic, question: "Q", options: ["a", "b"], opensAt: "now" });
    const mine = pace({ opensAt: "now" });
    expect(mine.closedPoll).toBeNull();
    expect(feedback().results(other.id, theirs.id, "lecturer").status).toBe("open");
  });

  it("tells everyone and the projector about the Poll it closed", () => {
    const a = pace({ opensAt: "now" });
    const b = pace({ question: "Second" });
    t.fakes.events.clear();
    feedback().openPoll(courseId, b.id);
    expect(notices()).toEqual(
      expect.arrayContaining([
        ["all", "poll.changed", a.id],
        ["projector", "poll.changed", a.id],
        ["all", "poll.changed", b.id],
      ]),
    );
  });
});

describe("Reopen and Restart", () => {
  let p: LecturerPoll;
  beforeEach(() => {
    p = pace({ opensAt: "now" });
    feedback().vote(p.id, roster[0]!.id, optionId(p, "Too fast"));
    feedback().vote(p.id, roster[1]!.id, optionId(p, "Too slow"));
    t.fakes.clock.advance(MIN);
    feedback().closePoll(courseId, p.id);
    t.fakes.clock.advance(MIN);
  });

  it("says whether a Poll can be Reopened or Restarted", () => {
    expect(feedback().results(courseId, p.id, "lecturer").rerunnable).toBe(true);
    expect(pace({ question: "Draft" }).rerunnable).toBe(false);
    t.fakes.clock.set("2026-12-01T08:00:00Z");
    expect(feedback().results(courseId, p.id, "lecturer").rerunnable).toBe(false);
  });

  it("Reopen opens a closed Poll with its Votes kept; Students can vote and change their Vote again", () => {
    const again = feedback().reopenPoll(courseId, p.id);
    expect(again).toMatchObject({ status: "open", votes: 2, closesAt: null, closedPoll: null });
    expect(feedback().results(courseId, p.id, { rosterEntryId: roster[0]!.id }).myVote).toBe(optionId(p, "Too fast"));
    feedback().vote(p.id, roster[0]!.id, optionId(p, "About right"));
    feedback().vote(p.id, roster[2]!.id, optionId(p, "About right"));
    expect(feedback().results(courseId, p.id, "lecturer").options.map((o) => o.votes)).toEqual([1, 2, 0]);
  });

  it("Restart clears every Vote and opens the Poll again", () => {
    const again = feedback().restartPoll(courseId, p.id);
    expect(again).toMatchObject({ status: "open", votes: 0 });
    expect(again.options.map((o) => o.label)).toEqual(["Too slow", "About right", "Too fast"]);
    expect(feedback().results(courseId, p.id, { rosterEntryId: roster[0]!.id }).myVote).toBeNull();
  });

  it("both close the open Poll and say which", () => {
    const b = pace({ question: "Second", opensAt: "now" });
    expect(feedback().reopenPoll(courseId, p.id).closedPoll).toEqual({ id: b.id, question: "Second" });
    expect(status(b)).toBe("closed");
    feedback().closePoll(courseId, p.id);
    feedback().reopenPoll(courseId, b.id); // the Undo: b back, p closed
    expect([status(p), status(b)]).toEqual(["closed", "open"]);
    expect(feedback().restartPoll(courseId, p.id).closedPoll).toEqual({ id: b.id, question: "Second" });
  });

  it("are refused once the results are shared, suggesting Copy", () => {
    feedback().shareResults(courseId, p.id);
    for (const fn of [feedback().reopenPoll, feedback().restartPoll]) {
      expect(refusal(() => fn(courseId, p.id))).toBe("poll.shared");
    }
    expect(() => feedback().reopenPoll(courseId, p.id)).toThrow(/copy/i);
  });

  it("are refused for a Poll that isn't closed", () => {
    const draft = pace({ question: "Draft" });
    expect(refusal(() => feedback().reopenPoll(courseId, draft.id))).toBe("poll.not-closed");
    feedback().reopenPoll(courseId, p.id);
    expect(refusal(() => feedback().restartPoll(courseId, p.id))).toBe("poll.not-closed");
  });

  it("are refused for an earlier Session's Poll, suggesting Copy", () => {
    t.fakes.clock.set("2026-12-01T08:00:00Z"); // the next day: p's Session was yesterday
    for (const fn of [feedback().reopenPoll, feedback().restartPoll]) {
      expect(refusal(() => fn(courseId, p.id))).toBe("poll.not-today");
    }
    expect(() => feedback().restartPoll(courseId, p.id)).toThrow(/copy/i);
  });

  it("are refused for a later Session's Poll opened early, too: only today's Session counts", () => {
    const next = aSession(t, courseId, { date: "2026-12-07" });
    const nextTopic = feedback().listTopics(courseId).find((x) => x.sessionId === next.id)!.id;
    const early = pace({ topicId: nextTopic, opensAt: "now" });
    feedback().closePoll(courseId, early.id);
    expect(refusal(() => feedback().reopenPoll(courseId, early.id))).toBe("poll.not-today");
  });

  it("count a General or named-Topic Poll as today's if it was opened today", () => {
    const general = feedback().listTopics(courseId).find((x) => x.kind === "general")!.id;
    const g = pace({ topicId: general, question: "General", opensAt: "now" });
    feedback().closePoll(courseId, g.id);
    expect(feedback().reopenPoll(courseId, g.id).status).toBe("open");
    feedback().closePoll(courseId, g.id);
    t.fakes.clock.set("2026-12-01T08:00:00Z");
    expect(refusal(() => feedback().reopenPoll(courseId, g.id))).toBe("poll.not-today");
  });

  it("tell everyone and the projector", () => {
    t.fakes.events.clear();
    feedback().restartPoll(courseId, p.id);
    expect(notices()).toEqual(
      expect.arrayContaining([
        ["all", "poll.changed", p.id],
        ["projector", "poll.changed", p.id],
      ]),
    );
  });
});

describe("Editing a Poll", () => {
  const edit = (p: LecturerPoll, patch: { question?: string; options?: string[]; topicId?: number }, clearVotes?: boolean) =>
    feedback().updatePoll(
      courseId,
      p.id,
      { topicId, question: p.question, options: p.options.map((o) => o.label), ...patch },
      { clearVotes },
    );

  it("changes the question of an open or closed Poll and keeps its Votes", () => {
    const p = pace({ opensAt: "now" });
    feedback().vote(p.id, roster[0]!.id, optionId(p, "Too fast"));
    expect(edit(p, { question: "How's the pace?" })).toMatchObject({ question: "How's the pace?", status: "open", votes: 1 });
    feedback().closePoll(courseId, p.id);
    expect(edit(p, { question: "Pace?" })).toMatchObject({ question: "Pace?", status: "closed", votes: 1 });
  });

  it("changing, adding or removing an answer on a Poll with Votes needs an explicit go-ahead, then clears them", () => {
    const p = pace({ opensAt: "now" });
    feedback().vote(p.id, roster[0]!.id, optionId(p, "Too fast"));
    feedback().vote(p.id, roster[1]!.id, optionId(p, "Too slow"));
    for (const options of [
      ["Too slow", "Just right", "Too fast"],
      ["Too slow", "About right", "Too fast", "No idea"],
      ["Too slow", "Too fast"],
    ]) {
      expect(refusal(() => edit(p, { options }))).toBe("poll.clears-votes");
    }
    expect(() => edit(p, { options: ["a", "b"] })).toThrow("This clears 2 Votes.");
    expect(feedback().results(courseId, p.id, "lecturer").votes).toBe(2);
    const changed = edit(p, { options: ["Too slow", "Just right", "Too fast"] }, true);
    expect(changed).toMatchObject({ status: "open", votes: 0 });
    expect(changed.options.map((o) => o.label)).toEqual(["Too slow", "Just right", "Too fast"]);
    expect(feedback().results(courseId, p.id, { rosterEntryId: roster[0]!.id }).myVote).toBeNull();
  });

  it("changing answers on a Poll with no Votes needs no go-ahead", () => {
    const p = pace({ opensAt: "now" });
    expect(edit(p, { options: ["Yes", "No"] }).options.map((o) => o.label)).toEqual(["Yes", "No"]);
  });

  it("keeps an opened Poll's times, Topic and completeness", () => {
    const p = pace({ opensAt: "now", closeAfterMinutes: 5 });
    const after = edit(p, { question: "Pace?" });
    expect(after).toMatchObject({ status: "open", opensAt: p.opensAt, closesAt: p.closesAt });
    const general = feedback().listTopics(courseId).find((x) => x.kind === "general")!.id;
    expect(refusal(() => edit(p, { topicId: general }))).toBe("poll.topic-locked");
    expect(refusal(() => edit(p, { options: ["Only one"] }))).toBe("poll.incomplete");
  });

  it("refuses to edit a Poll whose results are shared, suggesting Copy", () => {
    const p = pace({ opensAt: "now" });
    feedback().closePoll(courseId, p.id);
    feedback().shareResults(courseId, p.id);
    expect(refusal(() => edit(p, { question: "Pace?" }))).toBe("poll.shared");
    expect(() => edit(p, { question: "Pace?" })).toThrow(/copy/i);
  });

  it("tells everyone about an edit to an open or closed Poll, only the Lecturer about a draft", () => {
    const p = pace({ opensAt: "now" });
    const draft = pace({ question: "Draft" });
    t.fakes.events.clear();
    edit(p, { question: "Pace?" });
    expect(notices()).toEqual([
      ["all", "poll.changed", p.id],
      ["projector", "poll.changed", p.id],
    ]);
    t.fakes.events.clear();
    edit(draft, { question: "Draft 2" });
    expect(notices()).toEqual([["lecturer", "poll.changed", draft.id]]);
  });
});
