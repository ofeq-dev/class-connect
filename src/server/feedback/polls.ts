import { and, eq, inArray } from "drizzle-orm";
import { localDate, type Clock } from "../clock";
import type { CourseModule } from "../course";
import type { Db } from "../db";
import { DomainError, NotFoundError } from "../errors";
import type { LiveEvents } from "../live-events";
import { poll as pollTable, pollOption, topic as topicTable, vote as voteTable } from "./schema";
import type { Topic } from "./index";

/**
 * Worked out from the Poll's times and the Clock: "draft" (not opening by itself), "scheduled"
 * (opens at a set time), "open", or "closed" (for good).
 */
export type PollStatus = "draft" | "scheduled" | "open" | "closed";

export interface PollInput {
  topicId: number;
  question: string;
  /** Up to six; blank ones are dropped. Two or more are needed to open. */
  options: string[];
  /** Which of `options` (its index as sent) is the correct answer; null or absent: an opinion Poll. */
  correctOption?: number | null;
  /** Why it is correct; dropped when no answer is marked correct. */
  explanation?: string | null;
  /** "now" opens it at once; a time schedules it; null or absent leaves it a draft. */
  opensAt?: Date | "now" | null;
  /** Closes by itself this long after it opens; null or absent: when the Lecturer closes it. */
  closeAfterMinutes?: number | null;
}

interface PollBase {
  id: number;
  question: string;
  status: PollStatus;
  /** The Lecturer has shared the closed Poll's results with the Students and the projector. */
  shared: boolean;
  /**
   * The correct answer and why. Null when none is marked, and, for everyone but the Lecturer, until
   * the results are shared: nothing before then gives away that the Poll has one.
   */
  correctOptionId: number | null;
  explanation: string | null;
}

/** The Lecturer's view: live totals, never who voted. */
export interface LecturerPoll extends PollBase {
  topicId: number;
  topicName: string;
  /** A question and at least two options: the Poll may open. */
  complete: boolean;
  /** When it opens (or opened), and when it closes (or closed); null when not set. */
  opensAt: string | null;
  closesAt: string | null;
  closeAfterMinutes: number | null;
  votes: number;
  options: { id: number; label: string; votes: number }[];
  /** Closed, unshared and today's: it can be Reopened or Restarted (else only copied). */
  rerunnable: boolean;
  createdAt: string;
}

/** A Student's view: their own Vote, and the totals only once the Lecturer shares them. */
export interface StudentPoll extends PollBase {
  topicName: string;
  myVote: number | null;
  votes: number | null;
  options: { id: number; label: string; votes: number | null }[];
}

/** The Projector window's view: the question, options and vote count; totals once shared. */
export interface ProjectorPoll extends PollBase {
  votes: number;
  options: { id: number; label: string; votes: number | null }[];
}

/**
 * What an action that may open a Poll returns: the Poll, and the other Poll it closed to keep one
 * open per Course (the client's "Closed '…'" toast with Undo), else null.
 */
export type PollChange = LecturerPoll & { closedPoll: { id: number; question: string } | null };

export interface EditOptions {
  /** The Lecturer confirmed that changing the answers clears the Poll's Votes. */
  clearVotes?: boolean;
}

export type PollViewer = "lecturer" | "projector" | { rosterEntryId: number };
export type PollResults<V extends PollViewer> = V extends "lecturer"
  ? LecturerPoll
  : V extends "projector"
    ? ProjectorPoll
    : StudentPoll;

/**
 * One open Poll per Course: opening, reopening or restarting one closes the open one, and a Poll
 * opening on schedule closes it too (worked out from the Clock, like every scheduled change).
 */
