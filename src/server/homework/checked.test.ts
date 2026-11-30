import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DomainError } from "../errors";
import { aCourse, anAssignmentWithCriteria, aRoster, makeTestApp, type TestApp } from "../testing";
import type { ReviewSubmissionInput } from "./review-task";

let t: TestApp;
let courseId: number;
let assignmentId: number;
let students: number[];

// The fake Clock starts on Monday 2026-11-30; the Assignment is due a week later.
const DUE = "2026-12-07T21:59:00.000Z";
const BEFORE_DUE = "2026-12-01T08:00:00.000Z";
const AFTER_DUE = "2026-12-08T08:00:00.000Z";
const CRITERIA = ["Actors", "Goals", "Main flow", "Alternative flows"];

const replyAll = (level: string) => (input: ReviewSubmissionInput) => ({
  criteria: input.criteria.map((_, i) => ({ criterion: i + 1, level, evidence: "", feedback: `On ${i + 1}.` })),
});

const homework = () => t.modules.homework;
const view = () => homework().lecturerView(assignmentId);
const reviewOf = (i: number) => view().submissions[i]!.review;

/** Every Criterion at Got it, as the Lecturer would save it. */
const levels = (feedback = "Good.") =>
  view().criteria.map((c) => ({ criterionId: c.id, level: "secure", evidence: "", feedback }));

/** The input setAssignment takes, with the Assignment's current values unless changed. */
const input = (changes: Partial<{ title: string; criteria: string[] }> = {}) => ({
  title: changes.title ?? view().title,
  instructions: view().instructions,
  dueAt: view().dueAt,
  criteria: changes.criteria ?? view().criteria.map((c) => c.label),
});

async function draftAll() {
  homework().startReviewRun(assignmentId);
  await t.jobs.runDue();
}

beforeEach(async () => {
  t = makeTestApp();
  courseId = aCourse(t).id;
  t.fakes.clock.set(BEFORE_DUE);
  assignmentId = anAssignmentWithCriteria(t, courseId, { dueAt: DUE, criteria: CRITERIA }).id;
  students = aRoster(t, courseId, 4).map((e) => e.id);
  for (const s of students.slice(0, 3)) await homework().submit(assignmentId, s, { text: `Use cases by ${s}.` });
  t.fakes.clock.set(AFTER_DUE);
  t.fakes.llm.reply("reviewSubmission", replyAll("Got it"));
  t.fakes.llm.reply("classSummary", { commonMistakes: [] });
});
afterEach(() => t.close());

describe("Checked", () => {
  it("is off for an automatic draft", async () => {
    await draftAll();
    expect(reviewOf(0)).toMatchObject({ status: "drafted", author: "ai", checkedAt: null });
    expect(view().checked).toEqual({ checked: 0, of: 3 });
  });

  it("comes on when the Lecturer saves an edit", async () => {
    await draftAll();
    homework().editReview(assignmentId, view().submissions[0]!.id, levels("Better."));
    expect(reviewOf(0).checkedAt).toBe(AFTER_DUE);
    expect(view().checked).toEqual({ checked: 1, of: 3 });
  });

  it("comes on with Looks right, leaving the draft as it was", async () => {
    await draftAll();
    const before = reviewOf(1).levels;
    homework().checkReview(assignmentId, view().submissions[1]!.id);
    expect(reviewOf(1).checkedAt).toBe(AFTER_DUE);
    expect(reviewOf(1).levels).toEqual(before);
    expect(reviewOf(1).editedAt).toBeNull();
  });

  it("is on for a Review written by hand", () => {
    homework().editReview(assignmentId, view().submissions[2]!.id, levels());
    expect(reviewOf(2)).toMatchObject({ author: "lecturer", checkedAt: AFTER_DUE });
  });

  it("can't be given to a Submission with no Review", () => {
    expect(() => homework().checkReview(assignmentId, view().submissions[0]!.id)).toThrow(DomainError);
  });

  it("counts every Submission, reviewed or not", async () => {
    homework().editReview(assignmentId, view().submissions[0]!.id, levels());
    expect(view().checked).toEqual({ checked: 1, of: 3 });
  });
});

describe("Share reviews with unchecked drafts", () => {
  it("is refused until the Lecturer confirms, saying how many are unchecked", async () => {
    await draftAll();
    homework().checkReview(assignmentId, view().submissions[0]!.id);
    let refused: unknown;
    try {
      homework().release(assignmentId);
    } catch (e) {
      refused = e;
    }
    expect(refused).toBeInstanceOf(DomainError);
    expect(refused).toMatchObject({ code: "share.unchecked", message: "2 Reviews are unchecked automatic drafts. Share anyway?" });
    expect(view().releasedAt).toBeNull();
    expect(view().unchecked).toBe(2);

    const shared = homework().release(assignmentId, undefined, { shareUnchecked: true });
    expect(shared.state).toBe("shared");
    expect(shared.submissions.every((s) => s.review.releasedAt === AFTER_DUE)).toBe(true);
  });

  it("needs no confirm once every Review is checked", async () => {
    await draftAll();
    for (const s of view().submissions) homework().checkReview(assignmentId, s.id);
    expect(view().unchecked).toBe(0);
    expect(homework().release(assignmentId).state).toBe("shared");
  });

  it("says one Review in the singular", async () => {
    await draftAll();
    for (const s of view().submissions.slice(1)) homework().checkReview(assignmentId, s.id);
    expect(() => homework().release(assignmentId)).toThrow("1 Review is an unchecked automatic draft. Share anyway?");
  });
});

