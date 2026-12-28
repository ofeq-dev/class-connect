import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sheetPayload } from "../../shared/sheet";
import { DomainError, NotFoundError } from "../errors";
import { anAssignmentWithCriteria, makeTestApp, type TestApp } from "../testing";
import { MAX_SCAN_BYTES } from ".";

let t: TestApp;
let courseId: number;
let assignmentId: number;
let codes: { rosterEntryId: number; name: string; code: string }[];
beforeEach(() => {
  t = makeTestApp();
  courseId = t.modules.course.createCourse(t.lecturer.id, "English 7B", { homeworkOnly: true }).id;
  t.modules.course.importRoster(courseId, "Dana\nNoa\nOmar");
  assignmentId = anAssignmentWithCriteria(t, courseId).id;
  codes = homework().sheetCodes(assignmentId);
});
afterEach(() => t.close());

const homework = () => t.modules.homework;
let shade = 0;
/** A different picture each time, as scans are. */
const jpeg = () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, shade++ % 256, shade >> 8]);
const codeOf = (name: string) => codes.find((c) => c.name === name)!;
const scan = (qr: string | null, image = jpeg()) => homework().addScan(assignmentId, { image, qr });
const sheet = (name: string, page: number) => scan(sheetPayload(codeOf(name).code, page));
const view = () => homework().scans(assignmentId);
const refusal = async (fn: () => unknown) => {
  try {
    await fn();
  } catch (err) {
    if (err instanceof DomainError) return err.code;
    throw err;
  }
  throw new Error("expected a refusal");
};

describe("Sorting a pile", () => {
  it("gives each page to its Student whatever the order, and says what is missing", async () => {
    await sheet("Omar", 2);
    await sheet("Dana", 1);
    await sheet("Omar", 1);
    const v = view();
    expect(v.pages.map((p) => [p.rosterEntryId, p.page, p.problem])).toEqual([
      [codeOf("Omar").rosterEntryId, 2, null],
      [codeOf("Dana").rosterEntryId, 1, null],
      [codeOf("Omar").rosterEntryId, 1, null],
    ]);
    expect(v.sheetPages).toBe(2);
    expect(v.students.map((s) => [s.name, s.missing])).toEqual([["Dana", [2]], ["Noa", [1, 2]], ["Omar", []]]);
    expect(v.confirmed).toBe(false);
  });

  it("asks about a page with no code, suggesting whose came before it", async () => {
    await scan(null);
    await sheet("Dana", 1);
    await scan(null);
    expect(view().pages.map((p) => [p.problem, p.suggestedEntryId])).toEqual([
      ["no-code", null],
      [null, null],
      ["no-code", codeOf("Dana").rosterEntryId],
    ]);
  });

  it("never places a page from another Assignment, or with a code it doesn't know", async () => {
    const other = anAssignmentWithCriteria(t, courseId, { title: "Unit 2" }).id;
    const old = homework().sheetCodes(other)[0]!;
    await scan(sheetPayload(old.code, 1));
    await scan("CC-000000000000-1");
    await scan("https://example.com");
    expect(view().pages.map((p) => [p.problem, p.rosterEntryId, p.otherAssignment])).toEqual([
      ["other-assignment", null, "Unit 2"],
      ["unknown-code", null, null],
      ["no-code", null, null],
    ]);
  });

  it("says a sheet is from another Course without naming its Assignment", async () => {
    const course = t.modules.course.createCourse(t.lecturer.id, "Other", { homeworkOnly: true }).id;
    t.modules.course.importRoster(course, "Eve");
    const theirs = anAssignmentWithCriteria(t, course, { title: "Secret" }).id;
    await scan(sheetPayload(homework().sheetCodes(theirs)[0]!.code, 1));
    expect(view().pages[0]).toMatchObject({ problem: "other-assignment", otherAssignment: null, rosterEntryId: null });
  });

  it("flags both copies of a repeated page, until one is deleted or moved", async () => {
    const first = await sheet("Dana", 1);
    const second = await sheet("Dana", 1);
    expect(view().pages.map((p) => p.problem)).toEqual(["repeat", "repeat"]);
    homework().placeScan(assignmentId, second.id, { rosterEntryId: codeOf("Dana").rosterEntryId, page: 2 });
    expect(view().pages.map((p) => p.problem)).toEqual([null, null]);
    expect((await homework().deleteScan(assignmentId, first.id)).pages).toHaveLength(1);
  });
});