export interface PollOps {
  createPoll(courseId: number, input: PollInput): PollChange;
  /**
   * A draft or scheduled Poll is rewritten whole (finishing a draft, or moving its schedule). An open
   * or closed one keeps its Topic and times: only the question and answers change, and changing the
   * answers of a Poll with Votes clears them, so it's refused unless `clearVotes`. Changing which
   * answer is correct, or the explanation, keeps the Votes. A Poll whose
   * results are shared can't be edited.
   */
  updatePoll(courseId: number, pollId: number, input: PollInput, options?: EditOptions): PollChange;
  openPoll(courseId: number, pollId: number): PollChange;
  /** Stops voting. Its totals stay the Lecturer's until shared. */
  closePoll(courseId: number, pollId: number): LecturerPoll;
  /** Opens a closed Poll again with its Votes kept: today's Polls only, and not once shared. */
  reopenPoll(courseId: number, pollId: number): PollChange;
  /** Clears a closed Poll's Votes and opens it again: today's Polls only, and not once shared. */
  restartPoll(courseId: number, pollId: number): PollChange;
  /** Shows a closed Poll's totals to the Students and the projector; can't be undone. */
  shareResults(courseId: number, pollId: number): LecturerPoll;
  /** A new draft with the same Topic, question, options and correct answer (the way to run a closed Poll again). */
  copyPoll(courseId: number, pollId: number): LecturerPoll;
  /** One Vote per Roster entry; voting again changes it. Refused unless the Poll is open. */
  vote(pollId: number, rosterEntryId: number, optionId: number): void;
  results<V extends PollViewer>(courseId: number, pollId: number, viewer: V): PollResults<V>;
  /** The console's Polls: this Session's Topic, General and named Topics; oldest first. */
  sessionPolls(sessionId: number): LecturerPoll[];
  /** A Student's Polls tab: open ones (oldest first), then closed ones' results (newest first). */
  studentPolls(courseId: number, rosterEntryId: number): { open: StudentPoll[]; closed: StudentPoll[] };
  /**
   * The Poll that most recently opened (by hand, on schedule, Reopened or Restarted) or had its
   * results shared, and when: the projector shows it until something newer replaces it. Today's
   * only, so each day's class starts with a clear projector.
   */
  lastShown(courseId: number): { pollId: number; at: Date } | null;
  /** The earliest scheduled open or close strictly after `after`, for the next-event timer. */
  nextMoment(after: Date): Date | null;
  /** Publishes poll.changed for every scheduled open or close in (since, until]; changes nothing. */
  announce(since: Date, until: Date): void;
}

interface PollDeps {
  db: Db;
  clock: Clock;
  events: LiveEvents;
  course: CourseModule;
  topics: (courseId: number) => Topic[];
  readTopic: (courseId: number, topicId: number) => Topic;
  /** The Course a Topic belongs to. */
  topicCourse: (topicId: number) => number;
  scheduleChanged: () => void;
  timeZone: string;
}

const MAX_OPTIONS = 6;
const MAX_QUESTION = 200;
const MAX_OPTION = 80;
const MAX_EXPLANATION = 500;
const MIN = 60_000;

type PollRow = typeof pollTable.$inferSelect;
type OptionRow = typeof pollOption.$inferSelect;

const earliest = (...dates: (Date | null)[]) => {
  const set = dates.filter((d): d is Date => d !== null);
  return set.length ? new Date(Math.min(...set.map((d) => d.getTime()))) : null;
};

const opensAtOf = (row: PollRow) => earliest(row.openedAt, row.scheduledOpenAt);

/**
 * When a Poll opens and closes: a manual action wins, because it is always the earlier one. `course`
 * is every Poll of its Course: the first to open after it closes it (one open Poll per Course).
 */
function moments(row: PollRow, course: PollRow[]) {
  const opensAt = opensAtOf(row);
  const supersededAt =
    opensAt &&
    earliest(
      ...course.map((other) => {
        const at = other.id === row.id ? null : opensAtOf(other);
        // One closed by hand before this opened never closes it.
        if (!at || (other.closedAt && other.closedAt <= opensAt)) return null;
        return at > opensAt || (at.getTime() === opensAt.getTime() && other.id > row.id) ? at : null;
      }),
    );
  const closesAt = earliest(
    row.closedAt,
    opensAt && row.closeAfterMinutes !== null ? new Date(opensAt.getTime() + row.closeAfterMinutes * MIN) : null,
    supersededAt,
  );
  return { opensAt, closesAt };
}

