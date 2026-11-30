import { createHash } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";
import { and, desc, eq, gte, inArray, isNotNull, isNull } from "drizzle-orm";
import { nextLocalMidnight, type Clock } from "../clock";
import type { CourseModule } from "../course";
import type { Db } from "../db";
import { DomainError, NotFoundError } from "../errors";
import type { LiveEvents } from "../live-events";
import { blockOf } from "./network";
import { approvedNetwork, attendance, checkInWindow, heldScan } from "./schema";
import { sheetToXlsx, type AttendanceSheet, type SheetMark } from "./sheet";

export type { AttendanceSheet, SheetMark, SheetSession, SheetStudent } from "./sheet";

/** "held": the Student is Manual marked absent, so the scan waits for the Lecturer to allow it. */
export type CheckInResult = "present" | "pending" | "held";

/** The Lecturer's own addresses, as their browser reported them when opening the window. */
export interface LecturerAddresses {
  ipv4: string | null;
  ipv6: string | null;
}

/** "not-opened" until the Lecturer first opens it; "closed" after a close or at midnight. */
export type WindowState = "not-opened" | "open" | "closed";

export interface CheckInWindow {
  state: WindowState;
  /** When an open window closes by itself (midnight on the Clock); null unless open. */
  closesAt: string | null;
  /** Whether the open window has a Lecturer address of each family to match against. */
  lecturer: { ipv4: boolean; ipv6: boolean } | null;
}

/** The live console's Attendance glance for one Session. */
export interface LecturerAttendance {
  window: CheckInWindow;
  /** Present by Check-in or Manual mark. */
  present: number;
  /** Pending check-ins, while the window is open (they read as Absent once it closes). */
  pending: number;
  /** Roster size. */
  total: number;
  /** One card per network with Pending check-ins, while the window is open; first Check-in first. */
  networks: PendingNetwork[];
  /** Every Roster entry, by name: the "Who's here" lists. */
  students: WhoRow[];
  /**
   * Students the Lecturer marked absent who have scanned since, waiting for Allow or Keep absent;
   * window open or closed. One per Student, first scan first.
   */
  held: HeldStudent[];
}

/** A Student with an undecided held scan; `at` is their first held scan's time. */
export interface HeldStudent {
  rosterEntryId: number;
  name: string;
  at: string;
}

/** Allow, Keep absent, or settled by a later Manual mark ✓ or a cleared mark. */
export type HeldDecision = NonNullable<(typeof heldScan.$inferSelect)["decision"]>;

/** One held scan, as the log keeps it. */
export interface HeldScanRecord {
  rosterEntryId: number;
  at: string;
  ip: string;
  block: string | null;
  /** The first 6 characters of the stored device-token hash; the raw token is never stored. */
  deviceId: string;
  /** null until the Lecturer decides; "replaced" when a later Manual mark settled it. */
  decision: HeldDecision | null;
  decidedAt: string | null;
}

/** What only the Diagnostics flag shows (FR-LC-6). */
export interface Diagnostics {
  ip: string | null;
  block: string | null;
  /** The first 6 characters of the stored device-token hash; the raw token is never stored. */
  deviceId: string | null;
}

/** A network with Pending check-ins, named by an opaque key so the console never sees its block. */
export interface PendingNetwork {
  key: string;
  students: { rosterEntryId: number; name: string }[];
  /** Only with Diagnostics on. */
  block?: string;
}

/** One Roster entry in "Who's here": present, waiting for approval, or absent (not here yet). */
export interface WhoRow {
  rosterEntryId: number;
  name: string;
  studentId: string;
  status: "present" | "waiting" | "absent";
  /** The Lecturer's Manual mark, when that is what counts. */
  mark: "present" | "absent" | null;
  /** When the counting Check-in or mark happened. */
  at: string | null;
  /** Only with Diagnostics on. */
  diagnostics?: Diagnostics;
}

/** One Session's attendance record for a Roster entry, as Diagnostics shows it. */
export interface CheckInRecord {
  rosterEntryId: number;
  state: "present" | "pending" | "manual-present" | "manual-absent";
  at: string;
  ip: string | null;
  block: string | null;
  /** The first 6 characters of the stored device-token hash; the raw token is never stored. */
  deviceId: string | null;
}

