import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq } from "drizzle-orm";
import { localDate, localInstant, type Clock } from "../clock";
import type { Db } from "../db";
import { DomainError, NotFoundError } from "../errors";
import type { LiveEvents } from "../live-events";
import { readRosterCsv } from "./roster-csv";
import { readRosterNames } from "./roster-names";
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
  /** For a class with no phones: only the Roster and Assignments are used. */
  homeworkOnly: boolean;
  createdAt: string;
}

export interface RosterEntry {
  id: number;
  courseId: number;
  /** "" when they have none (ADR 0004); they can't claim until they're given one. */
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
}

export interface SessionInput {
  date: string;
  start: string;
  end: string;
}

export type SessionChanges = Partial<SessionInput>;

export interface CourseModule {
  /** The first Lecturer, set in the server's config, who is the admin. Creates the row on first start. */
  ensureLecturer(name: string): Lecturer;
  readLecturer(lecturerId: number): Lecturer;
  listLecturers(): Lecturer[];
  /** The Lecturer who signs in with this Lecturer ID, or null. */
  findLecturer(idNumber: string): Lecturer | null;
  /** Adds a Lecturer; no two have the same Lecturer ID. The Accounts module gives them a way to sign in. */
  addLecturer(name: string, idNumber: string): Lecturer;
  /** Refused while they still have Courses: the other modules delete those first. */
  deleteLecturer(lecturerId: number): void;
  /** Whose Course it is. */
  lecturerOf(courseId: number): number;
  /** Sets the Lecturer ID the Lecturer signs in with. */
  setLecturerIdNumber(lecturerId: number, idNumber: string): Lecturer;

  createCourse(lecturerId: number, name: string, options?: { homeworkOnly?: boolean }): Course;
  listCourses(lecturerId: number): Course[];
  /** The Course, if it is this Lecturer's; NotFoundError otherwise. */
  readCourse(lecturerId: number, courseId: number): Course;
  /** A Course's id and name, for a Student's QR page before they have claimed. */
  courseSummary(courseId: number): { id: number; name: string };
  /** The Course's extra languages for Session summary translations, in the Lecturer's order. */
  translationLanguages(courseId: number): string[];
  /** Whether this is a Homework only Course. */
  homeworkOnly(courseId: number): boolean;
  /** Turning Homework only on or off deletes nothing: Claims, Sessions and the rest come back with it off. */
  updateCourse(
    courseId: number,
    changes: { name?: string; translationLanguages?: string[]; homeworkOnly?: boolean },
  ): Course;
  /**
   * Deletes the Course with its Roster (and so its Claims) and Sessions. The other modules
   * delete their own data for it first (the demo seed's --replace).
   */
  deleteCourse(courseId: number): void;

