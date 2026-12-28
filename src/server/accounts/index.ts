import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt, inArray } from "drizzle-orm";
import type { Clock } from "../clock";
import type { CourseModule, Lecturer } from "../course";
import type { Db } from "../db";
import { DomainError, NotFoundError } from "../errors";
import { hashPassword, verifyPassword } from "../lecturer-auth";
import { createAttempts } from "./attempts";
import { account as accountTable, passwordLink, visit as visitTable, visitChange } from "./schema";

export { MAX_PER_ACCOUNT, MAX_PER_NETWORK } from "./attempts";

export const LINK_DAYS = 7;
export const VISIT_MS = 60 * 60_000;
export const MIN_PASSWORD = 10;
/** The admin can open everyone's Courses, so theirs must be longer. */
export const MIN_ADMIN_PASSWORD = 14;
const MAX_PASSWORD = 200;
/** How far back a Lecturer sees what the admin did. */
const HISTORY = 50;
const DAY_MS = 24 * 60 * 60_000;

export type AccountState = "invited" | "active" | "paused";

export interface Account {
  lecturerId: number;
  name: string;
  idNumber: string;
  admin: boolean;
  /** Invited until they set a password. */
  state: AccountState;
  lastSignInAt: string | null;
  /** When their unused one-time link stops working; null without one. */
  linkExpiresAt: string | null;
}

/** Who a session cookie belongs to. */
export interface SignedIn {
  lecturerId: number;
  admin: boolean;
  /** They haven't been told yet that the admin can step in. */
  untold: boolean;
}

export interface Visit {
  id: number;
  lecturerId: number;
  endsAt: string;
}

/** One time the admin stepped in, and what they changed, newest first. */
export interface VisitRecord {
  startedAt: string;
  changes: { at: string; course: string | null; what: string }[];
}

export interface AccountsModule {
  /**
   * At every start: the config's Lecturer is the admin. Their password is the config's until they
   * change it here; a new hash in the config replaces it, which is the way back in if it's lost.
   */
  ensureAdmin(lecturerId: number, configHash: string): void;
  /**
   * The session cookie's value, or null for a wrong Lecturer ID or password (never which). Refused
   * after too many wrong ones, and, with the right password, while paused.
   */
  signIn(idNumber: string, password: string, network: string): string | null;
  /** Who this cookie value signs in, or null: signed out everywhere since, paused or deleted. */
  whoIs(session: string | null | undefined): SignedIn | null;
  /** Returns a new session, because every other one is signed out. */
  changePassword(lecturerId: number, current: string, next: string, network: string): string;
  /** Signs out every device; returns a new session for this one. */
  signOutEverywhere(lecturerId: number): string;
  told(lecturerId: number): void;

  // The admin's side.
  list(): Account[];
  /** Adds a Lecturer and returns the token of the one-time link to set their password. */
  addLecturer(name: string, idNumber: string): { lecturerId: number; token: string };
  /** A new link in place of the last. The password they have works until the link is used. */
  newLink(lecturerId: number): string;
  /** Who the link is for; DomainError when it's used, replaced or too old. */
  readLink(token: string): { name: string; idNumber: string };
  /** Sets the password, uses up the link, signs out everywhere else, and returns a session. */
  setPassword(token: string, password: string): string;
  /** They can't sign in and are signed out. Their Courses and Students' phones carry on. */
  pause(lecturerId: number): void;
  resume(lecturerId: number): void;
  /** Deletes the account and the record of visits; the caller deletes their Courses first. */
  deleteAccount(lecturerId: number): void;

  /** Opens a Lecturer's Courses to the admin for an hour. */
  stepIn(adminId: number, lecturerId: number): Visit;
  /** The visit while it lasts, and only for the admin who started it. */
  visit(visitId: number, adminId: number): Visit | null;
  stepOut(visitId: number, adminId: number): void;
  recordChange(visitId: number, change: { course: string | null; what: string }): void;
  /** The admin's visits to this Lecturer's Courses, newest first. */
  visits(lecturerId: number): VisitRecord[];
}

const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
/** Checked when there is no account, so that a wrong Lecturer ID takes as long as a wrong password. */
const DUMMY_HASH = hashPassword(randomBytes(16).toString("hex"));

