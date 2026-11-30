import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, isNotNull } from "drizzle-orm";
import { localDate, localInstant, type Clock } from "../clock";
import type { Db } from "../db";
import { DomainError, NotFoundError } from "../errors";
import type { LiveEvents } from "../live-events";
import { readRosterCsv } from "./roster-csv";
import { course, lecturer, rosterEntry, session } from "./schema";

export interface Lecturer {
  id: number;
  name: string;
  /** The Lecturer ID: asked for at sign-in and never shown after it. Null only before the first start sets it. */
  idNumber: string | null;
}

export interface Course {
  id: number;
  name: string;
  translationLanguages: string[];
  createdAt: string;
}

export interface RosterEntry {
  id: number;
  courseId: number;
  studentId: string;
  name: string;
  claimed: boolean;
  claimedAt: string | null;
}

/** A Student resolved from their device token: their Roster entry and its Course. */
export interface Viewer {
  course: Course;
  rosterEntry: RosterEntry;
}

export interface RosterImportReport {
  added: number;
  alreadyOnRoster: number;
  problems: { line: number; reason: string; raw: string }[];
}

export interface Session {
  id: number;
  courseId: number;
  /** YYYY-MM-DD, and HH:MM wall-clock times, in the app's time zone. */
  date: string;
  start: string;
  end: string;
  qrCode: string;
  /** What the Projector window shows under any Poll while this is the Course's projected Session; null until set. */
  projectorMode: ProjectorMode | null;
  /** The Poll shown on top of projectorMode, else null. */
  projectedPollId: number | null;
}

export interface SessionInput {
  date: string;
  start: string;
  end: string;
}

/**
 * "qr" shows the QR code, Session and checked-in count; "blank" nothing. A projected Poll sits on top:
 * full screen over Blank, with a small QR and count in the corner over QR.
 */
export const PROJECTOR_MODES = ["qr", "blank"] as const;
export type ProjectorMode = (typeof PROJECTOR_MODES)[number];

export interface SessionChanges extends Partial<SessionInput> {
  projectorMode?: ProjectorMode;
  /**
   * A Poll to show on top (null takes it off). Showing one switches the mode to Blank unless a mode
   * is given too. Course stores the id; checking the Poll is the caller's (Feedback owns Polls).
   */
  projectedPollId?: number | null;
}

/**
 * What a Course's Projector window shows: the Session whose projector mode was set most recently,
 * in that mode; Blank (with no Session) when none has been set.
 */
export type Projection =
  | { mode: ProjectorMode; session: Session; pollId: number | null }
  | { mode: "blank"; session: null; pollId: null };

export interface CourseModule {
  /** The one Lecturer (real accounts are v2). Creates the row on first start. */
  ensureLecturer(name: string): Lecturer;
  readLecturer(lecturerId: number): Lecturer;
  /** Sets the Lecturer ID the Lecturer signs in with. */
  setLecturerIdNumber(lecturerId: number, idNumber: string): Lecturer;

  createCourse(lecturerId: number, name: string): Course;
  listCourses(lecturerId: number): Course[];
  /** The Course, if it is this Lecturer's; NotFoundError otherwise. */
  readCourse(lecturerId: number, courseId: number): Course;
  /** A Course's id and name, for a Student's QR page before they have claimed. */
  courseSummary(courseId: number): { id: number; name: string };
  /** The Course's extra languages for Session summary translations, in the Lecturer's order. */
  translationLanguages(courseId: number): string[];
  updateCourse(courseId: number, changes: { name?: string; translationLanguages?: string[] }): Course;
  /**
   * Deletes the Course with its Roster (and so its Claims) and Sessions. The other modules
   * delete their own data for it first (the demo seed's --replace).
   */
  deleteCourse(courseId: number): void;

  importRoster(courseId: number, csv: string): RosterImportReport;
  addRosterEntry(courseId: number, studentId: string, name: string): RosterEntry;
  /** The entry with this student ID on the Course's Roster, or null (the "You are <name>?" step). */
  findRosterEntry(courseId: number, studentId: string): RosterEntry | null;
  listRoster(courseId: number): RosterEntry[];
  /**
   * Binds this device to the Roster entry with this student ID (ADR 0002). First claim wins;
   * one device per Student and one Student per device. Only the token's hash is stored.
   */
  claim(courseId: number, studentId: string, deviceToken: string): RosterEntry;
  /**
   * The Student this device token is bound to, in the given Course, or else in the Course it
   * claimed most recently (a Course switcher is v2). Null for a missing, unknown or reset token.
   */
  whoIs(deviceToken: string | undefined, courseId?: number): Viewer | null;
  /** Releases a Claim at once. Never touches attendance. */
  resetClaim(courseId: number, rosterEntryId: number): RosterEntry;
  /** Corrects a Student's name and/or student ID; their Claim and everything recorded stay. */
  updateRosterEntry(courseId: number, rosterEntryId: number, changes: { studentId?: string; name?: string }): RosterEntry;
  /**
   * Removes the Roster entry and its Claim. The other modules delete what they recorded
   * against it first (`deleteStudentData`), as the Lecturer's delete route does.
   */
  deleteRosterEntry(courseId: number, rosterEntryId: number): void;

