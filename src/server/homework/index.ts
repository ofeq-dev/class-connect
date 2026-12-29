import { randomInt } from "node:crypto";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, or } from "drizzle-orm";
import type { Clock } from "../clock";
import type { CourseModule } from "../course";
import type { Db } from "../db";
import { DomainError, NotFoundError } from "../errors";
import { deleteUnusedFiles, type FileStore } from "../files";
import type { Jobs, JobStatus } from "../jobs";
import type { LiveEvents } from "../live-events";
import type { LlmGateway } from "../llm";
import { draftCriteria as draftCriteriaTask } from "./draft-criteria-task";
import { readPdf } from "./pdf";
import {
  CRITERIA_LIMITS,
  FULL_GRADE,
  isLevel,
  isPoints,
  levelOfPoints,
  sumPoints,
  surpriseOf,
  usualGrade,
  type Level,
  type Surprise,
} from "../../shared/homework";
import { draftRubric as draftRubricTask, type RubricDraft } from "./draft-rubric-task";
import { MAX_SHEET_PAGES, SHEET_ALPHABET, SHEET_CODE_LENGTH } from "../../shared/sheet";
import { createHelp } from "./help";
import { createScans, type ScanOps } from "./scans";
import { registerReviewRunJobs } from "./review-run-jobs";
import {
  assignment as assignmentTable,
  classSummary as classSummaryTable,
  criterion,
  helpOffer,
  helpRequest,
  review as reviewTable,
  reviewJob,
  reviewLevel,
  reviewRun,
  scanPage,
  sheet as sheetTable,
  similarityPair,
  submission as submissionTable,
} from "./schema";

export { LEVELS, reviewSubmission, type Level, type ReviewSubmissionInput } from "./review-task";
/** The LLM tasks, for the fake adapter's rehearsal fixtures (validated with the same schemas). */
export { classSummary, type ClassSummaryInput } from "./class-summary-task";
export { draftCriteria, type DraftCriteriaInput } from "./draft-criteria-task";
export { draftRubric, type DraftRubricInput } from "./draft-rubric-task";
export { MAX_SCAN_BYTES, type ScanPage, type ScanProblem, type ScansView } from "./scans";
export { gradeSubmission, type GradeSubmissionInput } from "./grade-task";

export const MAX_PDF_BYTES = 10 * 1024 * 1024;

/** A Criterion as sent; points and guidance count only on a graded Assignment. */
export interface CriterionInput {
  label: string;
  points?: number;
  guidance?: string;
}

export interface AssignmentInput {
  title: string;
  instructions: string;
  /** An instant (ISO 8601). */
  dueAt: string;
  /** The Criteria in order, as labels or with points; ones with a blank label are ignored. */
  criteria: (string | CriterionInput)[];
  /** Graded out of 100: every Criterion then needs points, adding up to 100. */
  graded?: boolean;
  /** The answer key and notes the review run follows on a graded Assignment; never shown to Students. */
  gradingNotes?: string;
}

export interface Criterion {
  id: number;
  label: string;
  /** The most points it can earn; null unless the Assignment is graded. */
  maxPoints: number | null;
}

/** With what earns the points, which only the Lecturer sees. */
export interface LecturerCriterion extends Criterion {
  guidance: string;
}

export interface Assignment {
  id: number;
  courseId: number;
  title: string;
  instructions: string;
  dueAt: string;
  graded: boolean;
  criteria: Criterion[];
}

/**
 * Open until the due date, then Past due. Ready to share once every on-time Submission has a
 * Review and no review run is going, then Reviews shared (Help matching doesn't change it).
 */
export type AssignmentState = "open" | "past-due" | "ready-to-share" | "shared";

/** A Student never sees Ready to share: for them it's still Past due until Share reviews. */
export type StudentAssignmentState = Exclude<AssignmentState, "ready-to-share">;

export type LecturerAssignmentState = AssignmentState;

export { MAX_MATCHES_PER_HELPER } from "./help";
/** Two days after Share reviews, unless the Lecturer picks another match deadline. */
export const DEFAULT_MATCH_DELAY_MS = 2 * 24 * 60 * 60 * 1000;
/** Students see the class summary only when at least this many Reviews went into it. */
export const MIN_CLASS_SUMMARY_REVIEWS = 5;

export interface ReviewLevel {
  criterionId: number;
  level: Level;
  /** On a graded Assignment only, and then the level follows from them. */
  points: number | null;
  evidence: string;
  feedback: string;
}

/**
 * A Review level as the Lecturer sends it. Ungraded, the level is checked against LEVELS; graded,
 * the points are what count and the level is worked out from them.
 */
export type ReviewLevelInput = Omit<ReviewLevel, "level" | "points"> & { level?: string; points?: number | null };

/** not-started (no run has included it), queued / running / failed (its job), drafted (a Review exists). */
export type ReviewStatus = "not-started" | "queued" | "running" | "failed" | "drafted";

export interface LecturerReview {
  status: ReviewStatus;
  /** The failed job's error, for the Retry row. */
  error: string | null;
  /** Who wrote the Review first; null without one. */
  author: "ai" | "lecturer" | null;
  editedAt: string | null;
  /** When the Lecturer saved it or clicked Looks right; null while it's an automatic draft. */
  checkedAt: string | null;
  /** When the Student could first see it: at Share reviews, or on its own for a Late one after it. */
  releasedAt: string | null;
  /** One per Criterion, in the Criteria's order; empty without a Review. */
  levels: ReviewLevel[];
  /** Out of 100: the sum of the points, unless overridden. Null without a Review or when not graded. */
  grade: number | null;
  /** The Lecturer's own grade in place of the sum. */
  gradeOverride: number | null;
  /** The Student's usual grade, from earlier Checked Reviews of this Course; null with too few. */
  usualGrade: number | null;
  /** The grade is far from the Student's usual one, so it is worth a look. Never shown to Students. */
  surprise: Surprise | null;
}

export interface ReviewRunView {
  /** Drafts settled (written or failed for good), of the run's Submissions; counted from job rows. */
  done: number;
  total: number;
  failed: number;
  /** The latest review.compare job's status, null until the drafts settle. */
  compare: JobStatus | null;
  /** The latest review.classSummary job's status, null until compare finishes. */
  classSummary: JobStatus | null;
  /** The comparison's or the class summary's error when it failed. */
  error: string | null;
}

/** For the Lecturer only. */
export interface SimilarPair {
  a: { submissionId: number; studentName: string };
  b: { submissionId: number; studentName: string };
  score: number;
  fingerprintOverlap: number;
  /** Null when the embedding call failed on its last attempt; the score is then the fingerprints'. */
  embeddingSimilarity: number | null;
  /** The overlapping passages side by side. */
  passages: { a: string; b: string }[];
}

/**
 * Anonymised: counts per Criterion and common mistakes. The counts are from the Reviews when the
 * run wrote it, then from the Reviews shared at Share reviews, after which it stays as it is.
 */
export interface ClassSummary {
  reviewCount: number;
  counts: { criterionId: number; label: string; notYet: number; partly: number; secure: number }[];
  commonMistakes: string[];
}

export interface LecturerSubmission {
  id: number;
  rosterEntryId: number;
  studentName: string;
  studentId: string;
  submittedAt: string;
  late: boolean;
  /** The Lecturer handed it in for them. */
  byLecturer: boolean;
  fileName: string | null;
  /** The pasted or extracted text, for reviewing by hand. */
  text: string;
  review: LecturerReview;
}

export interface StudentRef {
  rosterEntryId: number;
  name: string;
}

/** For the Lecturer only: every Help request, offer and match of the Assignment. */
export interface LecturerHelp {
  /** Oldest first. */
  requests: {
    id: number;
    criterionId: number;
    criterion: string;
    student: StudentRef;
    level: Level;
    createdAt: string;
    helper: StudentRef | null;
  }[];
  /** Oldest first. */
  offers: { id: number; criterionId: number; criterion: string; student: StudentRef; createdAt: string; matched: StudentRef[] }[];
  /** In Criteria order. */
  matches: { criterionId: number; criterion: string; student: StudentRef; helper: StudentRef }[];
}

/**
 * A Student's Help on one Criterion. Before matching they can ask (Not yet / Partly) or offer
 * (Got it); after it they see who they're paired with, "No Helper this time", or a thank-you.
 * Nobody else's level is ever in it.
 */
export type HelpState =
  | { kind: "can-ask" }
  | { kind: "can-offer" }
  | { kind: "asked" }
  | { kind: "offered" }
  | { kind: "paired"; with: string[] }
  | { kind: "no-helper" }
  | { kind: "thanks" }
  | { kind: "closed" };

/** Reviews the Lecturer has checked, of every Submission (reviewed or not). */
export interface CheckedCount {
  checked: number;
  of: number;
}