export function createAccountsModule({ db, clock, course }: { db: Db; clock: Clock; course: CourseModule }): AccountsModule {
  const attempts = createAttempts(clock);

  const rowOf = (lecturerId: number) => db.select().from(accountTable).where(eq(accountTable.lecturerId, lecturerId)).get();
  function accountRow(lecturerId: number) {
    const row = rowOf(lecturerId);
    if (!row) throw new NotFoundError("Lecturer");
    return row;
  }
  /** One of the others: nobody pauses, deletes or steps in to the admin. */
  function otherRow(lecturerId: number) {
    const row = accountRow(lecturerId);
    if (row.admin) throw new DomainError("account.is-admin", "That's the admin account.");
    return row;
  }
  const session = (row: { lecturerId: number; sessionVersion: number }) => `${row.lecturerId}.${row.sessionVersion}`;

  function checkPassword(password: string, admin: boolean) {
    const min = admin ? MIN_ADMIN_PASSWORD : MIN_PASSWORD;
    if (password.length < min) throw new DomainError("password.too-short", `Use at least ${min} characters.`);
    if (password.length > MAX_PASSWORD) throw new DomainError("password.too-long", `Keep it under ${MAX_PASSWORD} characters.`);
  }

  /** Saves the password and signs out every device; returns a new session. */
  function savePassword(lecturerId: number, password: string, changes: Partial<typeof accountTable.$inferInsert> = {}) {
    const row = accountRow(lecturerId);
    return session(
      db
        .update(accountTable)
        .set({ passwordHash: hashPassword(password), sessionVersion: row.sessionVersion + 1, ...changes })
        .where(eq(accountTable.lecturerId, lecturerId))
        .returning()
        .get()!,
    );
  }

  function newLink(lecturerId: number): string {
    accountRow(lecturerId);
    const token = randomBytes(32).toString("base64url");
    const values = { lecturerId, tokenHash: tokenHash(token), expiresAt: new Date(clock.now().getTime() + LINK_DAYS * DAY_MS) };
    db.insert(passwordLink).values(values).onConflictDoUpdate({ target: passwordLink.lecturerId, set: values }).run();
    return token;
  }

  function linkRow(token: string) {
    const row = db.select().from(passwordLink).where(eq(passwordLink.tokenHash, tokenHash(token))).get();
    if (!row || row.expiresAt <= clock.now()) {
      throw new DomainError("link.gone", "This link has been used or is too old. Ask for a new one.");
    }
    return row;
  }

  const toVisit = (v: typeof visitTable.$inferSelect): Visit => ({ id: v.id, lecturerId: v.lecturerId, endsAt: v.endsAt.toISOString() });

  return {
    ensureAdmin(lecturerId, configHash) {
      const row = rowOf(lecturerId);
      if (!row) {
        db.insert(accountTable)
          .values({ lecturerId, admin: true, passwordHash: configHash, configHash, toldAt: clock.now(), createdAt: clock.now() })
          .run();
      } else if (row.configHash !== configHash) {
        db.update(accountTable)
          .set({ admin: true, passwordHash: configHash, configHash, pausedAt: null, sessionVersion: row.sessionVersion + 1 })
          .where(eq(accountTable.lecturerId, lecturerId))
          .run();
      }
    },

    signIn(rawId, password, network) {
      const idNumber = rawId.trim();
      if (attempts.blocked(idNumber, network)) {
        throw new DomainError("sign-in.too-many", "Too many wrong tries. Wait 15 minutes, or ask the admin for a new link.");
      }
      const lecturer = idNumber ? course.findLecturer(idNumber) : null;
      const row = lecturer && rowOf(lecturer.id);
      const right = verifyPassword(password, row?.passwordHash ?? DUMMY_HASH) && !!row?.passwordHash;
      if (!right) {
        attempts.fail(idNumber, network);
        return null;
      }
      attempts.succeed(idNumber, network);
      if (row.pausedAt) throw new DomainError("sign-in.paused", "Your account is paused. Ask the admin.");
      db.update(accountTable).set({ lastSignInAt: clock.now() }).where(eq(accountTable.lecturerId, row.lecturerId)).run();
      return session(row);
    },

    whoIs(value) {
      // A cookie from before accounts has just the Lecturer's number, which is version 0.
      const m = /^(\d+)(?:\.(\d+))?$/.exec(value ?? "");
      if (!m) return null;
      const row = rowOf(Number(m[1]));
      if (!row || row.pausedAt || row.sessionVersion !== Number(m[2] ?? 0)) return null;
      return { lecturerId: row.lecturerId, admin: row.admin, untold: row.toldAt === null };
    },

    changePassword(lecturerId, current, next, network) {
      const row = accountRow(lecturerId);
      const { idNumber } = course.readLecturer(lecturerId);
      if (attempts.blocked(idNumber ?? "", network)) throw new DomainError("sign-in.too-many", "Too many wrong tries. Wait 15 minutes.");
      if (!row.passwordHash || !verifyPassword(current, row.passwordHash)) {
        attempts.fail(idNumber ?? "", network);
        throw new DomainError("password.wrong", "That isn't your password now.");
      }
      checkPassword(next, row.admin);
      return savePassword(lecturerId, next);
    },

    signOutEverywhere(lecturerId) {
      const row = accountRow(lecturerId);
      return session(
        db
          .update(accountTable)
          .set({ sessionVersion: row.sessionVersion + 1 })
          .where(eq(accountTable.lecturerId, lecturerId))
          .returning()
          .get()!,
      );
    },

    told(lecturerId) {
      if (accountRow(lecturerId).toldAt) return;
      db.update(accountTable).set({ toldAt: clock.now() }).where(eq(accountTable.lecturerId, lecturerId)).run();
    },

    list() {
      const links = new Map(
        db.select().from(passwordLink).where(gt(passwordLink.expiresAt, clock.now())).all().map((l) => [l.lecturerId, l]),
      );
      const lecturers = new Map(course.listLecturers().map((l) => [l.id, l]));
      return db
        .select()
        .from(accountTable)
        .all()
        .flatMap((row): Account[] => {
          const lecturer = lecturers.get(row.lecturerId);
          if (!lecturer) return [];
          return [
            {
              lecturerId: row.lecturerId,
              name: lecturer.name,
              idNumber: lecturer.idNumber ?? "",
              admin: row.admin,
              state: row.pausedAt ? "paused" : row.passwordHash ? "active" : "invited",
              lastSignInAt: row.lastSignInAt?.toISOString() ?? null,
              linkExpiresAt: links.get(row.lecturerId)?.expiresAt.toISOString() ?? null,
            },
          ];
        })
        .sort((a, b) => Number(b.admin) - Number(a.admin) || a.name.localeCompare(b.name));
    },

    addLecturer(name, idNumber) {
      return db.transaction(() => {
        const lecturer: Lecturer = course.addLecturer(name, idNumber);
        db.insert(accountTable).values({ lecturerId: lecturer.id, createdAt: clock.now() }).run();
        return { lecturerId: lecturer.id, token: newLink(lecturer.id) };
      });
    },

    newLink(lecturerId) {
      otherRow(lecturerId);
      return newLink(lecturerId);
    },

    readLink(token) {
      const { name, idNumber } = course.readLecturer(linkRow(token).lecturerId);
      return { name, idNumber: idNumber ?? "" };
    },

    setPassword(token, password) {
      const { lecturerId } = linkRow(token);
      const row = accountRow(lecturerId);
      if (row.pausedAt) throw new DomainError("sign-in.paused", "Your account is paused. Ask the admin.");
      checkPassword(password, row.admin);
      return db.transaction(() => {
        db.delete(passwordLink).where(eq(passwordLink.lecturerId, lecturerId)).run();
        return savePassword(lecturerId, password, { lastSignInAt: clock.now() });
      });
    },

    pause(lecturerId) {
      if (otherRow(lecturerId).pausedAt) return;
      db.update(accountTable).set({ pausedAt: clock.now() }).where(eq(accountTable.lecturerId, lecturerId)).run();
    },

    resume(lecturerId) {
      const row = otherRow(lecturerId);
      // Devices signed in before the pause have to sign in again.
      db.update(accountTable)
        .set({ pausedAt: null, sessionVersion: row.sessionVersion + 1 })
        .where(eq(accountTable.lecturerId, lecturerId))
        .run();
    },

    deleteAccount(lecturerId) {
      otherRow(lecturerId);
      db.transaction(() => {
        db.delete(passwordLink).where(eq(passwordLink.lecturerId, lecturerId)).run();
        db.delete(visitTable).where(eq(visitTable.lecturerId, lecturerId)).run();
        db.delete(accountTable).where(eq(accountTable.lecturerId, lecturerId)).run();
        course.deleteLecturer(lecturerId);
      });
    },

    stepIn(adminId, lecturerId) {
      otherRow(lecturerId);
      const now = clock.now();
      return toVisit(
        db
          .insert(visitTable)
          .values({ adminId, lecturerId, startedAt: now, endsAt: new Date(now.getTime() + VISIT_MS) })
          .returning()
          .get(),
      );
    },

    visit(visitId, adminId) {
      const row = db
        .select()
        .from(visitTable)
        .where(and(eq(visitTable.id, visitId), eq(visitTable.adminId, adminId), gt(visitTable.endsAt, clock.now())))
        .get();
      return row ? toVisit(row) : null;
    },

    stepOut(visitId, adminId) {
      db.update(visitTable)
        .set({ endsAt: clock.now() })
        .where(and(eq(visitTable.id, visitId), eq(visitTable.adminId, adminId), gt(visitTable.endsAt, clock.now())))
        .run();
    },

    recordChange(visitId, change) {
      db.insert(visitChange).values({ visitId, at: clock.now(), ...change }).run();
    },

    visits(lecturerId) {
      const rows = db
        .select()
        .from(visitTable)
        .where(eq(visitTable.lecturerId, lecturerId))
        .orderBy(desc(visitTable.startedAt), desc(visitTable.id))
        .limit(HISTORY)
        .all();
      if (!rows.length) return [];
      const changes = db
        .select()
        .from(visitChange)
        .where(inArray(visitChange.visitId, rows.map((r) => r.id)))
        .orderBy(desc(visitChange.id))
        .all();
      return rows.map((r) => ({
        startedAt: r.startedAt.toISOString(),
        changes: changes.filter((c) => c.visitId === r.id).map((c) => ({ at: c.at.toISOString(), course: c.course, what: c.what })),
      }));
    },
  };
}