  createSession(courseId: number, input: SessionInput): Session;
  /** By id, or by the code in its QR link. */
  readSession(idOrQrCode: number | string): Session;
  /** Changes the times and/or the projector mode; setting the mode makes this the projected Session. */
  updateSession(sessionId: number, changes: SessionChanges): Session;
  deleteSession(sessionId: number): void;
  listSessions(courseId: number): Session[];
  /** The first Session, by date and start, that hasn't ended yet (one under way counts), or null. */
  nextSession(courseId: number): Session | null;
  /** The secret in the Course's Projector window link, /p/<secret>. */
  projectorSecret(courseId: number): string;
  /** The Course whose current projector link has this secret, or null (an old link resolves nothing). */
  projectorCourse(secret: string): Course | null;
  /** Replaces the Course's projector link; the old one stops working at once. Returns the new secret. */
  newProjectorLink(courseId: number): string;
  projection(courseId: number): Projection;

  /** Today's date in the app's time zone, from the Clock. */
  today(): string;
}

export interface CourseDeps {
  db: Db;
  clock: Clock;
  events: LiveEvents;
  timeZone: string;
}

const MAX_NAME = 100;
const MAX_ID_NUMBER = 30;
const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function courseName(raw: string): string {
  const name = raw.trim();
  if (!name) throw new DomainError("course.name-required", "A Course needs a name.");
  if (name.length > MAX_NAME) {
    throw new DomainError("course.name-too-long", `Keep the name under ${MAX_NAME} characters.`);
  }
  return name;
}

function languages(raw: string[]): string[] {
  const codes = [...new Set(raw.map((c) => c.trim()).filter(Boolean))];
  const bad = codes.find((c) => !LANGUAGE.test(c));
  if (bad) throw new DomainError("course.bad-language", `"${bad}" isn't a language code like ar or ru.`);
  if (codes.length > 10) throw new DomainError("course.too-many-languages", "Choose at most 10 languages.");
  return codes;
}

function rosterStudentId(raw: string): string {
  const studentId = raw.trim();
  if (!studentId) throw new DomainError("roster.student-id-required", "Enter the student ID.");
  return studentId;
}

function rosterName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) throw new DomainError("roster.name-required", "Enter the Student's name.");
  return name;
}

/** Only this hash of a device token is ever stored (ADR 0002). */
function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function sessionTimes(input: SessionInput): SessionInput {
  const { date, start, end } = input;
  if (!DATE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
    throw new DomainError("session.bad-date", "Choose a date for the Session.");
  }
  if (!TIME.test(start) || !TIME.test(end)) {
    throw new DomainError("session.bad-time", "Choose a start and end time.");
  }
  if (end <= start) throw new DomainError("session.end-before-start", "The Session must end after it starts.");
  return { date, start, end };
}