export interface LecturerAssignment extends Assignment {
  criteria: LecturerCriterion[];
  gradingNotes: string;
  /** The Lecturer's own blank sheet, if they uploaded one; else the instructions are printed. */
  sheet: { fileName: string } | null;
  state: LecturerAssignmentState;
  /** A review run's drafts, comparison or class summary are still going. */
  reviewing: boolean;
  checked: CheckedCount;
  /** Reviews that are still unchecked automatic drafts; Share reviews asks first when there are any. */
  unchecked: number;
  /**
   * Once the first review run starts (or a Review is written by hand) the Criteria can't change;
   * discardReviews unlocks them until Share reviews, after which they're locked for good.
   */
  criteriaLocked: boolean;
  /** Oldest first. */
  submissions: LecturerSubmission[];
  /** The latest review run, or null before the first. */
  reviewRun: ReviewRunView | null;
  /** Above the similarity threshold, highest score first. Never shown to Students. */
  similarPairs: SimilarPair[];
  classSummary: ClassSummary | null;
  releasedAt: string | null;
  matchDeadline: string | null;
  matchedAt: string | null;
  /** Why Share reviews is refused right now; null when it can go ahead, or once shared. */
  releaseBlocker: string | null;
  help: LecturerHelp;
}

export interface AssignmentRow {
  id: number;
  title: string;
  graded: boolean;
  dueAt: string;
  state: LecturerAssignmentState;
  reviewing: boolean;
  submissionCount: number;
  checked: CheckedCount;
  /** The latest review run's `n of m`, or null before the first. */
  reviewRun: { done: number; total: number } | null;
}

/** Pasted text, or a PDF whose text is extracted in the app. */
export type SubmissionInput = { text: string } | { pdf: Uint8Array; fileName: string };

export interface StudentSubmission {
  text: string;
  /** The PDF in the File store; null for pasted text. */
  fileHash: string | null;
  fileName: string | null;
  submittedAt: string;
  late: boolean;
}

/** The Student's own shared Review. */
export interface StudentReview {
  levels: (ReviewLevel & { label: string })[];
  /** Out of 100; null when the Assignment isn't graded. */
  grade: number | null;
}

export interface StudentAssignment extends Assignment {
  state: StudentAssignmentState;
  submission: StudentSubmission | null;
  /** Until the due date a Student can hand in or replace; after it only a first, Late, Submission. */
  canReplace: boolean;
  /** Their own Review once shared; never anyone else's. */
  review: StudentReview | null;
  /** After Share reviews, when at least MIN_CLASS_SUMMARY_REVIEWS Reviews went into it. */
  classSummary: Omit<ClassSummary, "reviewCount"> | null;
  /** True after Share reviews when the class summary is held back for having too few Reviews. */
  classSummaryHidden: boolean;
  /** One per Criterion once the Student's own Review is shared; empty before. */
  help: { criterionId: number; label: string; state: HelpState }[];
  /** When matching runs unless the Lecturer matches first; null before Share reviews. */
  matchDeadline: string | null;
}

export interface StudentAssignmentRow {
  id: number;
  title: string;
  dueAt: string;
  state: StudentAssignmentState;
  submitted: boolean;
  late: boolean;
}

export interface HomeworkModule extends ScanOps {
  /**
   * Creates an Assignment, or edits the given one. 3–5 Criteria, or 1–10 with points adding up to
   * 100 when graded, else refused. Once the Criteria are locked nothing Reviews are judged by can
   * change (Criteria, points, guidance, notes, graded or not); after Share reviews nothing can.
   */
  setAssignment(courseId: number, input: AssignmentInput, assignmentId?: number): LecturerAssignment;
  /** Asks the LLM to propose 3–5 Criteria from the instructions, for the Lecturer to edit. Saves nothing. */
  draftCriteria(courseId: number, input: { title: string; instructions: string }): Promise<string[]>;
  /** The same for a graded Assignment: Criteria with points adding up to 100, and guidance. */
  draftRubric(courseId: number, input: { title: string; instructions: string; gradingNotes: string }): Promise<RubricDraft["criteria"]>;
  lecturerView(assignmentId: number): LecturerAssignment;
  /**
   * The questions on a blank sheet, for the Lecturer to correct, and its number of pages. The text is
   * "" when the PDF is only pictures; it can still be printed. Saves nothing.
   */
  readSheet(pdf: Uint8Array): Promise<{ text: string; pages: number }>;
  /** Keeps this PDF as the Assignment's blank sheet, in place of any before. */
  attachSheet(assignmentId: number, input: { pdf: Uint8Array; fileName: string }): Promise<LecturerAssignment>;
  removeSheet(assignmentId: number): Promise<LecturerAssignment>;
  sheetFile(assignmentId: number): Promise<{ fileName: string; bytes: Uint8Array }>;
  /** Every Student on the Roster with the code for their printed sheet, made the first time and then kept. */
  sheetCodes(assignmentId: number): { rosterEntryId: number; name: string; code: string }[];
  /** Whose sheet has this code, and for which Assignment; null for an unknown one. */
  findSheet(code: string): { assignmentId: number; rosterEntryId: number } | null;
  /** One row per Assignment of the Course, by due date, for the Course page. */
  forCourse(courseId: number): AssignmentRow[];
  /**
   * A Student's one Submission, replaceable until the due date. After it a first Submission is
   * still accepted and reads as Late; a replacement is refused.
   */
  submit(assignmentId: number, rosterEntryId: number, input: SubmissionInput): Promise<StudentSubmission>;
  /**
   * The Lecturer hands in a Student's work for them, in a Homework only Course, at any time. It
   * replaces what they had, unless that has a Review or one is being drafted.
   */
  handInFor(assignmentId: number, rosterEntryId: number, input: SubmissionInput): Promise<LecturerAssignment>;
  /** Deletes a Submission the Lecturer handed in, with its Review. Refused while a run is going. */
  removeSubmission(assignmentId: number, submissionId: number): Promise<LecturerAssignment>;
  studentView(assignmentId: number, rosterEntryId: number): StudentAssignment;
  /** The PDF a Student handed in, for them to open again; 404 for pasted text. */
  submissionFile(assignmentId: number, rosterEntryId: number): Promise<{ fileName: string; bytes: Uint8Array }>;
  /** The Course's Assignments for the Student app's Today list, by due date. */
  forStudent(courseId: number, rosterEntryId: number): StudentAssignmentRow[];
  /**
   * After the due date, or at any time in a Homework only Course: queues one `review.submission` job per Submission without a Review. The
   * job settling the run's last draft queues `review.compare`, which queues `review.classSummary`.
   */
  startReviewRun(assignmentId: number): LecturerAssignment;
  /** Queues a failed draft again with fresh attempts. */
  retryReview(assignmentId: number, submissionId: number): LecturerAssignment;
  /** Queues the latest run's failed comparison or class summary again with fresh attempts. */
  retryReviewRun(assignmentId: number): LecturerAssignment;
  /**
   * The Lecturer's Review of a Submission: a level, evidence and feedback for every Criterion.
   * Edits a draft, or writes one by hand (e.g. for a failed draft). On a graded Assignment it's
   * points instead of a level, and `gradeOverride` replaces their sum as the grade.
   */
  editReview(
    assignmentId: number,
    submissionId: number,
    levels: ReviewLevelInput[],
    options?: { gradeOverride?: number | null },
  ): LecturerAssignment;
  /** Looks right: marks an automatic draft Checked as it is. */
  checkReview(assignmentId: number, submissionId: number): LecturerAssignment;
  /**
   * Edit Criteria: deletes every Review, review run, similarity pair and the class summary, which
   * unlocks the Criteria so they can change and be reviewed again. Refused while a run is going
   * and after Share reviews.
   */
  discardReviews(assignmentId: number): LecturerAssignment;
  /**
   * Share reviews: publishes every Review and the class summary at once and opens Help until the
   * match deadline (an instant; default two days on), when `help.match` runs. Refused before the
   * due date, while a run is going, while an on-time Submission has no Review, and a second time.
   * With unchecked automatic drafts it's refused (`share.unchecked`) unless `shareUnchecked`.
   */
  release(assignmentId: number, matchDeadline?: string, options?: { shareUnchecked?: boolean }): LecturerAssignment;
  /** After Share reviews, a Late Submission's Review goes to its Student on its own. */
  releaseReview(assignmentId: number, submissionId: number): LecturerAssignment;
  /** A Help request on a Criterion where the Student's shared level is Not yet or Partly, until matching. */
  requestHelp(assignmentId: number, criterionId: number, rosterEntryId: number): StudentAssignment;
  /** A Helper's offer on a Criterion where the Student's shared level is Got it, until matching. */
  offerHelp(assignmentId: number, criterionId: number, rosterEntryId: number): StudentAssignment;
  /** Queues `help.match` now; the deadline job then does nothing. Refused before Share reviews and after matching. */
  matchNow(assignmentId: number): LecturerAssignment;
  /**
   * Deletes the Course's Assignments with everything under them and their jobs, and the
   * Submission files no other Submission uses (the demo seed's --replace).
   */
  deleteCourseData(courseId: number): Promise<void>;
  /**
   * Deletes a Student's Submissions with their Reviews, similarity pairs and queued review jobs,
   * and their Help requests, offers and matches, before their Roster entry goes. Class summaries
   * already made stay as they are; their files go when no other Submission uses them.
   */
  deleteStudentData(rosterEntryId: number): Promise<void>;
}

