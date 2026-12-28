import { and, asc, eq, isNull, max } from "drizzle-orm";
import type { Clock } from "../clock";
import type { CourseModule } from "../course";
import type { Db } from "../db";
import { DomainError, NotFoundError } from "../errors";
import type { FileStore } from "../files";
import { MAX_SHEET_PAGES, readSheetPayload } from "../../shared/sheet";
import { assignment as assignmentTable, scanPage, sheet as sheetTable } from "./schema";

export const MAX_SCAN_BYTES = 5 * 1024 * 1024;
export const MAX_SCAN_PAGES = 500;

/**
 * Why a page needs the Lecturer: its QR code wasn't read, isn't one of ours, is from another
 * Assignment, or the same page of the same Student is there twice. Null: it's sorted.
 */
export type ScanProblem = "no-code" | "unknown-code" | "other-assignment" | "repeat" | null;

export interface ScanPage {
  id: number;
  problem: ScanProblem;
  /** Whose it is; null until it's placed. */
  rosterEntryId: number | null;
  page: number | null;
  /** With no code read: the Student whose page came just before it, perhaps the other side. */
  suggestedEntryId: number | null;
  /** The Assignment its code is from, when that's another one of this Course. */
  otherAssignment: string | null;
  confirmed: boolean;
}

export interface ScansView {
  /** In the order they were scanned. */
  pages: ScanPage[];
  /** How many pages a Student's sheet has: the highest page number seen. */
  sheetPages: number;
  /** Every Student, with the page numbers not in the pile; all of them when nothing is. */
  students: { rosterEntryId: number; name: string; missing: number[] }[];
  /** Every page is placed, none twice, and the Lecturer has said so. */
  confirmed: boolean;
}

export interface ScanOps {
  /** Adds one page's picture (a JPEG) with what its QR code said, if anything. Nothing counts until confirmed. */
  addScan(assignmentId: number, input: { image: Uint8Array; qr: string | null }): Promise<{ id: number }>;
  scans(assignmentId: number): ScansView;
  scanImage(assignmentId: number, scanId: number): Promise<Uint8Array>;
  /** The Lecturer says whose page it is and which. */
  placeScan(assignmentId: number, scanId: number, to: { rosterEntryId: number; page: number }): ScansView;
  deleteScan(assignmentId: number, scanId: number): Promise<ScansView>;
  /** Deletes every page of the Assignment's. Submissions typed from them stay. */
  deleteScans(assignmentId: number): Promise<ScansView>;
  /** The Lecturer has looked: these pages are these Students'. Refused while any page has a problem. */
  confirmScans(assignmentId: number): ScansView;
}

interface ScanDeps {
  db: Db;
  clock: Clock;
  course: CourseModule;
  files: FileStore;
  assignmentRow(assignmentId: number): typeof assignmentTable.$inferSelect;
  studentOn(courseId: number, rosterEntryId: number): { name: string };
  deleteFiles(hashes: (string | null)[]): Promise<void>;
  lecturerChanged(courseId: number, assignmentId: number): void;
}