/**
 * A Student's own Check-in line on Today: present (with the time), pending (waiting for the
 * Lecturer to approve the network), held (waiting for the Lecturer to allow a scan after a Manual
 * mark absent), open (not checked in yet), not-opened, or closed (ask the Lecturer).
 */
export interface StudentCheckIn {
  status: "present" | "pending" | "held" | "open" | "not-opened" | "closed";
  at: string | null;
}

export interface AttendanceModule {
  /**
   * Opens (or reopens) the window with the Lecturer's addresses; one row per opening. One window is
   * open per Course: opening one closes any other Session's, so the projector's QR is this one's.
   */
  openWindow(sessionId: number, lecturer: LecturerAddresses): void;
  closeWindow(sessionId: number): void;
  /** The Course's Session whose Check-in window is open (the last opened, if several are), or null. */
  openCheckIn(courseId: number): { sessionId: number; openedAt: Date } | null;
  /**
   * Records a Check-in from a claimed phone: Present from a Classroom network, else Pending.
   * Refused ("check-in.closed") when the Check-in window isn't open.
   */
  checkIn(sessionId: number, rosterEntryId: number, ip: string, deviceToken: string): CheckInResult;
  isPresent(sessionId: number, rosterEntryId: number): boolean;
  /** The console's Attendance column. IPs, blocks and device IDs only with `diagnostics`. */
  forLecturer(sessionId: number, options?: { diagnostics?: boolean }): LecturerAttendance;
  forStudent(sessionId: number, rosterEntryId: number): StudentCheckIn;
  /**
   * Network approval: makes a block a Classroom network for this Session only. Its Pending
   * check-ins turn Present, and so do later Check-ins from it this Session.
   */
  approveNetwork(sessionId: number, block: string): void;
  /**
   * Manual mark: present (true) or absent (false), with the window open, closed or never opened;
   * it replaces whatever was recorded. null clears the mark back to the Student's own Check-in.
   */
  mark(sessionId: number, rosterEntryId: number, present: boolean | null): void;
  /**
   * Allow on a held scan: the Student is Present from their first held scan, as if it had
   * counted then, with the window open or closed. Not found when nothing is held.
   */
  allowHeld(sessionId: number, rosterEntryId: number): void;
  /** Keep absent on a held scan: the Manual mark ✕ stands. Not found when nothing is held. */
  keepAbsent(sessionId: number, rosterEntryId: number): void;
  /**
   * The Course's Attendance sheet: every Roster entry against every Session held so far (none
   * dated after today), each cell Present, Manual or Absent, with totals and headcounts.
   */
  sheet(courseId: number): AttendanceSheet;
  /** Each held Session's headcount (as on the sheet), by Session id, for the Course page. */
  headcounts(courseId: number): Record<number, number>;
  /** The Attendance sheet as an xlsx file. */
  exportXlsx(courseId: number): Promise<Uint8Array<ArrayBuffer>>;
  /** Every recorded Check-in and mark for a Session, latest action per Roster entry. */
  checkIns(sessionId: number): CheckInRecord[];
  /** Every held scan for a Session, in scan order, with what the Lecturer decided. */
  heldScans(sessionId: number): HeldScanRecord[];
  /** The earliest scheduled change after an instant: an open window's midnight close. */
  nextMoment(after: Date): Date | null;
  /** Publishes attendance.changed for every midnight close in (since, until]; changes nothing. */
  announce(since: Date, until: Date): void;
  /**
   * Deletes every Check-in window, Check-in, mark and Network approval of the Course's Sessions,
   * before the Course itself is deleted (the demo seed's --replace).
   */
  deleteCourseData(courseId: number): void;
  /** Deletes a Student's Check-ins, marks and held scans in every Session (before their Roster entry goes). */
  deleteStudentData(rosterEntryId: number): void;
}