  /**
   * Adds the Students in a CSV of names and student IDs. In a Homework only Course it's a list of
   * names, one a line, and the student ID is optional; a name already there isn't added again.
   */
  importRoster(courseId: number, csv: string): RosterImportReport;
  /** The student ID may be "" in a Homework only Course; the name must then tell them apart. */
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
   * claimed most recently (a Course switcher is v2). Null for a missing, unknown or reset token,
   * and in a Homework only Course, whose Claims wait until that is turned off.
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
  /** Changes the Session's date and times. */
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

/** Marks a stand-in for a missing student ID. Nobody can type one in as their own. */
const NO_ID = "no-id:";
const standIn = () => NO_ID + randomBytes(12).toString("base64url");

function rosterStudentId(raw: string): string {
  const studentId = raw.trim();
  if (!studentId) throw new DomainError("roster.student-id-required", "Enter the student ID.");
  if (studentId.startsWith(NO_ID)) throw new DomainError("roster.bad-student-id", "That isn't a student ID.");
  return studentId;
}

/** Names match whatever their case and spacing. */
const sameName = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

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
    homeworkOnly: row.homeworkOnly,
    createdAt: row.createdAt.toISOString(),
  });
  const toEntry = (row: typeof rosterEntry.$inferSelect): RosterEntry => ({
    id: row.id,
    courseId: row.courseId,
    studentId: row.studentId.startsWith(NO_ID) ? "" : row.studentId,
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
  });

  const listSessions = (courseId: number) =>
    db
      .select()
      .from(session)
      .where(eq(session.courseId, courseId))
      .orderBy(asc(session.date), asc(session.start))
      .all()
      .map(toSession);

  const courseChanged = ({ id, lecturerId }: { id: number; lecturerId: number }) =>
    events.publish({ lecturerId }, "lecturer", { type: "course.changed", id });
  const rosterChanged = (courseId: number) =>
    events.publish(courseId, "lecturer", { type: "roster.changed", id: courseId });
  const sessionChanged = (s: { id: number; courseId: number }) =>
    events.publish(s.courseId, "all", { type: "session.changed", id: s.id });
  /** A window still open on the old link refetches, finds it refused, and says so; the Lecturer's screens hear too. */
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
  /** Refuses a name that's already on the Roster, for a Student with no student ID to tell them apart. */
  function requireNewName(courseId: number, name: string, exceptId?: number) {
    const taken = db
      .select()
      .from(rosterEntry)
      .where(eq(rosterEntry.courseId, courseId))
      .all()
      .some((e) => e.id !== exceptId && sameName(e.name, name));
    if (taken) {
      throw new DomainError(
        "roster.duplicate-name",
        `${name} is already on the Roster. Add something to tell them apart, such as a middle initial.`,
      );
    }
  }
  /** The entry with this real student ID; a stand-in never matches. */
  function entryRow(courseId: number, studentId: string) {
    if (studentId.startsWith(NO_ID)) return undefined;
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
  /** A Lecturer ID nobody else signs in with. */
  function newIdNumber(raw: string, lecturerId?: number): string {
    const idNumber = raw.trim();
    if (!idNumber) throw new DomainError("lecturer.id-number-required", "The Lecturer needs a Lecturer ID.");
    if (idNumber.length > MAX_ID_NUMBER) {
      throw new DomainError("lecturer.id-number-too-long", `Keep the Lecturer ID under ${MAX_ID_NUMBER} characters.`);
    }
    const holder = db.select().from(lecturer).where(eq(lecturer.idNumber, idNumber)).get();
    if (holder && holder.id !== lecturerId) {
      throw new DomainError("lecturer.id-number-taken", "Another Lecturer has that Lecturer ID.");
    }
    return idNumber;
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
      const existing = db.select().from(lecturer).orderBy(asc(lecturer.id)).limit(1).get();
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

    listLecturers() {
      return db.select().from(lecturer).orderBy(asc(lecturer.id)).all();
    },

    findLecturer(idNumber) {
      return db.select().from(lecturer).where(eq(lecturer.idNumber, idNumber)).get() ?? null;
    },

    addLecturer(rawName, rawIdNumber) {
      const name = rawName.trim().replace(/\s+/g, " ");
      if (!name) throw new DomainError("lecturer.name-required", "Enter the Lecturer's name.");
      if (name.length > MAX_NAME) throw new DomainError("lecturer.name-too-long", `Keep the name under ${MAX_NAME} characters.`);
      return db.insert(lecturer).values({ name, idNumber: newIdNumber(rawIdNumber) }).returning().get();
    },

    deleteLecturer(lecturerId) {
      if (db.select({ id: course.id }).from(course).where(eq(course.lecturerId, lecturerId)).get()) {
        throw new DomainError("lecturer.has-courses", "Delete their Courses first.");
      }
      db.delete(lecturer).where(eq(lecturer.id, lecturerId)).run();
    },

    lecturerOf(courseId) {
      return courseRow(courseId).lecturerId;
    },

    setLecturerIdNumber(lecturerId, raw) {
      const idNumber = newIdNumber(raw, lecturerId);
      const row = db.update(lecturer).set({ idNumber }).where(eq(lecturer.id, lecturerId)).returning().get();
      if (!row) throw new NotFoundError("Lecturer");
      return row;
    },

    createCourse(lecturerId, rawName, { homeworkOnly = false } = {}) {
      const row = db
        .insert(course)
        .values({ lecturerId, name: courseName(rawName), homeworkOnly, projectorSecret: newSecret(), createdAt: clock.now() })
        .returning()
        .get();
      courseChanged(row);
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

    homeworkOnly(courseId) {
      return courseRow(courseId).homeworkOnly;
    },

    updateCourse(courseId, changes) {
      courseRow(courseId);
      const set: Partial<typeof course.$inferInsert> = {};
      if (changes.name !== undefined) set.name = courseName(changes.name);
      if (changes.homeworkOnly !== undefined) set.homeworkOnly = changes.homeworkOnly;
      if (changes.translationLanguages !== undefined) {
        set.translationLanguages = JSON.stringify(languages(changes.translationLanguages));
      }
      if (!Object.keys(set).length) return toCourse(courseRow(courseId));
      const row = db.update(course).set(set).where(eq(course.id, courseId)).returning().get()!;
      courseChanged(row);
      return toCourse(row);
    },

    deleteCourse(courseId) {
      const row = courseRow(courseId);
      // Roster entries and Sessions go with it (on delete cascade).
      db.delete(course).where(eq(course.id, courseId)).run();
      courseChanged(row);
    },

    importRoster(courseId, csv) {
      const { homeworkOnly } = courseRow(courseId);
      const report: RosterImportReport = { added: 0, alreadyOnRoster: 0, problems: [] };
      const seen = new Set<string>();
      const before = db.select().from(rosterEntry).where(eq(rosterEntry.courseId, courseId)).all();
      const seenNames: string[] = [];
      db.transaction((tx) => {
        for (const row of homeworkOnly ? readRosterNames(csv) : readRosterCsv(csv)) {
          if (!row.ok) {
            report.problems.push({ line: row.line, reason: row.reason, raw: row.raw });
            continue;
          }
          if (!row.studentId) {
            if (seenNames.some((n) => sameName(n, row.name))) {
              report.problems.push({
                line: row.line,
                reason: "This name appears twice. Add something to tell them apart.",
                raw: row.name,
              });
              continue;
            }
            seenNames.push(row.name);
            if (before.some((e) => sameName(e.name, row.name))) {
              report.alreadyOnRoster++;
              continue;
            }
            tx.insert(rosterEntry).values({ courseId, studentId: standIn(), name: row.name }).run();
            report.added++;
            continue;
          }
          seenNames.push(row.name);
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
      const noId = courseRow(courseId).homeworkOnly && !rawStudentId.trim();
      const name = rosterName(rawName);
      if (noId) requireNewName(courseId, name);
      const studentId = noId ? standIn() : rosterStudentId(rawStudentId);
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
      if (courseRow(courseId).homeworkOnly) {
        throw new DomainError("claim.homework-only", "This Course isn't using phones right now.");
      }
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
      const bound = and(eq(rosterEntry.deviceTokenHash, tokenHash(deviceToken)), eq(course.homeworkOnly, false));
      const found = db
        .select({ entry: rosterEntry, course })
        .from(rosterEntry)
        .innerJoin(course, eq(course.id, rosterEntry.courseId))
        .where(courseId === undefined ? bound : and(bound, eq(rosterEntry.courseId, courseId)))
        .orderBy(desc(rosterEntry.claimedAt), desc(rosterEntry.id))
        .limit(1)
        .get();
      return found ? { course: toCourse(found.course), rosterEntry: toEntry(found.entry) } : null;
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
      const noId = current.studentId.startsWith(NO_ID);
      if (changes.studentId !== undefined && !changes.studentId.trim() && courseRow(courseId).homeworkOnly) {
        requireNewName(courseId, set.name ?? current.name, current.id);
        // Their phone, if they had one, was claimed with the student ID: that Claim goes with it.
        if (!noId) Object.assign(set, { studentId: standIn(), deviceTokenHash: null, claimedAt: null });
      } else if (changes.studentId !== undefined) {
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
      const set = sessionTimes({
        date: changes.date ?? current.date,
        start: changes.start ?? current.start,
        end: changes.end ?? current.end,
      });
      const row = db.update(session).set(set).where(eq(session.id, sessionId)).returning().get()!;
      sessionChanged(row);
      return toSession(row);
    },

    deleteSession(sessionId) {
      const row = sessionRow(sessionId);
      db.delete(session).where(eq(session.id, sessionId)).run();
      sessionChanged(row);
      // Its QR may have been on the projector.
      projectorChanged(row.courseId);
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
      projectorChanged(courseId);
      return secret;
    },

    today() {
      return localDate(clock.now(), timeZone);
    },
  };
}