function statusAt(row: PollRow, course: PollRow[], now: Date): PollStatus {
  const { opensAt, closesAt } = moments(row, course);
  if (!opensAt || now < opensAt) return row.scheduledOpenAt ? "scheduled" : "draft";
  if (closesAt && now >= closesAt) return "closed";
  return "open";
}

function cleanInput(input: PollInput) {
  const question = input.question.trim();
  const labels = input.options.map((o) => o.trim());
  const options = labels.filter(Boolean);
  const marked = input.correctOption ?? null;
  if (marked !== null && !labels[marked]) {
    throw new DomainError("poll.bad-correct-option", "Mark one of the Poll's answers as correct.");
  }
  // Blank answers are dropped, so the marked one moves up past those before it.
  const correct = marked === null ? null : labels.slice(0, marked).filter(Boolean).length;
  const explanation = (correct !== null && input.explanation?.trim()) || null;
  if (options.length > MAX_OPTIONS) {
    throw new DomainError("poll.too-many-options", `A Poll has at most ${MAX_OPTIONS} answers.`);
  }
  if (question.length > MAX_QUESTION) {
    throw new DomainError("poll.question-too-long", `Keep the question under ${MAX_QUESTION} characters.`);
  }
  if (options.some((o) => o.length > MAX_OPTION)) {
    throw new DomainError("poll.option-too-long", `Keep each answer under ${MAX_OPTION} characters.`);
  }
  if (explanation && explanation.length > MAX_EXPLANATION) {
    throw new DomainError("poll.explanation-too-long", `Keep the explanation under ${MAX_EXPLANATION} characters.`);
  }
  const minutes = input.closeAfterMinutes ?? null;
  if (minutes !== null && (!Number.isInteger(minutes) || minutes < 1 || minutes > 24 * 60)) {
    throw new DomainError("poll.bad-duration", "Close after a whole number of minutes.");
  }
  return { question, options, correct, explanation, minutes, complete: question.length > 0 && options.length >= 2 };
}

const incomplete = () =>
  new DomainError("poll.incomplete", "A Poll needs a question and two answers before it can open.");

const sameAnswers = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