const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/** Scanned pages (#128): matched to Students by the QR code on their sheet, and checked by the Lecturer. */
export function createScans(deps: ScanDeps): ScanOps {
  const { db, clock, course, files, assignmentRow, studentOn, deleteFiles, lecturerChanged } = deps;

  const rowsOf = (assignmentId: number) =>
    db.select().from(scanPage).where(eq(scanPage.assignmentId, assignmentId)).orderBy(asc(scanPage.position), asc(scanPage.id)).all();

  function scanRow(assignmentId: number, scanId: number) {
    const row = db.select().from(scanPage).where(eq(scanPage.id, scanId)).get();
    if (!row || row.assignmentId !== assignmentId) throw new NotFoundError("Scan");
    return row;
  }

  function scans(assignmentId: number): ScansView {
    const { courseId } = assignmentRow(assignmentId);
    const rows = rowsOf(assignmentId);
    const key = (r: { rosterEntryId: number | null; page: number | null }) => `${r.rosterEntryId}/${r.page}`;
    const times = new Map<string, number>();
    for (const r of rows) if (r.rosterEntryId !== null) times.set(key(r), (times.get(key(r)) ?? 0) + 1);

    let before: number | null = null;
    const pages = rows.map((r): ScanPage => {
      const other = r.otherAssignmentId === null ? undefined : db.select().from(assignmentTable).where(eq(assignmentTable.id, r.otherAssignmentId)).get();
      const problem: ScanProblem =
        r.rosterEntryId === null
          ? r.otherAssignmentId !== null
            ? "other-assignment"
            : r.code
              ? "unknown-code"
              : "no-code"
          : times.get(key(r))! > 1
            ? "repeat"
            : null;
      const view = {
        id: r.id,
        problem,
        rosterEntryId: r.rosterEntryId,
        page: r.page,
        suggestedEntryId: problem === "no-code" ? before : null,
        // Another Lecturer's or Course's homework is only "another": its title isn't this Course's to show.
        otherAssignment: other && other.courseId === courseId ? other.title : null,
        confirmed: r.confirmedAt !== null,
      };
      before = r.rosterEntryId;
      return view;
    });
    const sheetPages = Math.max(0, ...rows.map((r) => r.page ?? 0));
    const have = new Set(rows.map(key));
    return {
      pages,
      sheetPages,
      students: course.listRoster(courseId).map((e) => ({
        rosterEntryId: e.id,
        name: e.name,
        missing: Array.from({ length: sheetPages }, (_, i) => i + 1).filter((page) => !have.has(key({ rosterEntryId: e.id, page }))),
      })),
      confirmed: pages.length > 0 && pages.every((p) => p.confirmed && p.problem === null),
    };
  }

  return {
    scans,

    async addScan(assignmentId, { image, qr }) {
      const row = assignmentRow(assignmentId);
      if (!course.homeworkOnly(row.courseId)) {
        throw new DomainError("submission.students-hand-in", "Students hand in for themselves in this Course.");
      }
      if (!isJpeg(image)) throw new DomainError("scan.not-a-picture", "That page isn't a picture we can read.");
      if (image.byteLength > MAX_SCAN_BYTES) throw new DomainError("scan.too-big", "That page is over 5 MB. Scan at 200 or 300 dpi.");
      if (rowsOf(assignmentId).length >= MAX_SCAN_PAGES) {
        throw new DomainError("scan.too-many", `An Assignment can have up to ${MAX_SCAN_PAGES} scanned pages.`);
      }
      const read = qr ? readSheetPayload(qr) : null;
      const known = read && db.select().from(sheetTable).where(eq(sheetTable.code, read.code)).get();
      const ours = known?.assignmentId === assignmentId ? known : null;
      const fileHash = await files.put(image);
      const last = db.select({ position: max(scanPage.position) }).from(scanPage).where(eq(scanPage.assignmentId, assignmentId)).get();
      const { id } = db
        .insert(scanPage)
        .values({
          assignmentId,
          position: (last?.position ?? 0) + 1,
          fileHash,
          code: read?.code ?? null,
          rosterEntryId: ours?.rosterEntryId ?? null,
          page: read?.page ?? null,
          otherAssignmentId: known && !ours ? known.assignmentId : null,
          createdAt: clock.now(),
        })
        .returning({ id: scanPage.id })
        .get();
      // No notice for each page of a pile: the page that uploads refetches when it's done.
      return { id };
    },

    async scanImage(assignmentId, scanId) {
      const bytes = await files.get(scanRow(assignmentId, scanId).fileHash);
      if (!bytes) throw new NotFoundError("Scan");
      return bytes;
    },

    placeScan(assignmentId, scanId, { rosterEntryId, page }) {
      const { courseId } = assignmentRow(assignmentId);
      scanRow(assignmentId, scanId);
      studentOn(courseId, rosterEntryId);
      if (!Number.isInteger(page) || page < 1 || page > MAX_SHEET_PAGES) {
        throw new DomainError("scan.bad-page", `Give a page number from 1 to ${MAX_SHEET_PAGES}.`);
      }
      db.update(scanPage)
        .set({ rosterEntryId, page, otherAssignmentId: null, confirmedAt: null })
        .where(eq(scanPage.id, scanId))
        .run();
      lecturerChanged(courseId, assignmentId);
      return scans(assignmentId);
    },

    async deleteScan(assignmentId, scanId) {
      const { courseId } = assignmentRow(assignmentId);
      const { fileHash } = scanRow(assignmentId, scanId);
      db.delete(scanPage).where(eq(scanPage.id, scanId)).run();
      await deleteFiles([fileHash]);
      lecturerChanged(courseId, assignmentId);
      return scans(assignmentId);
    },

    async deleteScans(assignmentId) {
      const { courseId } = assignmentRow(assignmentId);
      const gone = db.delete(scanPage).where(eq(scanPage.assignmentId, assignmentId)).returning({ fileHash: scanPage.fileHash }).all();
      await deleteFiles(gone.map((r) => r.fileHash));
      lecturerChanged(courseId, assignmentId);
      return scans(assignmentId);
    },

    confirmScans(assignmentId) {
      const { courseId } = assignmentRow(assignmentId);
      const { pages } = scans(assignmentId);
      const left = pages.filter((p) => p.problem !== null).length;
      if (pages.length === 0) throw new DomainError("scan.none", "There are no scanned pages yet.");
      if (left > 0) {
        throw new DomainError("scan.unsorted", left === 1 ? "1 page still needs sorting." : `${left} pages still need sorting.`);
      }
      db.update(scanPage)
        .set({ confirmedAt: clock.now() })
        .where(and(eq(scanPage.assignmentId, assignmentId), isNull(scanPage.confirmedAt)))
        .run();
      lecturerChanged(courseId, assignmentId);
      return scans(assignmentId);
    },
  };
}