describe("Confirming", () => {
  it("is refused while a page has a problem, and has to be done again when one is added or moved", async () => {
    expect(await refusal(() => homework().confirmScans(assignmentId))).toBe("scan.none");
    await sheet("Dana", 1);
    const lost = await scan(null);
    expect(await refusal(() => homework().confirmScans(assignmentId))).toBe("scan.unsorted");
    homework().placeScan(assignmentId, lost.id, { rosterEntryId: codeOf("Noa").rosterEntryId, page: 1 });
    expect(homework().confirmScans(assignmentId).confirmed).toBe(true);
    homework().placeScan(assignmentId, lost.id, { rosterEntryId: codeOf("Omar").rosterEntryId, page: 1 });
    expect(view().confirmed).toBe(false);
    homework().confirmScans(assignmentId);
    await sheet("Noa", 1);
    expect(view().confirmed).toBe(false);
  });

  it("refuses a page number or Student that can't be", async () => {
    const { id } = await scan(null);
    const dana = codeOf("Dana").rosterEntryId;
    for (const page of [0, 11, 1.5, NaN]) expect(await refusal(() => homework().placeScan(assignmentId, id, { rosterEntryId: dana, page }))).toBe("scan.bad-page");
    expect(() => homework().placeScan(assignmentId, id, { rosterEntryId: 999, page: 1 })).toThrow(NotFoundError);
  });
});

describe("The pictures", () => {
  it("are kept as they came, for this Assignment only", async () => {
    const image = jpeg();
    const { id } = await scan(null, image);
    expect([...(await homework().scanImage(assignmentId, id))]).toEqual([...image]);
    const other = anAssignmentWithCriteria(t, courseId, { title: "Unit 2" }).id;
    await expect(homework().scanImage(other, id)).rejects.toThrow(NotFoundError);
    expect(() => homework().placeScan(other, id, { rosterEntryId: 1, page: 1 })).toThrow(NotFoundError);
    await expect(homework().deleteScan(other, id)).rejects.toThrow(NotFoundError);
  });

  it("must be pictures, not too big, and in a Homework only Course", async () => {
    expect(await refusal(() => scan(null, new TextEncoder().encode("<svg onload=alert(1)>")))).toBe("scan.not-a-picture");
    const big = new Uint8Array(MAX_SCAN_BYTES + 1);
    big.set([0xff, 0xd8, 0xff]);
    expect(await refusal(() => scan(null, big))).toBe("scan.too-big");
    t.modules.course.updateCourse(courseId, { homeworkOnly: false });
    expect(await refusal(() => scan(null))).toBe("submission.students-hand-in");
  });

  it("go when the scan, the Student or the Course does, but not while another page has the same one", async () => {
    const stored = async (image: Uint8Array) => (await t.fakes.files.get(await hashOf(image))) !== null;
    const hashOf = (image: Uint8Array) => import("node:crypto").then((c) => c.createHash("sha256").update(image).digest("hex"));
    const [shared, danas, noas] = [jpeg(), jpeg(), jpeg()];
    const a = await scan(null, shared);
    const b = await scan(null, shared);
    await scan(sheetPayload(codeOf("Dana").code, 1), danas);
    await scan(sheetPayload(codeOf("Noa").code, 1), noas);
    await homework().deleteScan(assignmentId, a.id);
    expect(await stored(shared)).toBe(true);
    await homework().deleteScan(assignmentId, b.id);
    expect(await stored(shared)).toBe(false);
    await homework().deleteStudentData(codeOf("Dana").rosterEntryId);
    expect(await stored(danas)).toBe(false);
    expect(await stored(noas)).toBe(true);
    await homework().deleteCourseData(courseId);
    expect(await stored(noas)).toBe(false);
  });

  it("Delete all takes every page and leaves what was handed in", async () => {
    await sheet("Dana", 1);
    await homework().handInFor(assignmentId, codeOf("Dana").rosterEntryId, { text: "He go." });
    expect((await homework().deleteScans(assignmentId)).pages).toEqual([]);
    expect(homework().lecturerView(assignmentId).submissions).toHaveLength(1);
  });
});