export interface AttendanceDeps {
  db: Db;
  clock: Clock;
  events: LiveEvents;
  course: CourseModule;
  timeZone: string;
  /** Told when a window's midnight close may have moved, so the next-event timer recomputes. */
  scheduleChanged?: () => void;
}

const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

/** An opaque name for a network block, so the console can ask to approve it without seeing it. */
export const networkKey = (block: string) => createHash("sha256").update(block).digest("hex").slice(0, 12);
const DAY = 24 * 60 * 60 * 1000;
const PRESENT = ["present", "manual-present"] as const;

/** A Lecturer address for one family's slot. The IPv6 slot may hold IPv4-mapped IPv6 (it matches as IPv4). */
function address(raw: string | null, family: 4 | 6): string | null {
  const ip = raw?.trim() || null;
  if (ip === null || (family === 4 ? isIPv4(ip) : isIPv6(ip))) return ip;
  throw new DomainError("check-in.bad-address", `"${ip}" isn't an IPv${family} address.`);
}

export function createAttendanceModule({
  db,
  clock,
  events,
  course,
  timeZone,
  scheduleChanged = () => {},
}: AttendanceDeps): AttendanceModule {
  type WindowRow = typeof checkInWindow.$inferSelect;

  function latestWindow(sessionId: number): WindowRow | undefined {
    return db
      .select()
      .from(checkInWindow)
      .where(eq(checkInWindow.sessionId, sessionId))
      .orderBy(desc(checkInWindow.openedAt), desc(checkInWindow.id))
      .limit(1)
      .get();
  }
  const midnightOf = (w: WindowRow) => nextLocalMidnight(w.openedAt, timeZone);
  const isOpen = (w: WindowRow | undefined, now = clock.now()): w is WindowRow =>
    !!w && w.closedAt === null && now < midnightOf(w);

  function openWindowRow(sessionId: number) {
    const w = latestWindow(sessionId);
    return isOpen(w) ? w : null;
  }

  /** Windows never closed by hand; one closes by the midnight after it opened, so only the last two days matter. */
  function unclosedSince(after: Date): WindowRow[] {
    return db
      .select()
      .from(checkInWindow)
      .where(and(isNull(checkInWindow.closedAt), gte(checkInWindow.openedAt, new Date(after.getTime() - 2 * DAY))))
      .all();
  }

  function closeRow(w: WindowRow) {
    db.update(checkInWindow).set({ closedAt: clock.now() }).where(eq(checkInWindow.id, w.id)).run();
  }

  function windowView(sessionId: number): CheckInWindow {
    const w = latestWindow(sessionId);
    if (!w) return { state: "not-opened", closesAt: null, lecturer: null };
    if (!isOpen(w)) return { state: "closed", closesAt: null, lecturer: null };
    return {
      state: "open",
      closesAt: midnightOf(w).toISOString(),
      lecturer: { ipv4: !!w.lecturerIpv4, ipv6: !!w.lecturerIpv6 },
    };
  }

  /**
   * Check-ins name a Student, so only the Lecturer hears of them; window changes go to everyone.
   * The Projector window shows only the checked-in count, so it hears only when that count or the
   * window changes; a Pending Check-in never reaches it.
   */
  const changed = (sessionId: number, audience: "lecturer" | "all", countChanged: boolean) => {
    const { courseId } = course.readSession(sessionId);
    const notice = { type: "attendance.changed", id: sessionId } as const;
    events.publish(courseId, audience, notice);
    if (countChanged) events.publish(courseId, "projector", notice);
  };

  function record(sessionId: number, rosterEntryId: number) {
    return db
      .select()
      .from(attendance)
      .where(and(eq(attendance.sessionId, sessionId), eq(attendance.rosterEntryId, rosterEntryId)))
      .get();
  }

  /** A Roster entry's held scans the Lecturer hasn't decided on, first scan first. */
  function undecided(sessionId: number, rosterEntryId?: number) {
    return db
      .select()
      .from(heldScan)
      .where(
        and(
          eq(heldScan.sessionId, sessionId),
          isNull(heldScan.decision),
          rosterEntryId === undefined ? undefined : eq(heldScan.rosterEntryId, rosterEntryId),
        ),
      )
      .orderBy(heldScan.at, heldScan.id)
      .all();
  }

  type HeldRow = typeof heldScan.$inferSelect;

  /** How a Roster entry's latest decided held scan was settled, if any. */
  function latestDecision(sessionId: number, rosterEntryId: number): HeldDecision | null {
    const last = db
      .select({ decision: heldScan.decision })
      .from(heldScan)
      .where(and(eq(heldScan.sessionId, sessionId), eq(heldScan.rosterEntryId, rosterEntryId), isNotNull(heldScan.decision)))
      .orderBy(desc(heldScan.decidedAt), desc(heldScan.id))
      .limit(1)
      .get();
    return last?.decision ?? null;
  }

  /** Records how every undecided held scan of a Roster entry was settled. */
  function settle(sessionId: number, rosterEntryId: number, decision: HeldDecision) {
    db.update(heldScan)
      .set({ decision, decidedAt: clock.now() })
      .where(and(eq(heldScan.sessionId, sessionId), eq(heldScan.rosterEntryId, rosterEntryId), isNull(heldScan.decision)))
      .run();
  }

  /** Allow or Keep absent: applies the decision to the attendance row and logs it, in one transaction. */
  function decide(
    sessionId: number,
    rosterEntryId: number,
    decision: Exclude<HeldDecision, "replaced">,
    apply: (existing: typeof attendance.$inferSelect, first: HeldRow) => void,
  ) {
    course.readSession(sessionId);
    db.transaction(() => {
      const scans = undecided(sessionId, rosterEntryId);
      const existing = record(sessionId, rosterEntryId);
      if (!scans[0] || existing?.state !== "manual-absent") throw new NotFoundError("Held scan");
      apply(existing, scans[0]);
      settle(sessionId, rosterEntryId, decision);
    });
  }

  function isApproved(sessionId: number, block: string) {
    return !!db
      .select({ id: approvedNetwork.id })
      .from(approvedNetwork)
      .where(and(eq(approvedNetwork.sessionId, sessionId), eq(approvedNetwork.block, block)))
      .get();
  }

  function requireOpen(sessionId: number, message: string) {
    const window = openWindowRow(sessionId);
    if (!window) throw new DomainError("check-in.closed", message);
    return window;
  }

  /** What one attendance row counts as on the sheet. A Pending check-in hasn't counted (yet). */
  const sheetMark = (state: string | undefined): SheetMark =>
    state === "present" ? "present" : state === "manual-present" ? "manual" : "absent";

  function sheet(courseId: number): AttendanceSheet {
    const { name: courseName } = course.courseSummary(courseId);
    const today = course.today();
    const sessions = course
      .listSessions(courseId)
      .filter((s) => s.date <= today)
      .map(({ id, date, start, end }) => ({ id, date, start, end }));
    const rows = sessions.length
      ? db
          .select({ sessionId: attendance.sessionId, rosterEntryId: attendance.rosterEntryId, state: attendance.state })
          .from(attendance)
          .where(inArray(attendance.sessionId, sessions.map((s) => s.id)))
          .all()
      : [];
    const state = new Map(rows.map((r) => [`${r.sessionId}:${r.rosterEntryId}`, r.state]));
    const students = course.listRoster(courseId).map((entry) => {
      const marks = sessions.map((s) => sheetMark(state.get(`${s.id}:${entry.id}`)));
      const attended = marks.filter((m) => m !== "absent").length;
      return {
        rosterEntryId: entry.id,
        studentId: entry.studentId,
        name: entry.name,
        marks,
        attended,
        percent: sessions.length ? Math.round((attended / sessions.length) * 100) : 0,
      };
    });
    const headcount = sessions.map((_, i) => students.filter((s) => s.marks[i] !== "absent").length);
    return { courseName, sessions, students, headcount };
  }

  return {
    sheet,
    headcounts(courseId) {
      const { sessions, headcount } = sheet(courseId);
      return Object.fromEntries(sessions.map((s, i) => [s.id, headcount[i]!]));
    },
    exportXlsx: (courseId) => sheetToXlsx(sheet(courseId)),

    deleteCourseData(courseId) {
      const sessionIds = course.listSessions(courseId).map((s) => s.id);
      if (!sessionIds.length) return;
      db.transaction((tx) => {
        tx.delete(attendance).where(inArray(attendance.sessionId, sessionIds)).run();
        tx.delete(approvedNetwork).where(inArray(approvedNetwork.sessionId, sessionIds)).run();
        tx.delete(checkInWindow).where(inArray(checkInWindow.sessionId, sessionIds)).run();
        tx.delete(heldScan).where(inArray(heldScan.sessionId, sessionIds)).run();
      });
      scheduleChanged();
    },

    deleteStudentData(rosterEntryId) {
      const sessionIds = db.transaction((tx) => {
        const touched = [
          ...tx.delete(attendance).where(eq(attendance.rosterEntryId, rosterEntryId)).returning({ sessionId: attendance.sessionId }).all(),
          ...tx.delete(heldScan).where(eq(heldScan.rosterEntryId, rosterEntryId)).returning({ sessionId: heldScan.sessionId }).all(),
        ];
        return [...new Set(touched.map((r) => r.sessionId))];
      });
      for (const sessionId of sessionIds) {
        try {
          changed(sessionId, "lecturer", true);
        } catch (e) {
          if (!(e instanceof NotFoundError)) throw e; // rows left by a deleted Session: nobody to tell
        }
      }
    },

    openWindow(sessionId, lecturer) {
      const values = { ipv4: address(lecturer.ipv4, 4), ipv6: address(lecturer.ipv6, 6) };
      const { courseId } = course.readSession(sessionId);
      const others = course
        .listSessions(courseId)
        .flatMap((s) => (s.id === sessionId ? [] : [openWindowRow(s.id)]))
        .filter((w): w is WindowRow => w !== null);
      db.transaction(() => {
        const current = openWindowRow(sessionId);
        if (current) closeRow(current);
        for (const w of others) closeRow(w);
        db.insert(checkInWindow)
          .values({ sessionId, openedAt: clock.now(), lecturerIpv4: values.ipv4, lecturerIpv6: values.ipv6 })
          .run();
      });
      for (const w of others) changed(w.sessionId, "all", true);
      changed(sessionId, "all", true);
      scheduleChanged();
    },

    closeWindow(sessionId) {
      const current = openWindowRow(sessionId);
      if (!current) return;
      closeRow(current);
      changed(sessionId, "all", true);
      scheduleChanged();
    },

    openCheckIn(courseId) {
      const sessionIds = course.listSessions(courseId).map((s) => s.id);
      if (!sessionIds.length) return null;
      const now = clock.now();
      const open = db
        .select()
        .from(checkInWindow)
        .where(and(inArray(checkInWindow.sessionId, sessionIds), isNull(checkInWindow.closedAt), gte(checkInWindow.openedAt, new Date(now.getTime() - 2 * DAY))))
        .orderBy(desc(checkInWindow.openedAt), desc(checkInWindow.id))
        .all()
        .find((w) => isOpen(w, now));
      return open ? { sessionId: open.sessionId, openedAt: open.openedAt } : null;
    },

    checkIn(sessionId, rosterEntryId, ip, deviceToken) {
      const window = requireOpen(sessionId, "Check-in is closed — ask the Lecturer to mark you present.");
      const mine = blockOf(ip);
      const reference = [blockOf(window.lecturerIpv4), blockOf(window.lecturerIpv6)];
      const onNetwork = !!mine && (reference.some((r) => r?.block === mine.block) || isApproved(sessionId, mine.block));
      const state: CheckInResult = onNetwork ? "present" : "pending";
      const existing = record(sessionId, rosterEntryId);
      // A Student already present stays present from their first Check-in; scanning again changes nothing.
      if (existing && (PRESENT as readonly string[]).includes(existing.state)) {
        changed(sessionId, "lecturer", false);
        return "present";
      }
      const scan = { ip, block: mine?.block ?? null, deviceTokenHash: tokenHash(deviceToken) };
      // A scan after a Manual ✕ changes nothing, not even the Check-in kept under the mark: it is
      // logged as held for the Lecturer to allow.
      if (existing?.state === "manual-absent") {
        db.insert(heldScan).values({ sessionId, rosterEntryId, ...scan, at: clock.now() }).run();
        changed(sessionId, "lecturer", false);
        return "held";
      }
      const row = { state, checkInState: state, ...scan, checkInAt: clock.now(), at: clock.now() };
      if (existing) db.update(attendance).set(row).where(eq(attendance.id, existing.id)).run();
      else db.insert(attendance).values({ sessionId, rosterEntryId, ...row }).run();
      changed(sessionId, "lecturer", state === "present");
      return state;
    },

    approveNetwork(sessionId, block) {
      // Once the window closes, Pending check-ins read as Absent; Manual marks fix anyone after that.
      requireOpen(sessionId, "Check-in is closed — mark Students present by hand instead.");
      db.transaction(() => {
        db.insert(approvedNetwork)
          .values({ sessionId, block, approvedAt: clock.now() })
          .onConflictDoNothing()
          .run();
        const fromBlock = and(eq(attendance.sessionId, sessionId), eq(attendance.block, block));
        // A Manual mark stays; the Check-in under it is approved too, for when the mark is cleared.
        db.update(attendance).set({ checkInState: "present" }).where(and(fromBlock, eq(attendance.checkInState, "pending"))).run();
        db.update(attendance).set({ state: "present" }).where(and(fromBlock, eq(attendance.state, "pending"))).run();
      });
      changed(sessionId, "all", true);
    },
    allowHeld(sessionId, rosterEntryId) {
      decide(sessionId, rosterEntryId, "allowed", (existing, { ip, block, deviceTokenHash, at }) => {
        db.update(attendance)
          .set({ state: "present", checkInState: "present", ip, block, deviceTokenHash, checkInAt: at, at })
          .where(eq(attendance.id, existing.id)).run();
      });
      changed(sessionId, "all", true);
    },
    keepAbsent(sessionId, rosterEntryId) {
      decide(sessionId, rosterEntryId, "kept-absent", () => {});
      changed(sessionId, "all", false);
    },
    mark(sessionId, rosterEntryId, present) {
      const { courseId } = course.readSession(sessionId);
      if (!course.listRoster(courseId).some((e) => e.id === rosterEntryId)) throw new NotFoundError("Roster entry");
      // Only a ✕ holds scans: a ✓ or a cleared mark settles any that are waiting.
      if (present !== false) settle(sessionId, rosterEntryId, "replaced");
      const existing = record(sessionId, rosterEntryId);
      if (present === null) {
        if (existing?.checkInState) {
          db.update(attendance)
            .set({ state: existing.checkInState, at: existing.checkInAt ?? existing.at })
            .where(eq(attendance.id, existing.id)).run();
        } else if (existing) {
          db.delete(attendance).where(eq(attendance.id, existing.id)).run();
        }
      } else {
        const state = present ? "manual-present" : "manual-absent";
        if (existing) db.update(attendance).set({ state, at: clock.now() }).where(eq(attendance.id, existing.id)).run();
        else db.insert(attendance).values({ sessionId, rosterEntryId, state, at: clock.now() }).run();
      }
      changed(sessionId, "all", true);
    },
    isPresent(sessionId, rosterEntryId) {
      const row = record(sessionId, rosterEntryId);
      return !!row && (PRESENT as readonly string[]).includes(row.state);
    },

    forLecturer(sessionId, { diagnostics = false } = {}) {
      const { courseId } = course.readSession(sessionId);
      const roster = course.listRoster(courseId);
      const window = windowView(sessionId);
      const open = window.state === "open";
      const rows = new Map(
        db
          .select()
          .from(attendance)
          .where(eq(attendance.sessionId, sessionId))
          .orderBy(attendance.at, attendance.id)
          .all()
          .map((r) => [r.rosterEntryId, r]),
      );
      const students: WhoRow[] = roster
        .map((entry): WhoRow => {
          const r = rows.get(entry.id);
          const status: WhoRow["status"] =
            r && (PRESENT as readonly string[]).includes(r.state)
              ? "present"
              : r?.state === "pending" && open
                ? "waiting"
                : "absent";
          const mark: WhoRow["mark"] = r?.state === "manual-present" ? "present" : r?.state === "manual-absent" ? "absent" : null;
          const counted = status !== "absent" || mark !== null;
          return {
            rosterEntryId: entry.id,
            name: entry.name,
            studentId: entry.studentId,
            status,
            mark,
            at: counted && r ? r.at.toISOString() : null,
            ...(diagnostics && {
              diagnostics: { ip: r?.ip ?? null, block: r?.block ?? null, deviceId: r?.deviceTokenHash?.slice(0, 6) ?? null },
            }),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));

      const names = new Map(roster.map((e) => [e.id, e.name]));
      const networks = new Map<string, PendingNetwork>();
      if (open) {
        for (const r of rows.values()) {
          if (r.state !== "pending" || !r.block || !names.has(r.rosterEntryId)) continue;
          const card = networks.get(r.block) ?? { key: networkKey(r.block), students: [], ...(diagnostics && { block: r.block }) };
          card.students.push({ rosterEntryId: r.rosterEntryId, name: names.get(r.rosterEntryId)! });
          networks.set(r.block, card);
        }
      }
      const held = new Map<number, HeldStudent>();
      for (const h of undecided(sessionId)) {
        const name = names.get(h.rosterEntryId);
        if (name !== undefined && !held.has(h.rosterEntryId)) {
          held.set(h.rosterEntryId, { rosterEntryId: h.rosterEntryId, name, at: h.at.toISOString() });
        }
      }
      return {
        window,
        present: students.filter((s) => s.status === "present").length,
        pending: students.filter((s) => s.status === "waiting").length,
        total: roster.length,
        networks: [...networks.values()],
        students,
        held: [...held.values()],
      };
    },
    forStudent(sessionId, rosterEntryId) {
      const row = record(sessionId, rosterEntryId);
      const window = windowView(sessionId).state;
      if (row && (PRESENT as readonly string[]).includes(row.state)) {
        return { status: "present", at: row.at.toISOString() };
      }
      if (row?.state === "pending" && window === "open") return { status: "pending", at: row.at.toISOString() };
      if (row?.state === "manual-absent") {
        const [held] = undecided(sessionId, rosterEntryId);
        if (held) return { status: "held", at: held.at.toISOString() };
        // Kept absent: scanning again would only raise another hold, so send them to the Lecturer.
        if (latestDecision(sessionId, rosterEntryId) === "kept-absent") return { status: "closed", at: null };
      }
      return { status: window, at: null };
    },

    checkIns(sessionId) {
      return db
        .select()
        .from(attendance)
        .where(eq(attendance.sessionId, sessionId))
        .orderBy(attendance.at)
        .all()
        .map((r) => ({
          rosterEntryId: r.rosterEntryId,
          state: r.state,
          at: r.at.toISOString(),
          ip: r.ip,
          block: r.block,
          deviceId: r.deviceTokenHash?.slice(0, 6) ?? null,
        }));
    },

    heldScans(sessionId) {
      return db
        .select()
        .from(heldScan)
        .where(eq(heldScan.sessionId, sessionId))
        .orderBy(heldScan.at, heldScan.id)
        .all()
        .map((h) => ({
          rosterEntryId: h.rosterEntryId,
          at: h.at.toISOString(),
          ip: h.ip,
          block: h.block,
          deviceId: h.deviceTokenHash.slice(0, 6),
          decision: h.decision,
          decidedAt: h.decidedAt?.toISOString() ?? null,
        }));
    },

    nextMoment(after) {
      const closes = unclosedSince(after).map(midnightOf).filter((m) => m > after);
      return closes.length ? new Date(Math.min(...closes.map((m) => m.getTime()))) : null;
    },

    announce(since, until) {
      for (const w of unclosedSince(since)) {
        const midnight = midnightOf(w);
        if (midnight > since && midnight <= until) changed(w.sessionId, "all", true);
      }
    },
  };
}
