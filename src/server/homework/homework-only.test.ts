import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DomainError, NotFoundError } from "../errors";
import { aClaimedStudent, anAssignmentWithCriteria, aSession, makeTestApp, type TestApp } from "../testing";
import type { ReviewSubmissionInput } from "./review-task";

let t: TestApp;
let courseId: number;
beforeEach(() => {
  t = makeTestApp(); // Monday 2026-11-30
  courseId = t.modules.course.createCourse(t.lecturer.id, "English 7B", { homeworkOnly: true }).id;
  t.fakes.llm.reply("reviewSubmission", (i: ReviewSubmissionInput) => ({
    criteria: i.criteria.map((_, n) => ({ criterion: n + 1, level: "Partly", evidence: "", feedback: "Good." })),
  }));
  t.fakes.llm.reply("classSummary", { commonMistakes: [] });
});
afterEach(() => t.close());

const course = () => t.modules.course;
const homework = () => t.modules.homework;
const code = async (fn: () => unknown) => {
  try {
    await fn();
  } catch (err) {
    if (err instanceof DomainError) return err.code;
    throw err;
  }
  throw new Error("expected a refusal");
};
const names = () => course().listRoster(courseId).map((e) => e.name).sort();
const paste = (text: string) => course().importRoster(courseId, text);

describe("A Roster of names", () => {
  it("takes one name a line, however it was copied", () => {
    expect(paste("Dana Levi\n2. Omar Haddad\r\n\n3) נועה כהן\nIrina\tPetrova\n\"Mizrahi, Avi\"\n")).toEqual({
      added: 5,
      alreadyOnRoster: 0,
      problems: [],
    });
    expect(names()).toEqual(["Dana Levi", "Irina Petrova", "Mizrahi, Avi", "Omar Haddad", "נועה כהן"].sort());
    expect(course().listRoster(courseId).every((e) => e.studentId === "")).toBe(true);
  });

  it("skips a line of headings and keeps a student ID when there is one", () => {
    paste("First name\tLast name\tID\nDana\tLevi\t1001");
    paste("שם מלא\nעומר חדד");
    expect(course().listRoster(courseId).map((e) => [e.name, e.studentId])).toEqual([["Dana Levi", "1001"], ["עומר חדד", ""]]);
  });

  it("doesn't add a name again, and reports one that appears twice or a line of several", () => {
    paste("Dana Levi\nOmar Haddad");
    expect(paste("dana  levi\nNoa Cohen\nNoa Cohen\nA, B, C")).toEqual({
      added: 1,
      alreadyOnRoster: 1,
      problems: [
        { line: 3, reason: "This name appears twice. Add something to tell them apart.", raw: "Noa Cohen" },
        { line: 4, reason: "Put each Student on their own line.", raw: "A, B, C" },
      ],
    });
  });

  it("adds and edits one Student without an ID, refusing a name already there", async () => {
    const dana = course().addRosterEntry(courseId, "", "Dana Levi");
    expect(dana.studentId).toBe("");
    expect(await code(() => course().addRosterEntry(courseId, " ", "Dana Levi"))).toBe("roster.duplicate-name");
    const omar = course().addRosterEntry(courseId, "", "Omar");
    expect(await code(() => course().updateRosterEntry(courseId, omar.id, { name: "Dana Levi", studentId: "" }))).toBe("roster.duplicate-name");
    expect(course().updateRosterEntry(courseId, omar.id, { name: "Omar Haddad", studentId: "" })).toMatchObject({ name: "Omar Haddad", studentId: "" });
    expect(course().updateRosterEntry(courseId, omar.id, { studentId: "1002" }).studentId).toBe("1002");
  });

  it("elsewhere the student ID is still required", async () => {
    const other = course().createCourse(t.lecturer.id, "Other").id;
    expect(await code(() => course().addRosterEntry(other, "", "Dana Levi"))).toBe("roster.student-id-required");
    expect(course().importRoster(other, "Dana Levi").problems).toHaveLength(1);
  });
});

