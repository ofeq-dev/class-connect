import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DomainError } from "../errors";
import { aCourse, anAssignmentWithCriteria, aRoster, makeTestApp, type TestApp } from "../testing";
import { draftRubric } from "./draft-rubric-task";
import { gradeSubmission, type GradeSubmissionInput } from "./grade-task";
import type { AssignmentInput } from ".";

let t: TestApp;
let courseId: number;
let students: number[];

const RUBRIC = [
  { label: "Reading", points: 60, guidance: "SECRET-GUIDANCE: 10 off per wrong answer." },
  { label: "Writing", points: 40, guidance: "" },
];
const homework = () => t.modules.homework;
const refusal = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    if (err instanceof DomainError) return err.code;
    throw err;
  }
  throw new Error("expected a refusal");
};
const graded = (input: Partial<AssignmentInput> = {}) =>
  anAssignmentWithCriteria(t, courseId, { graded: true, gradingNotes: "SECRET-NOTES", criteria: RUBRIC, ...input });

/** Scripts the draft to give these points, in the Criteria's order. */
const reply = (...points: number[]) =>
  t.fakes.llm.reply("gradeSubmission", {
    criteria: points.map((p, i) => ({ criterion: i + 1, points: p, evidence: "He go", feedback: "Say he goes." })),
  });

/** A graded Assignment due that December day, handed in by the first Student and drafted with these points. */
async function drafted(day: number, ...points: number[]) {
  const dueAt = `2026-12-${String(day).padStart(2, "0")}T10:00:00.000Z`;
  t.fakes.clock.set("2026-12-01T08:00:00.000Z");
  const { id } = graded({ dueAt });
  await homework().submit(id, students[0]!, { text: "He go to school every day." });
  t.fakes.clock.set(`2026-12-${String(day + 1).padStart(2, "0")}T08:00:00.000Z`);
  reply(...points);
  homework().startReviewRun(id);
  await t.jobs.runDue();
  const v = homework().lecturerView(id);
  return { id, submissionId: v.submissions[0]!.id, review: v.submissions[0]!.review, criteria: v.criteria };
}

beforeEach(() => {
  t = makeTestApp();
  courseId = aCourse(t).id;
  students = aRoster(t, courseId, 3).map((e) => e.id);
  t.fakes.llm.reply("classSummary", { commonMistakes: [] });
});
afterEach(() => t.close());

describe("Setting a graded Assignment", () => {
  it("keeps the points, guidance and notes, and says so on the Course page", () => {
    expect(graded()).toMatchObject({
      graded: true,
      gradingNotes: "SECRET-NOTES",
      criteria: [{ label: "Reading", maxPoints: 60, guidance: RUBRIC[0]!.guidance }, { label: "Writing", maxPoints: 40 }],
    });
    expect(homework().forCourse(courseId)[0]).toMatchObject({ graded: true });
  });

  it("needs whole points of at least 1, adding up to 100", () => {
    const points = (...ps: number[]) => () => graded({ criteria: ps.map((p, i) => ({ label: `C${i}`, points: p })) });
    expect(refusal(points(60, 30))).toBe("assignment.points-total");
    expect(refusal(points(60, 50))).toBe("assignment.points-total");
    expect(refusal(points(100, 0))).toBe("assignment.bad-points");
    expect(refusal(points(99.5, 0.5))).toBe("assignment.bad-points");
    expect(refusal(() => graded({ criteria: ["A", "B", "C"] }))).toBe("assignment.bad-points");
    expect(refusal(points(...Array.from({ length: 11 }, () => 9)))).toBe("assignment.criteria-count");
  });

  it("ungraded, it drops points, guidance and notes, and keeps the 3–5 limit", () => {
    const v = graded({ graded: false, criteria: [...RUBRIC, "Speaking"] });
    expect(v).toMatchObject({ graded: false, gradingNotes: "" });
    expect(v.criteria.every((c) => c.maxPoints === null && c.guidance === "")).toBe(true);
    expect(refusal(() => graded({ graded: false }))).toBe("assignment.criteria-count");
  });

  it("locks everything the Reviews were judged by until they are discarded", async () => {
    const { id } = await drafted(7, 50, 30);
    const { title, instructions, dueAt } = homework().lecturerView(id);
    const input = { title, instructions, dueAt, graded: true, gradingNotes: "SECRET-NOTES", criteria: RUBRIC };
    const save = (changes: Partial<AssignmentInput>) => () => homework().setAssignment(courseId, { ...input, ...changes }, id);
    expect(save({ title: "New title" })().title).toBe("New title");
    const reweighted = [{ ...RUBRIC[0]!, points: 50 }, { ...RUBRIC[1]!, points: 50 }];
    for (const change of [
      { criteria: reweighted },
      { criteria: [{ ...RUBRIC[0]!, guidance: "Other" }, RUBRIC[1]!] },
      { gradingNotes: "Other" },
      { graded: false, criteria: ["Reading", "Writing", "Speaking"] },
    ]) {
      expect(refusal(save(change))).toBe("assignment.criteria-locked");
    }
    homework().discardReviews(id);
    expect(save({ criteria: reweighted })().criteria[0]!.maxPoints).toBe(50);
  });
});