export function createCourseModule({ db, clock, events, timeZone }: CourseDeps): CourseModule {
  const toCourse = (row: typeof course.$inferSelect): Course => ({
    id: row.id,
    name: row.name,
    translationLanguages: JSON.parse(row.translationLanguages) as string[],
    createdAt: row.createdAt.toISOString(),
  });
  const toEntry = (row: typeof rosterEntry.$inferSelect): RosterEntry => ({
    id: row.id,
    courseId: row.courseId,
    studentId: row.studentId,
    name: row.name,
    claimed: row.deviceTokenHash !== null,
    claimedAt: row.claimedAt?.toISOString() ?? null,
  });
  const toSession = (row: typeof session.$inferSelect): Session => ({
    id: row.id,
    courseId: row.courseId,
    date: row.date,
    start: row.start,
    end: row.end,
    qrCode: row.qrCode,
    // "poll" is the old Poll mode, which only ever showed the Poll over nothing.
    projectorMode: row.projectorMode === "poll" ? "blank" : row.projectorMode,
    projectedPollId: row.projectedPollId,
  });

  const listSessions = (courseId: number) =>
    db
      .select()
      .from(session)
      .where(eq(session.courseId, courseId))
      .orderBy(asc(session.date), asc(session.start))
      .all()
      .map(toSession);

  const courseChanged = (id: number) => events.publish(null, "lecturer", { type: "course.changed", id });
  const rosterChanged = (courseId: number) =>
    events.publish(courseId, "lecturer", { type: "roster.changed", id: courseId });
  const sessionChanged = (s: { id: number; courseId: number }) =>
    events.publish(s.courseId, "all", { type: "session.changed", id: s.id });
  /** The Projector window hears only this (and the count); the Lecturer hears it for the console's projector control. */
  const projectorChanged = (courseId: number) => {
    events.publish(courseId, "projector", { type: "projector.changed", id: courseId });
    events.publish(courseId, "lecturer", { type: "projector.changed", id: courseId });
  };

  function courseRow(courseId: number) {
    const row = db.select().from(course).where(eq(course.id, courseId)).get();
    if (!row) throw new NotFoundError("Course");
    return row;
  }
  function sessionRow(sessionId: number) {
    const row = db.select().from(session).where(eq(session.id, sessionId)).get();
    if (!row) throw new NotFoundError("Session");
    return row;
  }
  function entryRow(courseId: number, studentId: string) {
    return db
      .select()
      .from(rosterEntry)
      .where(and(eq(rosterEntry.courseId, courseId), eq(rosterEntry.studentId, studentId)))
      .get();
  }
  function ownEntryRow(courseId: number, rosterEntryId: number) {
    const row = db
      .select()
      .from(rosterEntry)
      .where(and(eq(rosterEntry.id, rosterEntryId), eq(rosterEntry.courseId, courseId)))
      .get();
    if (!row) throw new NotFoundError("Roster entry");
    return row;
  }
  const newSecret = () => randomBytes(16).toString("base64url");
  function newQrCode(): string {
    for (;;) {
      const code = randomBytes(8).toString("base64url");
      if (!db.select({ id: session.id }).from(session).where(eq(session.qrCode, code)).get()) return code;
    }
  }

  return {
    ensureLecturer(name) {
      const existing = db.select().from(lecturer).limit(1).get();
      if (existing) {
        if (existing.name !== name) {
          db.update(lecturer).set({ name }).where(eq(lecturer.id, existing.id)).run();
        }
        return { ...existing, name };
      }
      return db.insert(lecturer).values({ name }).returning().get();
    },

    readLecturer(lecturerId) {
      const row = db.select().from(lecturer).where(eq(lecturer.id, lecturerId)).get();
      if (!row) throw new NotFoundError("Lecturer");
      return row;
    },

    setLecturerIdNumber(lecturerId, raw) {
      const idNumber = raw.trim();
      if (!idNumber) throw new DomainError("lecturer.id-number-required", "The Lecturer needs a Lecturer ID.");
      if (idNumber.length > MAX_ID_NUMBER) {
        throw new DomainError("lecturer.id-number-too-long", `Keep the Lecturer ID under ${MAX_ID_NUMBER} characters.`);
      }
      const row = db.update(lecturer).set({ idNumber }).where(eq(lecturer.id, lecturerId)).returning().get();
      if (!row) throw new NotFoundError("Lecturer");
      return row;
    },

    createCourse(lecturerId, rawName) {
      const row = db
        .insert(course)
        .values({ lecturerId, name: courseName(rawName), projectorSecret: newSecret(), createdAt: clock.now() })
        .returning()
        .get();
      courseChanged(row.id);
      return toCourse(row);
    },

    listCourses(lecturerId) {
      return db
        .select()
        .from(course)
        .where(eq(course.lecturerId, lecturerId))
        .orderBy(asc(course.name))
        .all()
        .map(toCourse);
    },

    readCourse(lecturerId, courseId) {
      const row = courseRow(courseId);
      if (row.lecturerId !== lecturerId) throw new NotFoundError("Course");
      return toCourse(row);
    },

    courseSummary(courseId) {
      const { id, name } = courseRow(courseId);
      return { id, name };
    },

    translationLanguages(courseId) {
      return toCourse(courseRow(courseId)).translationLanguages;
    },

    updateCourse(courseId, changes) {
      courseRow(courseId);
      const set: Partial<typeof course.$inferInsert> = {};
      if (changes.name !== undefined) set.name = courseName(changes.name);
      if (changes.translationLanguages !== undefined) {
        set.translationLanguages = JSON.stringify(languages(changes.translationLanguages));
      }
      const row = db.update(course).set(set).where(eq(course.id, courseId)).returning().get()!;
      courseChanged(courseId);
      return toCourse(row);
    },

    deleteCourse(courseId) {
      courseRow(courseId);
      // Roster entries and Sessions go with it (on delete cascade).
      db.delete(course).where(eq(course.id, courseId)).run();
      courseChanged(courseId);
    },

    importRoster(courseId, csv) {
      courseRow(courseId);
      const report: RosterImportReport = { added: 0, alreadyOnRoster: 0, problems: [] };
      const seen = new Set<string>();
      db.transaction((tx) => {
        for (const row of readRosterCsv(csv)) {
          if (!row.ok) {
            report.problems.push({ line: row.line, reason: row.reason, raw: row.raw });
            continue;
          }
          if (seen.has(row.studentId)) {
            report.problems.push({
              line: row.line,
              reason: `Student ID ${row.studentId} appears twice in this file.`,
              raw: `${row.name}, ${row.studentId}`,
            });
            continue;
          }
          seen.add(row.studentId);
          if (entryRow(courseId, row.studentId)) {
            report.alreadyOnRoster++;
            continue;
          }
          tx.insert(rosterEntry).values({ courseId, studentId: row.studentId, name: row.name }).run();
          report.added++;
        }
      });
      if (report.added > 0) rosterChanged(courseId);
      return report;
    },

    addRosterEntry(courseId, rawStudentId, rawName) {
      courseRow(courseId);
      const studentId = rosterStudentId(rawStudentId);
      const name = rosterName(rawName);
      if (entryRow(courseId, studentId)) {
        throw new DomainError("roster.duplicate", `Student ID ${studentId} is already on the Roster.`);
      }
      const row = db.insert(rosterEntry).values({ courseId, studentId, name }).returning().get();
      rosterChanged(courseId);
      return toEntry(row);
    },

    findRosterEntry(courseId, studentId) {
      const row = entryRow(courseId, studentId.trim());
      return row ? toEntry(row) : null;
    },

    listRoster(courseId) {
      return db
        .select()
        .from(rosterEntry)
        .where(eq(rosterEntry.courseId, courseId))
        .orderBy(asc(rosterEntry.name))
        .all()
        .map(toEntry);
    },

    claim(courseId, rawStudentId, deviceToken) {
      courseRow(courseId);
      const entry = entryRow(courseId, rawStudentId.trim());
      if (!entry) {
        throw new DomainError("claim.unknown-student", "That student ID isn't on this Course's Roster.");
      }
      const hash = tokenHash(deviceToken);
      if (entry.deviceTokenHash === hash) return toEntry(entry);
      if (entry.deviceTokenHash !== null) {
        throw new DomainError("claim.already-claimed", "Already claimed — ask your Lecturer.");
      }
      const boundHere = db
        .select({ id: rosterEntry.id })
        .from(rosterEntry)
        .where(and(eq(rosterEntry.courseId, courseId), eq(rosterEntry.deviceTokenHash, hash)))
        .get();
      if (boundHere) {
        throw new DomainError(
          "claim.device-already-bound",
          "This phone is already set up for another Student on this Course — ask your Lecturer.",
        );
      }
      const row = db
        .update(rosterEntry)
        .set({ deviceTokenHash: hash, claimedAt: clock.now() })
        .where(eq(rosterEntry.id, entry.id))
        .returning()
        .get()!;
      rosterChanged(courseId);
      return toEntry(row);
    },

    whoIs(deviceToken, courseId) {
      if (!deviceToken) return null;
      const bound = eq(rosterEntry.deviceTokenHash, tokenHash(deviceToken));
      const row = db
        .select()
        .from(rosterEntry)
        .where(courseId === undefined ? bound : and(bound, eq(rosterEntry.courseId, courseId)))
        .orderBy(desc(rosterEntry.claimedAt), desc(rosterEntry.id))
        .limit(1)
        .get();
      if (!row) return null;
      return { course: toCourse(courseRow(row.courseId)), rosterEntry: toEntry(row) };
    },

    resetClaim(courseId, rosterEntryId) {
      const row = db
        .update(rosterEntry)
        .set({ deviceTokenHash: null, claimedAt: null })
        .where(and(eq(rosterEntry.id, rosterEntryId), eq(rosterEntry.courseId, courseId)))
        .returning()
        .get();
      if (!row) throw new NotFoundError("Roster entry");
      rosterChanged(courseId);
      return toEntry(row);
    },

    updateRosterEntry(courseId, rosterEntryId, changes) {
      const current = ownEntryRow(courseId, rosterEntryId);
      const set: Partial<typeof rosterEntry.$inferInsert> = {};
      if (changes.name !== undefined) set.name = rosterName(changes.name);
      if (changes.studentId !== undefined) {
        const studentId = rosterStudentId(changes.studentId);
        const holder = entryRow(courseId, studentId);
        if (holder && holder.id !== current.id) {
          throw new DomainError("roster.duplicate", `Student ID ${studentId} is already on the Roster.`);
        }
        set.studentId = studentId;
      }
      if (!Object.keys(set).length) return toEntry(current);
      const row = db.update(rosterEntry).set(set).where(eq(rosterEntry.id, current.id)).returning().get()!;
      rosterChanged(courseId);
      return toEntry(row);
    },

    deleteRosterEntry(courseId, rosterEntryId) {
      const current = ownEntryRow(courseId, rosterEntryId);
      db.delete(rosterEntry).where(eq(rosterEntry.id, current.id)).run();
      rosterChanged(courseId);
    },

    createSession(courseId, input) {
      courseRow(courseId);
      const row = db
        .insert(session)
        .values({ courseId, ...sessionTimes(input), qrCode: newQrCode() })
        .returning()
        .get();
      sessionChanged(row);
      return toSession(row);
    },

    readSession(idOrQrCode) {
      const row =
        typeof idOrQrCode === "number"
          ? db.select().from(session).where(eq(session.id, idOrQrCode)).get()
          : db.select().from(session).where(eq(session.qrCode, idOrQrCode)).get();
      if (!row) throw new NotFoundError("Session");
      return toSession(row);
    },

    updateSession(sessionId, changes) {
      const current = sessionRow(sessionId);
      const { projectorMode } = changes;
      if (projectorMode !== undefined && !(PROJECTOR_MODES as readonly string[]).includes(projectorMode)) {
        throw new DomainError("session.bad-projector-mode", "Choose QR + count or Blank.");
      }
      const { projectedPollId } = changes;
      const projectorTouched = projectorMode !== undefined || projectedPollId !== undefined;
      const retimed = changes.date !== undefined || changes.start !== undefined || changes.end !== undefined;
      const set: Partial<typeof session.$inferInsert> = sessionTimes({
        date: changes.date ?? current.date,
        start: changes.start ?? current.start,
        end: changes.end ?? current.end,
      });
      if (projectorTouched) {
        const showing = typeof projectedPollId === "number";
        const mode = projectorMode ?? (showing ? "blank" : (toSession(current).projectorMode ?? "blank"));
        Object.assign(set, { projectorMode: mode, projectorSetAt: clock.now() });
        if (projectedPollId !== undefined) set.projectedPollId = projectedPollId;
      }
      const row = db.update(session).set(set).where(eq(session.id, sessionId)).returning().get()!;
      if (retimed || !projectorTouched) sessionChanged(row);
      if (projectorTouched) projectorChanged(row.courseId);
      return toSession(row);
    },

    deleteSession(sessionId) {
      const row = sessionRow(sessionId);
      db.delete(session).where(eq(session.id, sessionId)).run();
      sessionChanged(row);
      if (row.projectorMode !== null) projectorChanged(row.courseId);
    },

    listSessions,

    nextSession(courseId) {
      const now = clock.now().getTime();
      return listSessions(courseId).find((s) => localInstant(s.date, s.end, timeZone).getTime() > now) ?? null;
    },

    projectorSecret(courseId) {
      const row = courseRow(courseId);
      if (row.projectorSecret) return row.projectorSecret;
      const secret = newSecret();
      db.update(course).set({ projectorSecret: secret }).where(eq(course.id, courseId)).run();
      return secret;
    },

    projectorCourse(secret) {
      if (!secret) return null;
      const row = db.select().from(course).where(eq(course.projectorSecret, secret)).get();
      return row ? toCourse(row) : null;
    },

    newProjectorLink(courseId) {
      courseRow(courseId);
      const secret = newSecret();
      db.update(course).set({ projectorSecret: secret }).where(eq(course.id, courseId)).run();
      // A window still open on the old link refetches, finds it refused, and says so.
      projectorChanged(courseId);
      return secret;
    },

    projection(courseId) {
      const row = db
        .select()
        .from(session)
        .where(and(eq(session.courseId, courseId), isNotNull(session.projectorSetAt)))
        .orderBy(desc(session.projectorSetAt), desc(session.id))
        .limit(1)
        .get();
      if (!row) return { mode: "blank", session: null, pollId: null };
      const projected = toSession(row);
      return { mode: projected.projectorMode ?? "blank", session: projected, pollId: projected.projectedPollId };
    },

    today() {
      return localDate(clock.now(), timeZone);
    },
  };
}
