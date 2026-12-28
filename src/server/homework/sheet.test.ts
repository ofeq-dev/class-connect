import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readSheetPayload, sheetPayload } from "../../shared/sheet";
import { DomainError } from "../errors";
import { aCourse, anAssignmentWithCriteria, aRoster, makeTestApp, type TestApp } from "../testing";

let t: TestApp;
let courseId: number;
let assignmentId: number;
let pdf: Uint8Array;
beforeEach(async () => {
  t = makeTestApp();
  courseId = aCourse(t).id;
  assignmentId = anAssignmentWithCriteria(t, courseId).id;
  pdf = new Uint8Array(await readFile("fixtures/submissions/05-noa.pdf"));
});
afterEach(() => t.close());

const homework = () => t.modules.homework;
const attach = (id = assignmentId, bytes = pdf) => homework().attachSheet(id, { pdf: bytes, fileName: "unit-3.pdf" });
const refusal = async (p: Promise<unknown>) => p.then(() => "none", (e) => (e instanceof DomainError ? e.code : String(e)));

describe("The blank sheet", () => {
  it("gives its text and pages without saving anything", async () => {
    const read = await homework().readSheet(pdf);
    expect(read.pages).toBeGreaterThan(0);
    expect(read.text.length).toBeGreaterThan(100);
    expect(homework().lecturerView(assignmentId).sheet).toBeNull();
  });

  it("is kept, replaced and removed, and its file goes when nothing uses it", async () => {
    expect((await attach()).sheet).toEqual({ fileName: "unit-3.pdf" });
    expect(Buffer.from((await homework().sheetFile(assignmentId)).bytes).equals(Buffer.from(pdf))).toBe(true);
    const other = anAssignmentWithCriteria(t, courseId, { title: "Another" }).id;
    await attach(other);
    expect((await homework().removeSheet(assignmentId)).sheet).toBeNull();
    await expect(homework().sheetFile(assignmentId)).rejects.toThrow(/Sheet/);
    // The other Assignment has the same PDF, so the one stored copy stays.
    expect((await homework().sheetFile(other)).fileName).toBe("unit-3.pdf");
    // So does one that a Student handed in.
    const [student] = aRoster(t, courseId, 1);
    await homework().submit(assignmentId, student!.id, { pdf, fileName: "mine.pdf" });
    await homework().removeSheet(other);
    expect((await homework().submissionFile(assignmentId, student!.id)).bytes.length).toBe(pdf.length);
  });

  it("replacing it with the same PDF keeps the file", async () => {
    await attach();
    await attach();
    expect((await homework().sheetFile(assignmentId)).bytes.length).toBe(pdf.length);
  });

  it("refuses something that isn't a PDF, or is too big", async () => {
    expect(await refusal(homework().readSheet(new TextEncoder().encode("Dear class")))).toBe("sheet.bad-pdf");
    expect(await refusal(attach(assignmentId, new Uint8Array(10 * 1024 * 1024 + 1)))).toBe("sheet.too-big");
    expect(homework().lecturerView(assignmentId).sheet).toBeNull();
  });
});

describe("Sheet codes", () => {
  it("gives each Student their own, the same every time, and adds one for a Student who joins", () => {
    aRoster(t, courseId, 3);
    const first = homework().sheetCodes(assignmentId);
    expect(new Set(first.map((s) => s.code)).size).toBe(3);
    const late = t.modules.course.addRosterEntry(courseId, "2001", "Zoe Late");
    const again = homework().sheetCodes(assignmentId);
    expect(again).toHaveLength(4);
    expect(again).toEqual(expect.arrayContaining(first));
    expect(homework().findSheet(again.find((s) => s.rosterEntryId === late.id)!.code)).toEqual({ assignmentId, rosterEntryId: late.id });
  });

  it("says nothing about the Student, and an unknown one finds nothing", () => {
    aRoster(t, courseId, 1);
    const [s] = homework().sheetCodes(assignmentId);
    expect(readSheetPayload(sheetPayload(s!.code, 2))).toEqual({ code: s!.code, page: 2 });
    expect(homework().findSheet("000000000000")).toBeNull();
  });

  it("differ between Assignments, and go with the Student or the Assignment", async () => {
    const [a, b] = aRoster(t, courseId, 2);
    const other = anAssignmentWithCriteria(t, courseId, { title: "Another" }).id;
    const codes = homework().sheetCodes(assignmentId);
    const others = homework().sheetCodes(other);
    expect(codes.some((s) => others.some((o) => o.code === s.code))).toBe(false);
    await homework().deleteStudentData(a!.id);
    expect(homework().findSheet(codes.find((s) => s.rosterEntryId === a!.id)!.code)).toBeNull();
    const mine = codes.find((s) => s.rosterEntryId === b!.id)!.code;
    expect(homework().findSheet(mine)).not.toBeNull();
    await homework().deleteCourseData(courseId);
    expect(homework().findSheet(mine)).toBeNull();
  });
});

it("a Student's view never has the sheet or a code", async () => {
  const [student] = aRoster(t, courseId, 1);
  await attach();
  const [s] = homework().sheetCodes(assignmentId);
  const seen = JSON.stringify(homework().studentView(assignmentId, student!.id));
  expect(seen).not.toContain("unit-3.pdf");
  expect(seen).not.toContain(s!.code);
});