describe("Assignment states", () => {
  it("go Open, Past due, Ready to share, Reviews shared", async () => {
    t.fakes.clock.set(BEFORE_DUE);
    expect(view().state).toBe("open");
    t.fakes.clock.set(AFTER_DUE);
    expect(view().state).toBe("past-due");
    homework().startReviewRun(assignmentId);
    expect(view().state).toBe("past-due");
    await t.jobs.runDue();
    expect(view().state).toBe("ready-to-share");
    expect(homework().forCourse(courseId)[0]!.state).toBe("ready-to-share");
    homework().release(assignmentId, undefined, { shareUnchecked: true });
    expect(view().state).toBe("shared");
    expect(homework().studentView(assignmentId, students[0]!).state).toBe("shared");
  });

  it("stay Past due while an on-time Submission has no Review", () => {
    homework().editReview(assignmentId, view().submissions[0]!.id, levels());
    expect(view().state).toBe("past-due");
  });

  it("give the Course page the checked count", async () => {
    await draftAll();
    homework().checkReview(assignmentId, view().submissions[0]!.id);
    expect(homework().forCourse(courseId)[0]!.checked).toEqual({ checked: 1, of: 3 });
  });
});

describe("Criteria lock", () => {
  it("are editable before the first review run", () => {
    expect(view().criteriaLocked).toBe(false);
    homework().setAssignment(courseId, input({ criteria: ["Actors", "Goals", "Main flow"] }), assignmentId);
    expect(view().criteria.map((c) => c.label)).toEqual(["Actors", "Goals", "Main flow"]);
  });

  it("lock once the first review run starts: wording, number and order", () => {
    homework().startReviewRun(assignmentId);
    expect(view().criteriaLocked).toBe(true);
    for (const criteria of [
      ["Actors", "Goals", "Main flow", "Other flows"],
      ["Actors", "Goals", "Main flow"],
      ["Goals", "Actors", "Main flow", "Alternative flows"],
    ]) {
      expect(() => homework().setAssignment(courseId, input({ criteria }), assignmentId)).toThrow(
        expect.objectContaining({ code: "assignment.criteria-locked" }),
      );
    }
    expect(view().criteria.map((c) => c.label)).toEqual(CRITERIA);
  });

  it("leave the rest of the Assignment editable", () => {
    homework().startReviewRun(assignmentId);
    homework().setAssignment(courseId, input({ title: "Assignment 2, part A" }), assignmentId);
    expect(view().title).toBe("Assignment 2, part A");
  });

  it("lock once a Review is written by hand", () => {
    homework().editReview(assignmentId, view().submissions[0]!.id, levels());
    expect(view().criteriaLocked).toBe(true);
  });
});

describe("Edit Criteria (discarding the Reviews)", () => {
  it("discards every Review, run and class summary so the Criteria can change and run again", async () => {
    await draftAll();
    homework().editReview(assignmentId, view().submissions[0]!.id, levels());
    expect(view().classSummary).not.toBeNull();

    const after = homework().discardReviews(assignmentId);
    expect(after.criteriaLocked).toBe(false);
    expect(after.reviewRun).toBeNull();
    expect(after.classSummary).toBeNull();
    expect(after.similarPairs).toEqual([]);
    expect(after.submissions.map((s) => s.review.status)).toEqual(["not-started", "not-started", "not-started"]);
    expect(after.state).toBe("past-due");

    homework().setAssignment(courseId, input({ criteria: ["Actors", "Goals", "Flows"] }), assignmentId);
    await draftAll();
    expect(view().submissions.every((s) => s.review.levels.length === 3)).toBe(true);
  });

  it("is refused while a review run is going", () => {
    homework().startReviewRun(assignmentId);
    expect(() => homework().discardReviews(assignmentId)).toThrow(DomainError);
  });

  it("is refused after sharing: the Criteria are locked for good", async () => {
    await draftAll();
    homework().release(assignmentId, undefined, { shareUnchecked: true });
    expect(() => homework().discardReviews(assignmentId)).toThrow(DomainError);
    expect(() => homework().setAssignment(courseId, input({ title: "New title" }), assignmentId)).toThrow(DomainError);
    expect(view().criteriaLocked).toBe(true);
  });
});

describe("A Student's own Submission", () => {
  it("is in their view as text, with no file for pasted work", async () => {
    const mine = homework().studentView(assignmentId, students[0]!);
    expect(mine.submission).toMatchObject({ text: `Use cases by ${students[0]}.`, fileName: null });
    await expect(homework().submissionFile(assignmentId, students[0]!)).rejects.toThrow("Submission file");
  });

  it("gives back the PDF they handed in, and nobody else's", async () => {
    const pdf = new Uint8Array(fs.readFileSync(path.resolve(__dirname, "../testing/fixtures/submission.pdf")));
    t.fakes.clock.set(BEFORE_DUE);
    await homework().submit(assignmentId, students[1]!, { pdf, fileName: "mine.pdf" });
    const file = await homework().submissionFile(assignmentId, students[1]!);
    expect(file.fileName).toBe("mine.pdf");
    expect([...file.bytes]).toEqual([...pdf]);
    await expect(homework().submissionFile(assignmentId, students[3]!)).rejects.toThrow();
  });
});