export interface HomeworkDeps {
  db: Db;
  clock: Clock;
  course: CourseModule;
  llm: LlmGateway;
  files: FileStore;
  events: LiveEvents;
  jobs: Jobs;
}

export function createHomeworkModule({ db, clock, course, llm, files, events, jobs }: HomeworkDeps): HomeworkModule {
  const changed = (courseId: number, assignmentId: number, audience: "all" | "lecturer" = "all") =>
    events.publish(courseId, audience, { type: "assignment.changed", id: assignmentId });

  const stateOf = (dueAt: Date): "open" | "past-due" => (clock.now() < dueAt ? "open" : "past-due");

  function assignmentRow(assignmentId: number) {
    const row = db.select().from(assignmentTable).where(eq(assignmentTable.id, assignmentId)).get();
    if (!row) throw new NotFoundError("Assignment");
    return row;
  }

  function criteriaOf(assignmentId: number): LecturerCriterion[] {
    return db
      .select({ id: criterion.id, label: criterion.label, maxPoints: criterion.maxPoints, guidance: criterion.guidance })
      .from(criterion)
      .where(eq(criterion.assignmentId, assignmentId))
      .orderBy(asc(criterion.position))
      .all();
  }

  /** What Students may see too: no guidance, no notes. */
  function toAssignment(row: typeof assignmentTable.$inferSelect): Assignment {
    return {
      id: row.id,
      courseId: row.courseId,
      title: row.title,
      instructions: row.instructions,
      dueAt: row.dueAt.toISOString(),
      graded: row.graded,
      criteria: criteriaOf(row.id).map(({ id, label, maxPoints }) => ({ id, label, maxPoints })),
    };
  }

  function read(input: AssignmentInput) {
    const title = input.title.trim();
    if (!title) throw new DomainError("assignment.no-title", "Give the Assignment a title.");
    const dueAt = new Date(input.dueAt);
    if (!input.dueAt || Number.isNaN(dueAt.getTime())) {
      throw new DomainError("assignment.bad-due-date", "Give the Assignment a due date.");
    }
    const graded = input.graded === true;
    const criteria = input.criteria
      .map((c) => (typeof c === "string" ? { label: c } : c) as CriterionInput)
      .map((c) => ({
        label: c.label.trim(),
        maxPoints: graded ? (c.points ?? 0) : null,
        guidance: graded ? (c.guidance ?? "").trim() : "",
      }))
      .filter((c) => c.label);
    const { min, max } = CRITERIA_LIMITS[graded ? "graded" : "levels"];
    if (criteria.length < min || criteria.length > max) {
      throw new DomainError(
        "assignment.criteria-count",
        `${graded ? "A graded" : "An"} Assignment needs ${min}–${max} Criteria; this has ${criteria.length}.`,
      );
    }
    if (graded) {
      const bad = criteria.find((c) => !Number.isInteger(c.maxPoints) || c.maxPoints! < 1);
      if (bad) throw new DomainError("assignment.bad-points", `Give "${bad.label}" a whole number of points, at least 1.`);
      const total = criteria.reduce((sum, c) => sum + c.maxPoints!, 0);
      if (total !== FULL_GRADE) {
        throw new DomainError("assignment.points-total", `The points must add up to ${FULL_GRADE}; these add up to ${total}.`);
      }
    }
    return {
      title,
      instructions: input.instructions.trim(),
      dueAt,
      criteria,
      graded,
      gradingNotes: graded ? (input.gradingNotes ?? "").trim() : "",
    };
  }

  /** The Roster entry, which must be on the Assignment's Course. */
  function studentOn(courseId: number, rosterEntryId: number) {
    const entry = course.listRoster(courseId).find((e) => e.id === rosterEntryId);
    if (!entry) throw new NotFoundError("Student");
    return entry;
  }

  const submissionRow = (assignmentId: number, rosterEntryId: number) =>
    db
      .select()
      .from(submissionTable)
      .where(and(eq(submissionTable.assignmentId, assignmentId), eq(submissionTable.rosterEntryId, rosterEntryId)))
      .get();

  const isLate = (s: typeof submissionTable.$inferSelect, dueAt: Date) => !s.byLecturer && s.submittedAt >= dueAt;

  const toStudentSubmission = (
    s: typeof submissionTable.$inferSelect,
    dueAt: Date,
  ): StudentSubmission => ({
    text: s.text,
    fileHash: s.fileHash,
    fileName: s.fileName,
    submittedAt: s.submittedAt.toISOString(),
    late: isLate(s, dueAt),
  });

  async function readSubmission(input: SubmissionInput) {
    if ("pdf" in input) {
      if (input.pdf.byteLength > MAX_PDF_BYTES) {
        throw new DomainError("submission.too-big", "That PDF is over 10 MB. Try a smaller file or paste your work.");
      }
      const extracted = await readPdf(input.pdf);
      if (extracted === null) throw new DomainError("submission.bad-pdf", "That file isn't a PDF we can read.");
      const text = extracted.text.trim();
      if (!text) {
        throw new DomainError("submission.empty-pdf", "No text could be read from that PDF. Paste your work instead.");
      }
      return { text, fileHash: await files.put(input.pdf), fileName: input.fileName.trim() || "submission.pdf" };
    }
    const text = input.text.trim();
    if (!text) throw new DomainError("submission.empty", "Write or paste your work first.");
    return { text, fileHash: null, fileName: null };
  }

  // ---- Review run -------------------------------------------------------------------------

  const latestRun = (assignmentId: number) =>
    db
      .select()
      .from(reviewRun)
      .where(eq(reviewRun.assignmentId, assignmentId))
      .orderBy(desc(reviewRun.id))
      .limit(1)
      .get();

  const runJobIds = (runId: number) =>
    db
      .select({ jobId: reviewJob.jobId })
      .from(reviewJob)
      .where(eq(reviewJob.runId, runId))
      .all()
      .map((r) => r.jobId);

  function runProgress(runId: number): { done: number; total: number; failed: number; unsettled: number } {
    const tally = jobs.tally(runJobIds(runId));
    return {
      done: tally.done + tally.failed,
      total: tally.total,
      failed: tally.failed,
      unsettled: tally.queued + tally.running,
    };
  }

  const jobStatus = (jobId: number | null): JobStatus | null => (jobId ? jobs.read(jobId).status : null);
  const busy = (status: JobStatus | null) => status === "queued" || status === "running";

  /** reviewing while any draft, the comparison or the class summary is still to run. */
  function runState(run: typeof reviewRun.$inferSelect | undefined): "reviewing" | "reviewed" | null {
    if (!run) return null;
    if (runProgress(run.id).unsettled > 0) return "reviewing";
    if (busy(jobStatus(run.compareJobId)) || busy(jobStatus(run.classSummaryJobId))) return "reviewing";
    return "reviewed";
  }

  function lecturerStateOf(row: typeof assignmentTable.$inferSelect): LecturerAssignmentState {
    if (row.releasedAt) return "shared";
    if (stateOf(row.dueAt) === "open") return "open";
    return releaseBlocker(row) === null ? "ready-to-share" : "past-due";
  }

  const studentStateOf = (row: typeof assignmentTable.$inferSelect): StudentAssignmentState =>
    row.releasedAt ? "shared" : stateOf(row.dueAt);

  /** Why Share reviews can't go ahead now, or null when it can (and once it has). */
  function releaseBlocker(row: typeof assignmentTable.$inferSelect): string | null {
    if (row.releasedAt) return null;
    if (stateOf(row.dueAt) === "open") return "Reviews can be shared after the due date.";
    if (runState(latestRun(row.id)) === "reviewing") return "Wait for the review run to finish.";
    const missing = db
      .select({ id: submissionTable.id })
      .from(submissionTable)
      .leftJoin(reviewTable, eq(reviewTable.submissionId, submissionTable.id))
      .where(
        and(
          eq(submissionTable.assignmentId, row.id),
          or(eq(submissionTable.byLecturer, true), lt(submissionTable.submittedAt, row.dueAt)),
          isNull(reviewTable.id),
        ),
      )
      .all().length;
    if (missing === 0) return null;
    return missing === 1
      ? "1 Submission handed in on time has no Review yet. Retry it or write it by hand."
      : `${missing} Submissions handed in on time have no Review yet. Retry them or write them by hand.`;
  }

  /** Not yet / Partly / Got it counts per Criterion over the given Reviews' levels. */
  function countLevels(criteria: Criterion[], reviews: ReviewLevel[][]) {
    return criteria.map((c) => {
      const count = { criterionId: c.id, notYet: 0, partly: 0, secure: 0 };
      for (const review of reviews) {
        const level = review.find((l) => l.criterionId === c.id)?.level;
        if (level === "not-yet") count.notYet++;
        else if (level === "partly") count.partly++;
        else if (level === "secure") count.secure++;
      }
      return count;
    });
  }

  /** Each Submission's Review with its levels in Criteria order. */
  function reviewsOf(submissionIds: number[], criteria: Criterion[]) {
    const out = new Map<number, { review: typeof reviewTable.$inferSelect; levels: ReviewLevel[] }>();
    if (submissionIds.length === 0) return out;
    const reviews = db.select().from(reviewTable).where(inArray(reviewTable.submissionId, submissionIds)).all();
    if (reviews.length === 0) return out;
    const position = new Map(criteria.map((c, i) => [c.id, i]));
    const levels = db
      .select()
      .from(reviewLevel)
      .where(inArray(reviewLevel.reviewId, reviews.map((r) => r.id)))
      .all();
    for (const review of reviews) {
      out.set(review.submissionId, {
        review,
        levels: levels
          .filter((l) => l.reviewId === review.id && position.has(l.criterionId))
          .sort((a, b) => position.get(a.criterionId)! - position.get(b.criterionId)!)
          .map((l) => ({
            criterionId: l.criterionId,
            level: l.level as Level,
            points: l.points,
            evidence: l.evidence,
            feedback: l.feedback,
          })),
      });
    }
    return out;
  }

  const gradeOf = (written: { review: typeof reviewTable.$inferSelect; levels: ReviewLevel[] }) =>
    written.review.gradeOverride ?? sumPoints(written.levels);

  /** Each Student's Checked grades on this Course's graded Assignments due before this one. */
  function earlierGrades(row: typeof assignmentTable.$inferSelect) {
    const out = new Map<number, number[]>();
    const reviewed = db
      .select({ rosterEntryId: submissionTable.rosterEntryId, override: reviewTable.gradeOverride, reviewId: reviewTable.id })
      .from(reviewTable)
      .innerJoin(submissionTable, eq(submissionTable.id, reviewTable.submissionId))
      .innerJoin(assignmentTable, eq(assignmentTable.id, submissionTable.assignmentId))
      .where(
        and(
          eq(assignmentTable.courseId, row.courseId),
          eq(assignmentTable.graded, true),
          lt(assignmentTable.dueAt, row.dueAt),
          isNotNull(reviewTable.checkedAt),
        ),
      )
      .all();
    if (reviewed.length === 0) return out;
    const points = new Map<number, { points: number | null }[]>();
    for (const l of db
      .select({ reviewId: reviewLevel.reviewId, points: reviewLevel.points })
      .from(reviewLevel)
      .where(inArray(reviewLevel.reviewId, reviewed.map((r) => r.reviewId)))
      .all()) {
      points.set(l.reviewId, [...(points.get(l.reviewId) ?? []), l]);
    }
    for (const r of reviewed) {
      const grade = r.override ?? sumPoints(points.get(r.reviewId) ?? []);
      out.set(r.rosterEntryId, [...(out.get(r.rosterEntryId) ?? []), grade]);
    }
    return out;
  }

  /** Each Submission's newest review.submission job. */
  function latestJobs(submissionIds: number[]) {
    const out = new Map<number, number>();
    if (submissionIds.length === 0) return out;
    for (const r of db
      .select({ submissionId: reviewJob.submissionId, jobId: reviewJob.jobId })
      .from(reviewJob)
      .where(inArray(reviewJob.submissionId, submissionIds))
      .orderBy(asc(reviewJob.id))
      .all()) {
      out.set(r.submissionId, r.jobId);
    }
    return out;
  }

  function lecturerView(assignmentId: number): LecturerAssignment {
    const row = assignmentRow(assignmentId);
    const assignment = toAssignment(row);
    const roster = new Map(course.listRoster(row.courseId).map((e) => [e.id, e]));
    const rows = db
      .select()
      .from(submissionTable)
      .where(eq(submissionTable.assignmentId, assignmentId))
      .orderBy(asc(submissionTable.submittedAt))
      .all();
    const ids = rows.map((s) => s.id);
    const reviews = reviewsOf(ids, assignment.criteria);
    const jobIds = latestJobs(ids);
    const earlier = row.graded ? earlierGrades(row) : null;
    const submissions = rows.map((s) => {
      const written = reviews.get(s.id);
      const jobId = jobIds.get(s.id);
      const job = jobId ? jobs.read(jobId) : null;
      const grade = written && row.graded ? gradeOf(written) : null;
      const usual = usualGrade(earlier?.get(s.rosterEntryId) ?? []);
      const grading = {
        grade,
        gradeOverride: written?.review.gradeOverride ?? null,
        usualGrade: usual,
        surprise: grade === null ? null : surpriseOf(grade, usual),
      };
      const review: LecturerReview = written
        ? {
            status: "drafted",
            error: null,
            author: written.review.author as "ai" | "lecturer",
            editedAt: written.review.editedAt?.toISOString() ?? null,
            checkedAt: written.review.checkedAt?.toISOString() ?? null,
            releasedAt: written.review.releasedAt?.toISOString() ?? null,
            levels: written.levels,
            ...grading,
          }
        : {
            status: job && job.status !== "done" ? job.status : "not-started",
            error: job?.status === "failed" ? job.error : null,
            author: null,
            editedAt: null,
            checkedAt: null,
            releasedAt: null,
            levels: [],
            ...grading,
          };
      return {
        id: s.id,
        rosterEntryId: s.rosterEntryId,
        studentName: roster.get(s.rosterEntryId)?.name ?? "Unknown Student",
        studentId: roster.get(s.rosterEntryId)?.studentId ?? "",
        submittedAt: s.submittedAt.toISOString(),
        late: isLate(s, row.dueAt),
        byLecturer: s.byLecturer,
        fileName: s.fileName,
        text: s.text,
        review,
      };
    });
    const run = latestRun(assignmentId);
    let reviewRunView: ReviewRunView | null = null;
    if (run) {
      const { done, total, failed } = runProgress(run.id);
      const compare = run.compareJobId ? jobs.read(run.compareJobId) : null;
      const summary = run.classSummaryJobId ? jobs.read(run.classSummaryJobId) : null;
      const error = compare?.status === "failed" ? compare.error : summary?.status === "failed" ? summary.error : null;
      reviewRunView = {
        done,
        total,
        failed,
        compare: compare?.status ?? null,
        classSummary: summary?.status ?? null,
        error,
      };
    }
    const names = new Map(submissions.map((s) => [s.id, s.studentName]));
    const similarPairs = db
      .select()
      .from(similarityPair)
      .where(eq(similarityPair.assignmentId, assignmentId))
      .orderBy(desc(similarityPair.score))
      .all()
      .map((p) => ({
        a: { submissionId: p.submissionAId, studentName: names.get(p.submissionAId) ?? "Unknown Student" },
        b: { submissionId: p.submissionBId, studentName: names.get(p.submissionBId) ?? "Unknown Student" },
        score: p.score,
        fingerprintOverlap: p.fingerprintOverlap,
        embeddingSimilarity: p.embeddingSimilarity,
        passages: JSON.parse(p.passages) as SimilarPair["passages"],
      }));
    const drafts = submissions.filter((s) => s.review.status === "drafted");
    const checked = drafts.filter((s) => s.review.checkedAt !== null).length;
    return {
      ...assignment,
      criteria: criteriaOf(row.id),
      gradingNotes: row.gradingNotes,
      sheet: row.sheetFileHash ? { fileName: row.sheetFileName ?? "sheet.pdf" } : null,
      state: lecturerStateOf(row),
      reviewing: runState(run) === "reviewing",
      checked: { checked, of: submissions.length },
      unchecked: drafts.length - checked,
      criteriaLocked: criteriaLocked(row, run),
      submissions,
      reviewRun: reviewRunView,
      similarPairs,
      classSummary: readClassSummary(assignment),
      releasedAt: row.releasedAt?.toISOString() ?? null,
      matchDeadline: row.matchDeadline?.toISOString() ?? null,
      matchedAt: row.matchedAt?.toISOString() ?? null,
      releaseBlocker: releaseBlocker(row),
      help: lecturerHelp(assignment, roster),
    };
  }

  function readClassSummary(assignment: Assignment): ClassSummary | null {
    const row = db.select().from(classSummaryTable).where(eq(classSummaryTable.assignmentId, assignment.id)).get();
    if (!row) return null;
    const stored = JSON.parse(row.counts) as { reviewCount: number; perCriterion: Omit<ClassSummary["counts"][number], "label">[] };
    const labels = new Map(assignment.criteria.map((c) => [c.id, c.label]));
    return {
      reviewCount: stored.reviewCount,
      counts: stored.perCriterion
        .filter((c) => labels.has(c.criterionId))
        .map((c) => ({ ...c, label: labels.get(c.criterionId)! })),
      commonMistakes: JSON.parse(row.commonMistakes) as string[],
    };
  }

  // ---- Help (help.ts) and the review run's jobs (review-run-jobs.ts) ------------------------

  const lecturerChanged = (courseId: number, assignmentId: number) => changed(courseId, assignmentId, "lecturer");

  function publishProgress(courseId: number, assignmentId: number, runId: number) {
    const { done, total } = runProgress(runId);
    events.publish(courseId, "lecturer", { type: "job.progress", id: assignmentId, progress: { done, total } });
  }

  /**
   * Replaces a Submission's Review levels, making the Review if there is none. The Lecturer's
   * save checks it; an automatic draft is unchecked.
   */
  function writeReview(
    submissionId: number,
    levels: ReviewLevel[],
    author: "ai" | "lecturer",
    gradeOverride: number | null = null,
  ) {
    const now = clock.now();
    const checkedAt = author === "lecturer" ? now : null;
    const existing = db.select().from(reviewTable).where(eq(reviewTable.submissionId, submissionId)).get();
    const reviewId = existing
      ? db
          .update(reviewTable)
          .set({
            gradeOverride,
            ...(author === "lecturer" ? { editedAt: now, checkedAt } : { author, createdAt: now, editedAt: null, checkedAt }),
          })
          .where(eq(reviewTable.id, existing.id))
          .returning({ id: reviewTable.id })
          .get().id
      : db
          .insert(reviewTable)
          .values({ submissionId, author, createdAt: now, checkedAt, gradeOverride })
          .returning({ id: reviewTable.id })
          .get().id;
    db.delete(reviewLevel).where(eq(reviewLevel.reviewId, reviewId)).run();
    for (const l of levels) db.insert(reviewLevel).values({ reviewId, ...l }).run();
  }

  /** Locked once a review run has started or any Review exists, and for good after Share reviews. */
  function criteriaLocked(row: typeof assignmentTable.$inferSelect, run = latestRun(row.id)) {
    if (row.releasedAt || run) return true;
    return reviewedSubmissions(row.id).length > 0;
  }

  /** The Assignment's Submissions that have a Review: compare and the class summary run on these. */
  function reviewedSubmissions(assignmentId: number) {
    return db
      .select({ id: submissionTable.id, text: submissionTable.text })
      .from(submissionTable)
      .innerJoin(reviewTable, eq(reviewTable.submissionId, submissionTable.id))
      .where(eq(submissionTable.assignmentId, assignmentId))
      .orderBy(asc(submissionTable.id))
      .all();
  }

  const { lecturerHelp, studentHelp, helpLevel } = createHelp({
    db,
    clock,
    course,
    jobs,
    assignmentRow,
    criteriaOf,
    studentOn,
    submissionRow,
    reviewsOf,
    changed,
  });

  registerReviewRunJobs({
    db,
    clock,
    llm,
    course,
    jobs,
    assignmentRow,
    criteriaOf,
    runJobIds,
    reviewsOf,
    countLevels,
    reviewedSubmissions,
    writeReview,
    publishProgress,
    lecturerChanged,
  });

  /** Deletes these files, except any that another Submission, blank sheet or scan uses. */
  const deleteFiles = (hashes: (string | null)[]) =>
    deleteUnusedFiles(files, hashes.filter((h): h is string => h !== null), (left) =>
      db
        .select({ fileHash: submissionTable.fileHash })
        .from(submissionTable)
        .where(inArray(submissionTable.fileHash, left))
        .all()
        .concat(
          db
            .select({ fileHash: assignmentTable.sheetFileHash })
            .from(assignmentTable)
            .where(inArray(assignmentTable.sheetFileHash, left))
            .all(),
          db.select({ fileHash: scanPage.fileHash }).from(scanPage).where(inArray(scanPage.fileHash, left)).all(),
        )
        .map((r) => r.fileHash),
    );

  const newSheetCode = () =>
    Array.from({ length: SHEET_CODE_LENGTH }, () => SHEET_ALPHABET[randomInt(SHEET_ALPHABET.length)]).join("");

  async function readSheet(pdf: Uint8Array) {
    if (pdf.byteLength > MAX_PDF_BYTES) throw new DomainError("sheet.too-big", "That PDF is over 10 MB. Try a smaller file.");
    const read = await readPdf(pdf);
    if (!read) throw new DomainError("sheet.bad-pdf", "That file isn't a PDF we can read. In Word, use Save as PDF.");
    if (read.pages > MAX_SHEET_PAGES) {
      throw new DomainError("sheet.too-long", `A sheet can have up to ${MAX_SHEET_PAGES} pages; this has ${read.pages}.`);
    }
    return { text: read.text.trim(), pages: read.pages };
  }

  /** A Submission of this Assignment, else 404. */
  function submissionOf(assignmentId: number, submissionId: number) {
    const sub = db.select().from(submissionTable).where(eq(submissionTable.id, submissionId)).get();
    if (!sub || sub.assignmentId !== assignmentId) throw new NotFoundError("Submission");
    return sub;
  }

  function readLevels(criteria: Criterion[], levels: ReviewLevelInput[]): ReviewLevel[] {
    const given = new Map<number, ReviewLevelInput>();
    for (const l of levels) {
      if (given.has(l.criterionId)) throw new DomainError("review.criterion-twice", "A Criterion appears twice.");
      given.set(l.criterionId, l);
    }
    if (given.size !== criteria.length || criteria.some((c) => !given.has(c.id))) {
      throw new DomainError("review.criteria", "Give a level and feedback for every Criterion.");
    }
    return criteria.map((c) => {
      const l = given.get(c.id)!;
      const points = c.maxPoints === null ? null : (l.points ?? null);
      if (c.maxPoints !== null && !isPoints(points, c.maxPoints)) {
        throw new DomainError("review.points", `Give "${c.label}" from 0 to ${c.maxPoints} points, in whole or half points.`);
      }
      const level = c.maxPoints === null ? l.level : levelOfPoints(points!, c.maxPoints);
      if (!isLevel(level)) {
        throw new DomainError("review.level", `Pick Not yet, Partly or Got it for "${c.label}".`);
      }
      const feedback = (l.feedback ?? "").trim();
      if (!feedback) throw new DomainError("review.no-feedback", `Write feedback for "${c.label}".`);
      return { criterionId: c.id, level, points, evidence: (l.evidence ?? "").trim(), feedback };
    });
  }

  const api: HomeworkModule = {
    ...createScans({ db, clock, course, files, assignmentRow, studentOn, deleteFiles, lecturerChanged }),

    setAssignment(courseId, input, assignmentId) {
      course.courseSummary(courseId);
      const { title, instructions, dueAt, criteria, graded, gradingNotes } = read(input);
      const id = db.transaction((tx) => {
        let id: number;
        if (assignmentId === undefined) {
          id = tx
            .insert(assignmentTable)
            .values({ courseId, title, instructions, dueAt, graded, gradingNotes, createdAt: clock.now() })
            .returning({ id: assignmentTable.id })
            .get().id;
        } else {
          const existing = tx.select().from(assignmentTable).where(eq(assignmentTable.id, assignmentId)).get();
          if (!existing || existing.courseId !== courseId) throw new NotFoundError("Assignment");
          if (existing.releasedAt) {
            throw new DomainError("assignment.released", "Reviews are shared, so this Assignment can't be edited.");
          }
          const before = criteriaOf(existing.id);
          const same =
            existing.graded === graded &&
            existing.gradingNotes === gradingNotes &&
            before.length === criteria.length &&
            before.every((b, i) => {
              const c = criteria[i]!;
              return b.label === c.label && b.maxPoints === c.maxPoints && b.guidance === c.guidance;
            });
          if (!same && criteriaLocked(existing)) {
            throw new DomainError(
              "assignment.criteria-locked",
              "The Criteria are locked once reviewing starts. Edit Criteria discards the Reviews first.",
            );
          }
          id = existing.id;
          tx.update(assignmentTable).set({ title, instructions, dueAt, graded, gradingNotes }).where(eq(assignmentTable.id, id)).run();
        }
        // Criteria keep their ids by position, so later Reviews still point at the right one.
        const current = tx
          .select()
          .from(criterion)
          .where(eq(criterion.assignmentId, id))
          .orderBy(asc(criterion.position))
          .all();
        criteria.forEach((c, position) => {
          const at = current[position];
          if (at) tx.update(criterion).set(c).where(eq(criterion.id, at.id)).run();
          else tx.insert(criterion).values({ assignmentId: id, position, ...c }).run();
        });
        const extra = current.slice(criteria.length).map((c) => c.id);
        if (extra.length) tx.delete(criterion).where(inArray(criterion.id, extra)).run();
        return id;
      });
      changed(courseId, id);
      return lecturerView(id);
    },

    async draftCriteria(courseId, { title, instructions }) {
      if (!instructions.trim()) {
        throw new DomainError("assignment.no-instructions", "Write the instructions first, then draft Criteria from them.");
      }
      const result = await llm.generate(draftCriteriaTask, { title: title.trim(), instructions: instructions.trim() }, course.lecturerOf(courseId));
      if (!result.ok) throw new DomainError("assignment.draft-failed", result.error.message);
      return result.value.criteria;
    },

    async draftRubric(courseId, { title, instructions, gradingNotes }) {
      if (!instructions.trim()) {
        throw new DomainError("assignment.no-instructions", "Write the instructions first, then draft Criteria from them.");
      }
      const input = { title: title.trim(), instructions: instructions.trim(), notes: gradingNotes.trim() };
      const result = await llm.generate(draftRubricTask, input, course.lecturerOf(courseId));
      if (!result.ok) throw new DomainError("assignment.draft-failed", result.error.message);
      return result.value.criteria;
    },

    lecturerView,

    readSheet,

    async attachSheet(assignmentId, { pdf, fileName }) {
      const row = assignmentRow(assignmentId);
      await readSheet(pdf);
      const sheetFileHash = await files.put(pdf);
      db.update(assignmentTable)
        .set({ sheetFileHash, sheetFileName: fileName.trim() || "sheet.pdf" })
        .where(eq(assignmentTable.id, assignmentId))
        .run();
      await deleteFiles([row.sheetFileHash]);
      lecturerChanged(row.courseId, assignmentId);
      return lecturerView(assignmentId);
    },

    async removeSheet(assignmentId) {
      const row = assignmentRow(assignmentId);
      db.update(assignmentTable).set({ sheetFileHash: null, sheetFileName: null }).where(eq(assignmentTable.id, assignmentId)).run();
      await deleteFiles([row.sheetFileHash]);
      lecturerChanged(row.courseId, assignmentId);
      return lecturerView(assignmentId);
    },

    async sheetFile(assignmentId) {
      const row = assignmentRow(assignmentId);
      const bytes = row.sheetFileHash ? await files.get(row.sheetFileHash) : null;
      if (!bytes) throw new NotFoundError("Sheet");
      return { fileName: row.sheetFileName ?? "sheet.pdf", bytes };
    },

    sheetCodes(assignmentId) {
      const row = assignmentRow(assignmentId);
      const roster = course.listRoster(row.courseId);
      return db.transaction((tx) => {
        for (const { id: rosterEntryId } of roster) {
          tx.insert(sheetTable)
            .values({ code: newSheetCode(), assignmentId, rosterEntryId, createdAt: clock.now() })
            .onConflictDoNothing({ target: [sheetTable.assignmentId, sheetTable.rosterEntryId] })
            .run();
        }
        const codes = new Map(
          tx.select().from(sheetTable).where(eq(sheetTable.assignmentId, assignmentId)).all().map((s) => [s.rosterEntryId, s.code]),
        );
        return roster.map((e) => ({ rosterEntryId: e.id, name: e.name, code: codes.get(e.id)! }));
      });
    },

    findSheet(code) {
      const row = db.select().from(sheetTable).where(eq(sheetTable.code, code)).get();
      return row ? { assignmentId: row.assignmentId, rosterEntryId: row.rosterEntryId } : null;
    },

    async deleteCourseData(courseId) {
      const assignmentIds = db
        .select({ id: assignmentTable.id })
        .from(assignmentTable)
        .where(eq(assignmentTable.courseId, courseId))
        .all()
        .map((r) => r.id);
      if (!assignmentIds.length) return;
      const assignments = new Set(assignmentIds);
      const runs = new Set(
        db
          .select({ id: reviewRun.id })
          .from(reviewRun)
          .where(inArray(reviewRun.assignmentId, assignmentIds))
          .all()
          .map((r) => r.id),
      );
      jobs.discard((job) => {
        if (job.kind === "help.match") return assignments.has(job.payload.assignmentId);
        if (job.kind === "review.submission" || job.kind === "review.compare" || job.kind === "review.classSummary") {
          return runs.has(job.payload.runId);
        }
        return false;
      });
      const hashes = db.transaction((tx) => {
        const submitted = tx
          .select({ fileHash: submissionTable.fileHash })
          .from(submissionTable)
          .where(inArray(submissionTable.assignmentId, assignmentIds))
          .all()
          .concat(
            tx
              .select({ fileHash: assignmentTable.sheetFileHash })
              .from(assignmentTable)
              .where(inArray(assignmentTable.id, assignmentIds))
              .all(),
            tx.select({ fileHash: scanPage.fileHash }).from(scanPage).where(inArray(scanPage.assignmentId, assignmentIds)).all(),
          );
        // Everything under an Assignment goes with it (on delete cascade).
        tx.delete(assignmentTable).where(inArray(assignmentTable.id, assignmentIds)).run();
        return submitted.map((r) => r.fileHash);
      });
      await deleteFiles(hashes);
    },

    async deleteStudentData(rosterEntryId) {
      const submissions = db
        .select({ id: submissionTable.id, assignmentId: submissionTable.assignmentId, fileHash: submissionTable.fileHash })
        .from(submissionTable)
        .where(eq(submissionTable.rosterEntryId, rosterEntryId))
        .all();
      const submissionIds = new Set(submissions.map((r) => r.id));
      const scanned = db.delete(scanPage).where(eq(scanPage.rosterEntryId, rosterEntryId)).returning().all();
      jobs.discard((job) => job.kind === "review.submission" && submissionIds.has(job.payload.submissionId));
      const helpAssignments = db.transaction((tx) => {
        const criterionIds = [
          ...tx.delete(helpRequest).where(eq(helpRequest.rosterEntryId, rosterEntryId)).returning({ criterionId: helpRequest.criterionId }).all(),
          ...tx.delete(helpOffer).where(eq(helpOffer.rosterEntryId, rosterEntryId)).returning({ criterionId: helpOffer.criterionId }).all(),
        ].map((r) => r.criterionId);
        // Reviews, similarity pairs and review_job rows go with the Submission (on delete cascade);
        // the queued job-table entries were discarded above. Help matches go with their request or offer.
        tx.delete(sheetTable).where(eq(sheetTable.rosterEntryId, rosterEntryId)).run();
        if (submissionIds.size) tx.delete(submissionTable).where(inArray(submissionTable.id, [...submissionIds])).run();
        return criterionIds.length
          ? tx.select({ assignmentId: criterion.assignmentId }).from(criterion).where(inArray(criterion.id, criterionIds)).all()
          : [];
      });
      for (const assignmentId of new Set([...submissions, ...helpAssignments, ...scanned].map((r) => r.assignmentId))) {
        changed(assignmentRow(assignmentId).courseId, assignmentId);
      }
      await deleteFiles([...submissions, ...scanned].map((r) => r.fileHash));
    },

    async submit(assignmentId, rosterEntryId, input) {
      const row = assignmentRow(assignmentId);
      studentOn(row.courseId, rosterEntryId);
      const read = await readSubmission(input);
      const now = clock.now();
      // Checked after the slow extraction, against the time the Submission is stored.
      if (now >= row.dueAt && submissionRow(assignmentId, rosterEntryId)) {
        throw new DomainError("submission.closed", "The due date has passed, so your Submission can't be replaced.");
      }
      const values = { assignmentId, rosterEntryId, ...read, submittedAt: now, byLecturer: false };
      const saved = db
        .insert(submissionTable)
        .values(values)
        .onConflictDoUpdate({
          target: [submissionTable.assignmentId, submissionTable.rosterEntryId],
          set: values,
        })
        .returning()
        .get();
      changed(row.courseId, assignmentId, "lecturer");
      return toStudentSubmission(saved, row.dueAt);
    },

    async handInFor(assignmentId, rosterEntryId, input) {
      const row = assignmentRow(assignmentId);
      const { name } = studentOn(row.courseId, rosterEntryId);
      if (!course.homeworkOnly(row.courseId)) {
        throw new DomainError("submission.students-hand-in", "Students hand in for themselves in this Course.");
      }
      const read = await readSubmission(input);
      const previous = submissionRow(assignmentId, rosterEntryId);
      if (previous) {
        const jobId = latestJobs([previous.id]).get(previous.id);
        const hasReview = reviewsOf([previous.id], criteriaOf(assignmentId)).has(previous.id);
        if (hasReview || (jobId && busy(jobs.read(jobId).status))) {
          throw new DomainError("submission.reviewed", `${name}'s work already has a Review. Remove it first to replace it.`);
        }
      }
      const values = { assignmentId, rosterEntryId, ...read, submittedAt: clock.now(), byLecturer: true };
      db.insert(submissionTable)
        .values(values)
        .onConflictDoUpdate({ target: [submissionTable.assignmentId, submissionTable.rosterEntryId], set: values })
        .run();
      if (previous?.fileHash && previous.fileHash !== read.fileHash) await deleteFiles([previous.fileHash]);
      lecturerChanged(row.courseId, assignmentId);
      return lecturerView(assignmentId);
    },

    async removeSubmission(assignmentId, submissionId) {
      const row = assignmentRow(assignmentId);
      const sub = submissionOf(assignmentId, submissionId);
      if (!sub.byLecturer) throw new DomainError("submission.not-yours", "The Student handed this in, so it stays.");
      if (runState(latestRun(assignmentId)) === "reviewing") {
        throw new DomainError("review.running", "Wait for the review run to finish.");
      }
      // Its Review, similarity pairs and review_job rows go with it (on delete cascade).
      db.delete(submissionTable).where(eq(submissionTable.id, submissionId)).run();
      if (sub.fileHash) await deleteFiles([sub.fileHash]);
      lecturerChanged(row.courseId, assignmentId);
      return lecturerView(assignmentId);
    },

    studentView(assignmentId, rosterEntryId) {
      const row = assignmentRow(assignmentId);
      studentOn(row.courseId, rosterEntryId);
      const mine = submissionRow(assignmentId, rosterEntryId);
      const assignment = toAssignment(row);
      const state = stateOf(row.dueAt);
      const written = mine ? reviewsOf([mine.id], assignment.criteria).get(mine.id) : undefined;
      const labels = new Map(assignment.criteria.map((c) => [c.id, c.label]));
      const summary = row.releasedAt ? readClassSummary(assignment) : null;
      const shown = summary !== null && summary.reviewCount >= MIN_CLASS_SUMMARY_REVIEWS;
      return {
        ...assignment,
        state: studentStateOf(row),
        submission: mine ? toStudentSubmission(mine, row.dueAt) : null,
        canReplace: state === "open" || !mine,
        review:
          written?.review.releasedAt
            ? {
                levels: written.levels.map((l) => ({ ...l, label: labels.get(l.criterionId)! })),
                grade: row.graded ? gradeOf(written) : null,
              }
            : null,
        classSummary: shown ? { counts: summary.counts, commonMistakes: summary.commonMistakes } : null,
        classSummaryHidden: summary !== null && !shown,
        help:
          row.releasedAt && written?.review.releasedAt
            ? studentHelp(row, assignment, rosterEntryId, written.levels)
            : [],
        matchDeadline: row.matchDeadline?.toISOString() ?? null,
      };
    },

    async submissionFile(assignmentId, rosterEntryId) {
      const row = assignmentRow(assignmentId);
      studentOn(row.courseId, rosterEntryId);
      const mine = submissionRow(assignmentId, rosterEntryId);
      const bytes = mine?.fileHash ? await files.get(mine.fileHash) : null;
      if (!mine?.fileHash || !bytes) throw new NotFoundError("Submission file");
      return { fileName: mine.fileName ?? "submission.pdf", bytes };
    },

    forStudent(courseId, rosterEntryId) {
      studentOn(courseId, rosterEntryId);
      const rows = db
        .select()
        .from(assignmentTable)
        .where(eq(assignmentTable.courseId, courseId))
        .orderBy(asc(assignmentTable.dueAt), asc(assignmentTable.id))
        .all();
      if (rows.length === 0) return [];
      const mine = new Map(
        db
          .select()
          .from(submissionTable)
          .where(
            and(
              eq(submissionTable.rosterEntryId, rosterEntryId),
              inArray(submissionTable.assignmentId, rows.map((r) => r.id)),
            ),
          )
          .all()
          .map((s) => [s.assignmentId, s]),
      );
      return rows.map((r) => {
        const s = mine.get(r.id);
        return {
          id: r.id,
          title: r.title,
          dueAt: r.dueAt.toISOString(),
          state: studentStateOf(r),
          submitted: !!s,
          late: !!s && isLate(s, r.dueAt),
        };
      });
    },

    startReviewRun(assignmentId) {
      const row = assignmentRow(assignmentId);
      if (stateOf(row.dueAt) === "open" && !course.homeworkOnly(row.courseId)) {
        throw new DomainError("review.not-due", "The review run starts after the due date.");
      }
      if (runState(latestRun(assignmentId)) === "reviewing") {
        throw new DomainError("review.running", "A review run is already going.");
      }
      const reviewed = new Set(
        db
          .select({ submissionId: reviewTable.submissionId })
          .from(reviewTable)
          .innerJoin(submissionTable, eq(submissionTable.id, reviewTable.submissionId))
          .where(eq(submissionTable.assignmentId, assignmentId))
          .all()
          .map((r) => r.submissionId),
      );
      const toReview = db
        .select({ id: submissionTable.id })
        .from(submissionTable)
        .where(eq(submissionTable.assignmentId, assignmentId))
        .orderBy(asc(submissionTable.submittedAt))
        .all()
        .filter((s) => !reviewed.has(s.id));
      if (toReview.length === 0) {
        throw new DomainError("review.nothing-to-review", "Every Submission already has a Review.");
      }
      const runId = db.transaction(() => {
        const run = db.insert(reviewRun).values({ assignmentId, startedAt: clock.now() }).returning().get();
        for (const s of toReview) {
          const job = jobs.enqueue("review.submission", { runId: run.id, submissionId: s.id });
          db.insert(reviewJob).values({ runId: run.id, submissionId: s.id, jobId: job.id }).run();
        }
        return run.id;
      });
      publishProgress(row.courseId, assignmentId, runId);
      lecturerChanged(row.courseId, assignmentId);
      return lecturerView(assignmentId);
    },

    retryReview(assignmentId, submissionId) {
      const row = assignmentRow(assignmentId);
      submissionOf(assignmentId, submissionId);
      const jobId = latestJobs([submissionId]).get(submissionId);
      const hasReview = db.select().from(reviewTable).where(eq(reviewTable.submissionId, submissionId)).get();
      if (!jobId || hasReview || jobs.read(jobId).status !== "failed") {
        throw new DomainError("review.nothing-to-retry", "There's no failed draft to retry for this Submission.");
      }
      jobs.retry(jobId);
      const runId = db.select({ runId: reviewJob.runId }).from(reviewJob).where(eq(reviewJob.jobId, jobId)).get()!.runId;
      publishProgress(row.courseId, assignmentId, runId);
      lecturerChanged(row.courseId, assignmentId);
      return lecturerView(assignmentId);
    },

    retryReviewRun(assignmentId) {
      const row = assignmentRow(assignmentId);
      const run = latestRun(assignmentId);
      const failed = [run?.compareJobId, run?.classSummaryJobId].find(
        (id): id is number => !!id && jobs.read(id).status === "failed",
      );
      if (!failed) {
        throw new DomainError("review.nothing-to-retry", "Neither the comparison nor the class summary failed.");
      }
      jobs.retry(failed);
      lecturerChanged(row.courseId, assignmentId);
      return lecturerView(assignmentId);
    },

    editReview(assignmentId, submissionId, levels, options = {}) {
      const row = assignmentRow(assignmentId);
      submissionOf(assignmentId, submissionId);
      const jobId = latestJobs([submissionId]).get(submissionId);
      if (jobId && busy(jobs.read(jobId).status)) {
        throw new DomainError("review.drafting", "This Submission is still being drafted. Wait for it to finish.");
      }
      const read = readLevels(criteriaOf(assignmentId), levels);
      const override = row.graded ? (options.gradeOverride ?? null) : null;
      if (override !== null && !isPoints(override, FULL_GRADE)) {
        throw new DomainError("review.grade", `Give a grade from 0 to ${FULL_GRADE}, in whole or half points.`);
      }
      // A grade typed in that equals the sum isn't an override.
      const gradeOverride = override === sumPoints(read) ? null : override;
      db.transaction(() => writeReview(submissionId, read, "lecturer", gradeOverride));
      lecturerChanged(row.courseId, assignmentId);
      return lecturerView(assignmentId);
    },

    checkReview(assignmentId, submissionId) {
      const row = assignmentRow(assignmentId);
      submissionOf(assignmentId, submissionId);
      const existing = db.select().from(reviewTable).where(eq(reviewTable.submissionId, submissionId)).get();
      if (!existing) throw new DomainError("review.none", "This Submission has no Review to check yet.");
      if (!existing.checkedAt) {
        db.update(reviewTable).set({ checkedAt: clock.now() }).where(eq(reviewTable.id, existing.id)).run();
        lecturerChanged(row.courseId, assignmentId);
      }
      return lecturerView(assignmentId);
    },

    discardReviews(assignmentId) {
      const row = assignmentRow(assignmentId);
      if (row.releasedAt) {
        throw new DomainError("assignment.released", "Reviews are shared, so the Criteria are locked for good.");
      }
      if (runState(latestRun(assignmentId)) === "reviewing") {
        throw new DomainError("review.running", "Wait for the review run to finish.");
      }
      const runs = new Set(
        db
          .select({ id: reviewRun.id })
          .from(reviewRun)
          .where(eq(reviewRun.assignmentId, assignmentId))
          .all()
          .map((r) => r.id),
      );
      db.transaction((tx) => {
        jobs.discard(
          (job) =>
            (job.kind === "review.submission" || job.kind === "review.compare" || job.kind === "review.classSummary") &&
            runs.has(job.payload.runId),
        );
        const submissionIds = tx
          .select({ id: submissionTable.id })
          .from(submissionTable)
          .where(eq(submissionTable.assignmentId, assignmentId))
          .all()
          .map((r) => r.id);
        // Levels go with their Review, review_job rows with their run (on delete cascade).
        if (submissionIds.length) tx.delete(reviewTable).where(inArray(reviewTable.submissionId, submissionIds)).run();
        tx.delete(reviewRun).where(eq(reviewRun.assignmentId, assignmentId)).run();
        tx.delete(similarityPair).where(eq(similarityPair.assignmentId, assignmentId)).run();
        tx.delete(classSummaryTable).where(eq(classSummaryTable.assignmentId, assignmentId)).run();
      });
      lecturerChanged(row.courseId, assignmentId);
      return lecturerView(assignmentId);
    },

    release(assignmentId, matchDeadline, options = {}) {
      const row = assignmentRow(assignmentId);
      if (row.releasedAt) throw new DomainError("release.done", "These Reviews are already shared.");
      const blocker = releaseBlocker(row);
      if (blocker) throw new DomainError("release.blocked", blocker);
      if (!options.shareUnchecked) {
        const unchecked = lecturerView(assignmentId).unchecked;
        if (unchecked > 0) {
          throw new DomainError(
            "share.unchecked",
            unchecked === 1
              ? "1 Review is an unchecked automatic draft. Share anyway?"
              : `${unchecked} Reviews are unchecked automatic drafts. Share anyway?`,
          );
        }
      }
      const now = clock.now();
      const deadline = matchDeadline ? new Date(matchDeadline) : new Date(now.getTime() + DEFAULT_MATCH_DELAY_MS);
      if (Number.isNaN(deadline.getTime()) || deadline <= now) {
        throw new DomainError("release.bad-deadline", "Pick a match deadline in the future.");
      }
      const assignment = toAssignment(row);
      db.transaction(() => {
        const reviews = reviewsOf(
          reviewedSubmissions(assignmentId).map((s) => s.id),
          assignment.criteria,
        );
        // The class summary goes out with the Reviews as they are now, Lecturer edits included.
        const previous = db.select().from(classSummaryTable).where(eq(classSummaryTable.assignmentId, assignmentId)).get();
        const levels = [...reviews.values()].map((r) => r.levels);
        const values = {
          assignmentId,
          counts: JSON.stringify({ reviewCount: levels.length, perCriterion: countLevels(assignment.criteria, levels) }),
          commonMistakes: previous?.commonMistakes ?? "[]",
          createdAt: now,
        };
        db.insert(classSummaryTable)
          .values(values)
          .onConflictDoUpdate({ target: classSummaryTable.assignmentId, set: values })
          .run();
        const reviewIds = [...reviews.values()].map((r) => r.review.id);
        if (reviewIds.length) db.update(reviewTable).set({ releasedAt: now }).where(inArray(reviewTable.id, reviewIds)).run();
        db.update(assignmentTable)
          .set({ releasedAt: now, matchDeadline: deadline })
          .where(eq(assignmentTable.id, assignmentId))
          .run();
        jobs.enqueue("help.match", { assignmentId }, deadline);
      });
      changed(row.courseId, assignmentId);
      return lecturerView(assignmentId);
    },

    releaseReview(assignmentId, submissionId) {
      const row = assignmentRow(assignmentId);
      submissionOf(assignmentId, submissionId);
      if (!row.releasedAt) {
        throw new DomainError("release.not-released", "Share reviews first; this Review then goes with them.");
      }
      const existing = db.select().from(reviewTable).where(eq(reviewTable.submissionId, submissionId)).get();
      if (!existing) throw new DomainError("release.no-review", "This Submission has no Review to share yet.");
      if (existing.releasedAt) throw new DomainError("release.review-done", "This Review is already shared.");
      db.update(reviewTable).set({ releasedAt: clock.now() }).where(eq(reviewTable.id, existing.id)).run();
      changed(row.courseId, assignmentId);
      return lecturerView(assignmentId);
    },

    requestHelp(assignmentId, criterionId, rosterEntryId) {
      const { row, level } = helpLevel(assignmentId, criterionId, rosterEntryId);
      if (level === "secure") {
        throw new DomainError("help.secure", "You've got this Criterion, so you can offer help instead.");
      }
      db.insert(helpRequest)
        .values({ criterionId, rosterEntryId, level, createdAt: clock.now() })
        .onConflictDoNothing()
        .run();
      lecturerChanged(row.courseId, assignmentId);
      return api.studentView(assignmentId, rosterEntryId);
    },

    offerHelp(assignmentId, criterionId, rosterEntryId) {
      const { row, level } = helpLevel(assignmentId, criterionId, rosterEntryId);
      if (level !== "secure") {
        throw new DomainError("help.not-secure", "You can offer help on a Criterion where you reached Got it.");
      }
      db.insert(helpOffer).values({ criterionId, rosterEntryId, createdAt: clock.now() }).onConflictDoNothing().run();
      lecturerChanged(row.courseId, assignmentId);
      return api.studentView(assignmentId, rosterEntryId);
    },

    matchNow(assignmentId) {
      const row = assignmentRow(assignmentId);
      if (!row.releasedAt) throw new DomainError("help.not-released", "Share reviews before matching.");
      if (row.matchedAt) throw new DomainError("help.matched", "Help matching has already run.");
      jobs.enqueue("help.match", { assignmentId });
      lecturerChanged(row.courseId, assignmentId);
      return lecturerView(assignmentId);
    },

    forCourse(courseId) {
      const rows = db
        .select()
        .from(assignmentTable)
        .where(eq(assignmentTable.courseId, courseId))
        .orderBy(asc(assignmentTable.dueAt), asc(assignmentTable.id))
        .all();
      if (rows.length === 0) return [];
      const counts = new Map<number, number>();
      for (const s of db
        .select({ assignmentId: submissionTable.assignmentId })
        .from(submissionTable)
        .where(inArray(submissionTable.assignmentId, rows.map((r) => r.id)))
        .all()) {
        counts.set(s.assignmentId, (counts.get(s.assignmentId) ?? 0) + 1);
      }
      const checked = new Map<number, number>();
      for (const s of db
        .select({ assignmentId: submissionTable.assignmentId })
        .from(reviewTable)
        .innerJoin(submissionTable, eq(submissionTable.id, reviewTable.submissionId))
        .where(and(inArray(submissionTable.assignmentId, rows.map((r) => r.id)), isNotNull(reviewTable.checkedAt)))
        .all()) {
        checked.set(s.assignmentId, (checked.get(s.assignmentId) ?? 0) + 1);
      }
      return rows.map((r) => {
        const run = latestRun(r.id);
        const progress = run ? runProgress(run.id) : null;
        return {
          id: r.id,
          title: r.title,
          graded: r.graded,
          dueAt: r.dueAt.toISOString(),
          state: lecturerStateOf(r),
          reviewing: runState(run) === "reviewing",
          submissionCount: counts.get(r.id) ?? 0,
          checked: { checked: checked.get(r.id) ?? 0, of: counts.get(r.id) ?? 0 },
          reviewRun: progress ? { done: progress.done, total: progress.total } : null,
        };
      });
    },
  };
  return api;
}