describe("Phones", () => {
  it("a stand-in for a missing ID never shows, matches or claims", async () => {
    const dana = course().addRosterEntry(courseId, "", "Dana Levi");
    course().updateCourse(courseId, { homeworkOnly: false });
    const stored = t.database.db.get<{ id: string }>(sql`select student_id as id from roster_entry where id = ${dana.id}`).id;
    expect(stored).toMatch(/^no-id:/);
    for (const id of ["", stored, ` ${stored}`]) {
      expect(course().findRosterEntry(courseId, id)).toBeNull();
      expect(await code(() => course().claim(courseId, id, "phone"))).toBe("claim.unknown-student");
    }
    expect(await code(() => course().addRosterEntry(courseId, stored, "Eve"))).toBe("roster.bad-student-id");
  });

  it("claimed ones stop while it's on and come back, with everything kept, when it's off", async () => {
    course().updateCourse(courseId, { homeworkOnly: false });
    const { rosterEntry: dana, deviceToken } = aClaimedStudent(t, courseId);
    aSession(t, courseId);
    course().updateCourse(courseId, { homeworkOnly: true });
    expect(course().whoIs(deviceToken)).toBeNull();
    expect(course().whoIs(deviceToken, courseId)).toBeNull();
    expect(await code(() => course().claim(courseId, "1001", "another phone"))).toBe("claim.homework-only");
    course().updateCourse(courseId, { homeworkOnly: false });
    expect(course().whoIs(deviceToken)?.rosterEntry.id).toBe(dana.id);
    expect(course().listSessions(courseId)).toHaveLength(1);
  });

  it("a phone also claimed in another Course goes to that one", () => {
    const other = course().createCourse(t.lecturer.id, "Other").id;
    course().updateCourse(courseId, { homeworkOnly: false });
    aClaimedStudent(t, other, "1001", "phone");
    t.fakes.clock.set("2026-12-01T08:00:00.000Z");
    aClaimedStudent(t, courseId, "1001", "phone");
    expect(course().whoIs("phone")?.course.id).toBe(courseId);
    course().updateCourse(courseId, { homeworkOnly: true });
    expect(course().whoIs("phone")?.course.id).toBe(other);
  });
});

describe("Handing in for a Student", () => {
  let assignmentId: number;
  let dana: number;
  beforeEach(() => {
    assignmentId = anAssignmentWithCriteria(t, courseId, { dueAt: "2026-12-07T21:59:00.000Z" }).id;
    dana = course().addRosterEntry(courseId, "", "Dana Levi").id;
  });
  const handIn = (text: string, id = dana) => homework().handInFor(assignmentId, id, { text });

  it("can be reviewed at once, before the due date, and is never Late", async () => {
    await handIn("He go to school.");
    homework().startReviewRun(assignmentId);
    await t.jobs.runDue();
    t.fakes.clock.set("2026-12-20T08:00:00.000Z");
    const omar = course().addRosterEntry(courseId, "", "Omar").id;
    const v = await handIn("I like football.", omar);
    expect(v.submissions.map((s) => [s.studentName, s.late, s.review.status])).toEqual([
      ["Dana Levi", false, "drafted"],
      ["Omar", false, "not-started"],
    ]);
  });

  it("replaces work until it has a Review; then it must be removed first", async () => {
    await handIn("First");
    expect((await handIn("Second")).submissions.map((s) => s.text)).toEqual(["Second"]);
    homework().startReviewRun(assignmentId);
    expect(await code(() => handIn("Third"))).toBe("submission.reviewed");
    const { id } = homework().lecturerView(assignmentId).submissions[0]!;
    expect(await code(() => homework().removeSubmission(assignmentId, id))).toBe("review.running");
    await t.jobs.runDue();
    expect(await code(() => handIn("Third"))).toBe("submission.reviewed");
    expect((await homework().removeSubmission(assignmentId, id)).submissions).toEqual([]);
    expect((await handIn("Third")).submissions[0]).toMatchObject({ text: "Third", review: { status: "not-started" } });
  });

  it("is refused outside a Homework only Course, for another Course's Student, and with nothing in it", async () => {
    const other = course().createCourse(t.lecturer.id, "Other", { homeworkOnly: true }).id;
    const stranger = course().addRosterEntry(other, "", "Eve").id;
    await expect(handIn("Text", stranger)).rejects.toThrow(NotFoundError);
    expect(await code(() => handIn("  "))).toBe("submission.empty");
    course().updateCourse(courseId, { homeworkOnly: false });
    expect(await code(() => handIn("Text"))).toBe("submission.students-hand-in");
  });

  it("never removes what a Student handed in themselves", async () => {
    await homework().submit(assignmentId, dana, { text: "Mine" });
    const { id } = homework().lecturerView(assignmentId).submissions[0]!;
    expect(await code(() => homework().removeSubmission(assignmentId, id))).toBe("submission.not-yours");
  });
});