describe("Drafting", () => {
  it("adds up the points itself and works out the levels", async () => {
    const { review } = await drafted(7, 60, 12.5);
    expect(review).toMatchObject({ grade: 72.5, gradeOverride: null, checkedAt: null });
    expect(review.levels.map((l) => [l.points, l.level])).toEqual([[60, "secure"], [12.5, "partly"]]);
  });

  it("sends the notes and guidance, and no name, student ID or earlier grade", async () => {
    await drafted(5, 60, 40);
    await drafted(7, 60, 40);
    const input = t.fakes.llm.calls.filter((c) => c.task === "gradeSubmission").at(-1)!.input as GradeSubmissionInput;
    expect(Object.keys(input).sort()).toEqual(["criteria", "instructions", "notes", "text"]);
    const prompt = gradeSubmission([60, 40]).prompt(input);
    expect(prompt).toContain("SECRET-NOTES");
    expect(prompt).toContain("SECRET-GUIDANCE");
    const student = t.modules.course.listRoster(courseId).find((e) => e.id === students[0])!;
    expect(prompt).not.toContain(student.name);
    expect(prompt).not.toContain(student.studentId);
  });

  it("refuses a reply with points over the maximum, in quarters, or missing", () => {
    const parse = (...points: unknown[]) =>
      gradeSubmission([60, 40]).parse({ criteria: points.map((p, i) => ({ criterion: i + 1, points: p, evidence: "", feedback: "x" })) });
    expect(parse(60, 0).criteria.map((c) => c.points)).toEqual([60, 0]);
    expect(() => parse(61, 0)).toThrow(/0 to 60/);
    expect(() => parse(1.25, 0)).toThrow(/half/);
    expect(() => parse("60", 0)).toThrow(/points/);
    expect(() => parse(60)).toThrow(/Criterion 2 is missing/);
  });
});

describe("The Lecturer's grade", () => {
  const levels = (criteria: { id: number }[], ...points: (number | null)[]) =>
    criteria.map((c, i) => ({ criterionId: c.id, points: points[i], evidence: "", feedback: "Fine." }));

  it("follows edited points, unless they give a different one", async () => {
    const { id, submissionId, criteria } = await drafted(7, 60, 10);
    const edit = (gradeOverride?: number | null) =>
      homework().editReview(id, submissionId, levels(criteria, 50, 0), { gradeOverride }).submissions[0]!.review;
    expect(edit()).toMatchObject({ grade: 50, gradeOverride: null });
    expect(edit().levels.map((l) => l.level)).toEqual(["partly", "not-yet"]);
    expect(edit(65)).toMatchObject({ grade: 65, gradeOverride: 65 });
    expect(edit(50)).toMatchObject({ grade: 50, gradeOverride: null });
    expect(refusal(() => edit(101))).toBe("review.grade");
  });

  it("needs points in range for every Criterion", async () => {
    const { id, submissionId, criteria } = await drafted(7, 60, 10);
    for (const bad of [61, -1, 0.3, null]) {
      expect(refusal(() => homework().editReview(id, submissionId, levels(criteria, bad, 0)))).toBe("review.points");
    }
  });
});

describe("Surprising grades", () => {
  /** Two earlier Checked grades of 90. */
  async function usually90() {
    for (const day of [3, 5]) {
      const { id, submissionId } = await drafted(day, 60, 30);
      homework().checkReview(id, submissionId);
    }
  }

  it("flags one far below or above the Student's usual grade", async () => {
    await usually90();
    expect((await drafted(7, 30, 20)).review).toMatchObject({ grade: 50, usualGrade: 90, surprise: "lower" });
    expect((await drafted(9, 60, 25)).review).toMatchObject({ grade: 85, usualGrade: 90, surprise: null });
  });

  it("flags a weak Student's sudden high grade", async () => {
    for (const day of [3, 5]) {
      const { id, submissionId } = await drafted(day, 20, 20);
      homework().checkReview(id, submissionId);
    }
    expect((await drafted(7, 60, 40)).review).toMatchObject({ usualGrade: 40, surprise: "higher" });
  });

  it("compares with nothing without two earlier Checked grades", async () => {
    await drafted(3, 60, 40);
    const { id, submissionId } = await drafted(5, 60, 40);
    homework().checkReview(id, submissionId);
    expect((await drafted(7, 0, 0)).review).toMatchObject({ grade: 0, usualGrade: null, surprise: null });
  });

  it("leaves out later Assignments and other Students", async () => {
    await usually90();
    const first = await drafted(2, 0, 0);
    expect(first.review.usualGrade).toBeNull();
    await homework().submit(first.id, students[1]!, { text: "Late work." });
    expect(homework().lecturerView(first.id).submissions[1]!.review.usualGrade).toBeNull();
  });
});

it("a Student sees points and the grade once shared, never the guidance, notes or flag", async () => {
  const { id } = await drafted(7, 60, 12.5);
  const see = () => homework().studentView(id, students[0]!);
  expect(see().criteria.map((c) => c.maxPoints)).toEqual([60, 40]);
  expect(see().review).toBeNull();
  homework().release(id, undefined, { shareUnchecked: true });
  expect(see().review).toMatchObject({ grade: 72.5, levels: [{ points: 60 }, { points: 12.5 }] });
  expect(JSON.stringify(see())).not.toMatch(/SECRET|usualGrade|surprise|gradeOverride/);
});

describe("Drafting the points with AI", () => {
  const ask = (gradingNotes = "") => homework().draftRubric(courseId, { title: "Unit 3", instructions: "Answer 1–5.", gradingNotes });

  it("returns Criteria with points that add up to 100 and saves nothing", async () => {
    t.fakes.llm.reply("draftRubric", { criteria: RUBRIC });
    expect(await ask()).toEqual(RUBRIC);
    expect(homework().forCourse(courseId)).toEqual([]);
  });

  it("refuses a draft that doesn't add up", () => {
    expect(() => draftRubric.parse({ criteria: [{ label: "A", points: 90, guidance: "" }] })).toThrow(/90, not 100/);
  });
});