export function createPollOps({
  db,
  clock,
  events,
  course,
  topics,
  readTopic,
  topicCourse,
  scheduleChanged,
  timeZone,
}: PollDeps): PollOps {
  function optionRows(pollIds: number[]): OptionRow[] {
    if (!pollIds.length) return [];
    return db.select().from(pollOption).where(inArray(pollOption.pollId, pollIds)).all();
  }

  function voteRows(pollIds: number[]) {
    if (!pollIds.length) return [];
    return db.select().from(voteTable).where(inArray(voteTable.pollId, pollIds)).all();
  }

  /** The Poll if it is on a Topic of this Course, with its Topic; else NotFoundError. */
  function ownPoll(courseId: number, pollId: number): { row: PollRow; topic: Topic } {
    const row = db.select().from(pollTable).where(eq(pollTable.id, pollId)).get();
    const topic = row && topics(courseId).find((x) => x.id === row.topicId);
    if (!row || !topic) throw new NotFoundError("Poll");
    return { row, topic };
  }

  /** Every Poll on the Course's Topics, for working out which one a later open closed. */
  function courseRows(courseId: number): PollRow[] {
    return pollsOn(topics(courseId)).map((r) => r.row);
  }

  function statusOf(courseId: number, row: PollRow) {
    return statusAt(row, courseRows(courseId), clock.now());
  }

  function views(courseId: number, rows: { row: PollRow; topic: Topic }[], viewer: PollViewer) {
    const siblings = courseRows(courseId);
    const ids = rows.map((r) => r.row.id);
    const options = optionRows(ids).sort((a, b) => a.position - b.position);
    const votes = voteRows(ids);
    const now = clock.now();
    return rows.map(({ row, topic }) => {
      const status = statusAt(row, siblings, now);
      const mine = options.filter((o) => o.pollId === row.id);
      const cast = votes.filter((v) => v.pollId === row.id);
      const count = (optionId: number) => cast.filter((v) => v.optionId === optionId).length;
      const shared = row.resultsSharedAt !== null;
      const reveal = viewer === "lecturer" || shared;
      const base = {
        id: row.id,
        question: row.question,
        status,
        shared,
        correctOptionId: reveal ? (mine.find((o) => o.correct)?.id ?? null) : null,
        explanation: reveal ? row.explanation : null,
      };
      if (viewer === "lecturer") {
        const { opensAt, closesAt } = moments(row, siblings);
        return {
          ...base,
          topicId: topic.id,
          topicName: topic.name,
          complete: row.question.length > 0 && mine.length >= 2,
          opensAt: opensAt?.toISOString() ?? null,
          closesAt: closesAt?.toISOString() ?? null,
          closeAfterMinutes: row.closeAfterMinutes,
          votes: cast.length,
          options: mine.map((o) => ({ id: o.id, label: o.label, votes: count(o.id) })),
          rerunnable: status === "closed" && !base.shared && today(row, topic, siblings),
          createdAt: row.createdAt.toISOString(),
        } satisfies LecturerPoll;
      }
      // Sharing is only possible once closed, so shared alone means the totals are final.
      const closed = base.shared;
      const options2 = mine.map((o) => ({ id: o.id, label: o.label, votes: closed ? count(o.id) : null }));
      if (viewer === "projector") return { ...base, votes: cast.length, options: options2 } satisfies ProjectorPoll;
      return {
        ...base,
        topicName: topic.name,
        myVote: cast.find((v) => v.rosterEntryId === viewer.rosterEntryId)?.optionId ?? null,
        votes: closed ? cast.length : null,
        options: options2,
      } satisfies StudentPoll;
    });
  }

  function view<V extends PollViewer>(courseId: number, pollId: number, viewer: V): PollResults<V> {
    return views(courseId, [ownPoll(courseId, pollId)], viewer)[0] as PollResults<V>;
  }

  /**
   * Runs `open` (which opens a Poll) with any other open Poll of the Course closed now, in one
   * transaction, and tells everyone about the one it closed. Returns it, or null.
   */
  function openingOne(courseId: number, pollId: number | null, open: () => number) {
    const now = clock.now();
    const siblings = courseRows(courseId);
    const before = siblings.filter((r) => r.id !== pollId && statusAt(r, siblings, now) === "open");
    const id = db.transaction(() => {
      const id = open();
      for (const r of before) db.update(pollTable).set({ closedAt: now }).where(eq(pollTable.id, r.id)).run();
      return id;
    });
    const closed = before.find((r) => r.id !== id);
    for (const r of before) changed(courseId, r.id, "all", true);
    return { id, closedPoll: closed ? { id: closed.id, question: closed.question } : null };
  }

  /** The Lecturer's view of a Poll after an action that may have closed another. */
  function change(courseId: number, pollId: number, closedPoll: PollChange["closedPoll"]): PollChange {
    return { ...view(courseId, pollId, "lecturer"), closedPoll };
  }

  /** A Poll of today's Session, or, on General or a named Topic, one opened today. */
  function today(row: PollRow, topic: Topic, siblings: PollRow[]) {
    const date = localDate(clock.now(), timeZone);
    if (topic.kind === "session") return topic.sessionDate === date;
    const { opensAt } = moments(row, siblings);
    return opensAt !== null && localDate(opensAt, timeZone) === date;
  }

  /** Reopen and Restart: a closed, unshared Poll of today's. */
  function rerunnable(courseId: number, pollId: number, verb: "Reopened" | "Restarted") {
    const { row, topic } = ownPoll(courseId, pollId);
    const siblings = courseRows(courseId);
    if (row.resultsSharedAt !== null) {
      throw new DomainError("poll.shared", `Its results are shared, so this Poll can't be ${verb}. Copy it instead.`);
    }
    if (statusAt(row, siblings, clock.now()) !== "closed") {
      throw new DomainError("poll.not-closed", `Only a closed Poll can be ${verb}.`);
    }
    if (!today(row, topic, siblings)) {
      throw new DomainError("poll.not-today", `Only today's Polls can be ${verb}. Copy this one instead.`);
    }
    return row;
  }

  function rerun(courseId: number, pollId: number, clearVotes: boolean): PollChange {
    const now = clock.now();
    const { closedPoll } = openingOne(courseId, pollId, () => {
      if (clearVotes) db.delete(voteTable).where(eq(voteTable.pollId, pollId)).run();
      db.update(pollTable)
        .set({ openedAt: now, closedAt: null, scheduledOpenAt: null })
        .where(eq(pollTable.id, pollId))
        .run();
      return pollId;
    });
    changed(courseId, pollId, "all", true);
    scheduleChanged();
    return change(courseId, pollId, closedPoll);
  }

  /** Open and close are for everyone; the projector hears too, but only ever reads counts. */
  function changed(courseId: number, pollId: number, audience: "all" | "lecturer", projector: boolean) {
    events.publish(courseId, audience, { type: "poll.changed", id: pollId });
    if (projector) events.publish(courseId, "projector", { type: "poll.changed", id: pollId });
  }

  function writableTopic(courseId: number, topicId: number) {
    const topic = readTopic(courseId, topicId);
    if (topic.archived) throw new DomainError("poll.topic-archived", "That Topic is archived.");
    return topic;
  }

  /** Writes the Poll's fields and options; returns its id. */
  function write(courseId: number, input: PollInput, existing?: PollRow): number {
    writableTopic(courseId, input.topicId);
    const clean = cleanInput(input);
    const opens = input.opensAt ?? null;
    if (opens !== null && !clean.complete) throw incomplete();
    const now = clock.now();
    const opensNow = opens === "now" || (opens instanceof Date && opens <= now);
    const fields = {
      topicId: input.topicId,
      question: clean.question,
      explanation: clean.explanation,
      scheduledOpenAt: opens instanceof Date && !opensNow ? opens : null,
      closeAfterMinutes: clean.minutes,
      openedAt: opensNow ? now : null,
    };
    return db.transaction(() => {
      const id = existing
        ? (db.update(pollTable).set(fields).where(eq(pollTable.id, existing.id)).run(), existing.id)
        : db.insert(pollTable).values({ ...fields, createdAt: now }).returning().get().id;
      if (existing) db.delete(pollOption).where(eq(pollOption.pollId, id)).run();
      if (clean.options.length) {
        db.insert(pollOption)
          .values(clean.options.map((label, position) => ({ pollId: id, label, position, correct: position === clean.correct })))
          .run();
      }
      return id;
    });
  }

  /** A draft or scheduled Poll written whole; if that opens it now, the open one closes. */
  function writeWhole(courseId: number, input: PollInput, existing?: PollRow): PollChange {
    const opensNow = input.opensAt === "now" || (input.opensAt instanceof Date && input.opensAt <= clock.now());
    const { id, closedPoll } = opensNow
      ? openingOne(courseId, existing?.id ?? null, () => write(courseId, input, existing))
      : { id: write(courseId, input, existing), closedPoll: null };
    const { row } = ownPoll(courseId, id);
    const open = statusOf(courseId, row) === "open";
    changed(courseId, id, open ? "all" : "lecturer", open);
    scheduleChanged();
    return change(courseId, id, closedPoll);
  }

  /** An open or closed Poll: question and answers only; new answers clear the Votes. */
  function editOpened(courseId: number, row: PollRow, input: PollInput, clearVotes: boolean): PollChange {
    if (input.topicId !== row.topicId) {
      throw new DomainError("poll.topic-locked", "A Poll that has opened stays on its Topic. Copy it to ask about another.");
    }
    const clean = cleanInput(input);
    if (!clean.complete) throw incomplete();
    const before = optionRows([row.id]).sort((a, b) => a.position - b.position);
    const answersChange = !sameAnswers(
      before.map((o) => o.label),
      clean.options,
    );
    const votes = voteRows([row.id]).length;
    if (answersChange && votes > 0 && !clearVotes) {
      throw new DomainError("poll.clears-votes", `This clears ${votes} Vote${votes === 1 ? "" : "s"}.`);
    }
    db.transaction(() => {
      db.update(pollTable)
        .set({ question: clean.question, explanation: clean.explanation })
        .where(eq(pollTable.id, row.id))
        .run();
      if (answersChange) {
        db.delete(voteTable).where(eq(voteTable.pollId, row.id)).run();
        db.delete(pollOption).where(eq(pollOption.pollId, row.id)).run();
        db.insert(pollOption)
          .values(clean.options.map((label, position) => ({ pollId: row.id, label, position, correct: position === clean.correct })))
          .run();
      } else {
        for (const [i, o] of before.entries()) {
          db.update(pollOption).set({ correct: i === clean.correct }).where(eq(pollOption.id, o.id)).run();
        }
      }
    });
    changed(courseId, row.id, "all", true);
    return change(courseId, row.id, null);
  }

  return {
    createPoll(courseId, input) {
      return writeWhole(courseId, input);
    },

    updatePoll(courseId, pollId, input, options = {}) {
      const { row } = ownPoll(courseId, pollId);
      if (row.resultsSharedAt !== null) {
        throw new DomainError("poll.shared", "Its results are shared, so this Poll can't be edited. Copy it instead.");
      }
      const status = statusOf(courseId, row);
      if (status === "draft" || status === "scheduled") return writeWhole(courseId, input, row);
      return editOpened(courseId, row, input, options.clearVotes === true);
    },

    openPoll(courseId, pollId) {
      const { row } = ownPoll(courseId, pollId);
      const status = statusOf(courseId, row);
      if (status === "open") return change(courseId, pollId, null);
      if (status === "closed") {
        throw new DomainError("poll.closed", "That Poll has closed. Reopen or Restart it, or copy it.");
      }
      if (!view(courseId, pollId, "lecturer").complete) throw incomplete();
      const { closedPoll } = openingOne(courseId, pollId, () => {
        db.update(pollTable).set({ openedAt: clock.now() }).where(eq(pollTable.id, pollId)).run();
        return pollId;
      });
      changed(courseId, pollId, "all", true);
      scheduleChanged();
      return change(courseId, pollId, closedPoll);
    },

    reopenPoll(courseId, pollId) {
      rerunnable(courseId, pollId, "Reopened");
      return rerun(courseId, pollId, false);
    },

    restartPoll(courseId, pollId) {
      rerunnable(courseId, pollId, "Restarted");
      return rerun(courseId, pollId, true);
    },

    closePoll(courseId, pollId) {
      const { row } = ownPoll(courseId, pollId);
      if (statusOf(courseId, row) !== "open") throw new DomainError("poll.not-open", "That Poll isn't open.");
      db.update(pollTable).set({ closedAt: clock.now() }).where(eq(pollTable.id, pollId)).run();
      changed(courseId, pollId, "all", true);
      scheduleChanged();
      return view(courseId, pollId, "lecturer");
    },

    shareResults(courseId, pollId) {
      const { row } = ownPoll(courseId, pollId);
      if (row.resultsSharedAt !== null) return view(courseId, pollId, "lecturer");
      if (statusOf(courseId, row) !== "closed") {
        throw new DomainError("poll.not-closed", "Close the Poll before sharing its results.");
      }
      db.update(pollTable).set({ resultsSharedAt: clock.now() }).where(eq(pollTable.id, pollId)).run();
      changed(courseId, pollId, "all", true);
      return view(courseId, pollId, "lecturer");
    },

    copyPoll(courseId, pollId) {
      const source = view(courseId, pollId, "lecturer");
      const topicId = readTopic(courseId, source.topicId).archived ? undefined : source.topicId;
      if (topicId === undefined) throw new DomainError("poll.topic-archived", "That Poll's Topic is archived.");
      const correct = source.options.findIndex((o) => o.id === source.correctOptionId);
      return writeWhole(courseId, {
        topicId,
        question: source.question,
        options: source.options.map((o) => o.label),
        correctOption: correct === -1 ? null : correct,
        explanation: source.explanation,
      });
    },

    vote(pollId, rosterEntryId, optionId) {
      const row = db.select().from(pollTable).where(eq(pollTable.id, pollId)).get();
      if (!row) throw new NotFoundError("Poll");
      const courseId = topicCourse(row.topicId);
      if (!course.listRoster(courseId).some((e) => e.id === rosterEntryId)) throw new NotFoundError("Roster entry");
      if (statusOf(courseId, row) !== "open") throw new DomainError("vote.not-open", "This Poll has closed.");
      const option = db
        .select()
        .from(pollOption)
        .where(and(eq(pollOption.id, optionId), eq(pollOption.pollId, pollId)))
        .get();
      if (!option) throw new DomainError("vote.bad-option", "That answer isn't on this Poll.");
      const at = clock.now();
      db.insert(voteTable)
        .values({ pollId, rosterEntryId, optionId, at })
        .onConflictDoUpdate({ target: [voteTable.pollId, voteTable.rosterEntryId], set: { optionId, at } })
        .run();
      changed(courseId, pollId, "lecturer", true);
    },

    results: view,

    sessionPolls(sessionId) {
      const { courseId } = course.readSession(sessionId);
      const scope = topics(courseId).filter((x) => x.kind !== "session" || x.sessionId === sessionId);
      return views(courseId, pollsOn(scope), "lecturer") as LecturerPoll[];
    },

    studentPolls(courseId, rosterEntryId) {
      const rows = pollsOn(topics(courseId));
      const all = views(courseId, rows, { rosterEntryId }) as StudentPoll[];
      const siblings = rows.map((r) => r.row);
      const closedAt = new Map(rows.map(({ row }) => [row.id, moments(row, siblings).closesAt?.getTime() ?? 0]));
      return {
        open: all.filter((p) => p.status === "open"),
        closed: all
          .filter((p) => p.status === "closed")
          .sort((a, b) => closedAt.get(b.id)! - closedAt.get(a.id)! || b.id - a.id),
      };
    },

    lastShown(courseId) {
      const now = clock.now();
      const today = localDate(now, timeZone);
      const rows = courseRows(courseId);
      let last: { pollId: number; at: Date } | null = null;
      for (const row of rows) {
        const { opensAt } = moments(row, rows);
        for (const at of [opensAt, row.resultsSharedAt]) {
          if (!at || at > now || localDate(at, timeZone) !== today) continue;
          if (!last || at > last.at || (at.getTime() === last.at.getTime() && row.id > last.pollId)) last = { pollId: row.id, at };
        }
      }
      return last;
    },

    nextMoment(after) {
      const future = scheduledMoments()
        .flatMap((m) => m.at)
        .filter((d): d is Date => d !== null && d > after);
      return earliest(...future);
    },

    announce(since, until) {
      for (const { courseId, row, at } of scheduledMoments()) {
        if (at.some((d) => d !== null && d > since && d <= until)) changed(courseId, row.id, "all", true);
      }
    },
  };

  /**
   * Each Poll not closed by hand, with its opens and closes still to happen by schedule: its own
   * time or timer, or a scheduled open of another Poll that closes it.
   */
  function scheduledMoments() {
    const all = db
      .select({ row: pollTable, courseId: topicTable.courseId })
      .from(pollTable)
      .innerJoin(topicTable, eq(topicTable.id, pollTable.topicId))
      .all();
    const byCourse = new Map<number, PollRow[]>();
    for (const { row, courseId } of all) byCourse.set(courseId, [...(byCourse.get(courseId) ?? []), row]);
    return [...byCourse].flatMap(([courseId, rows]) =>
      rows
        .filter((row) => row.closedAt === null)
        .map((row) => {
          const { opensAt, closesAt } = moments(row, rows);
          return { courseId, row, at: [row.openedAt ? null : opensAt, closesAt] };
        }),
    );
  }

  function pollsOn(scope: Topic[]): { row: PollRow; topic: Topic }[] {
    const byId = new Map(scope.map((x) => [x.id, x]));
    if (!byId.size) return [];
    return db
      .select()
      .from(pollTable)
      .where(inArray(pollTable.topicId, [...byId.keys()]))
      .all()
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id)
      .map((row) => ({ row, topic: byId.get(row.topicId)! }));
  }
}
