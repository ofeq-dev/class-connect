import { describe, expect, it } from "vitest";
import { filterInbox, type FilterableInbox } from "./comment-filter";

// Topics: 10 this Session, 11 General, 12 a named Topic ("Exam"), 9 an earlier Session.
const c = (id: number, topicId: number, status: "new" | "pinned" | "addressed" = "new") => ({
  kind: "comment" as const,
  comment: { id, topicId, status },
});
const reactions = (topicId: number, n: number) => ({ kind: "reactions" as const, topicId, count: n, commentIds: [] });

type TestItem = ReturnType<typeof c> | ReturnType<typeof reactions>;
const inbox: FilterableInbox<TestItem, { id: number; topicId: number; status: string }> = {
  topics: [
    { id: 10, name: "Mon 30 Nov 10:00", kind: "session" },
    { id: 11, name: "General", kind: "general" },
    { id: 12, name: "Exam", kind: "named" },
  ],
  // Pinned carries over from an earlier Session's Topic until it is Addressed.
  pinned: [c(1, 10, "pinned"), c(2, 9, "pinned")],
  open: [c(3, 10), reactions(10, 3), c(4, 11), c(5, 12)],
  dealtWith: [{ id: 6, topicId: 10, status: "addressed" }],
};

describe("the live screen's Comment filters", () => {
  it("defaults to this Session plus General, with carried-over pins", () => {
    const shown = filterInbox(inbox, "session");
    expect(shown.pinned.map((i) => i.kind === "comment" && i.comment.id)).toEqual([1, 2]);
    expect(shown.open).toEqual([c(3, 10), reactions(10, 3), c(4, 11)]);
    expect(shown.count).toBe(7); // 2 pinned + 1 + 3 reactions + 1
  });

  it("shows everything under All Topics", () => {
    expect(filterInbox(inbox, "all").count).toBe(8);
  });

  it("shows one named Topic on its own chip", () => {
    const exam = filterInbox(inbox, 12);
    expect(exam.pinned).toEqual([]);
    expect(exam.open).toEqual([c(5, 12)]);
    expect(exam.count).toBe(1);
  });

  it("counts each chip by the same rule as the list it shows: every open Comment, each reaction counted", () => {
    for (const filter of ["session", "all", 12] as const) {
      const shown = filterInbox(inbox, filter);
      const listed = [...shown.pinned, ...shown.open].reduce((n, i) => n + (i.kind === "reactions" ? i.count : 1), 0);
      expect(shown.count).toBe(listed);
    }
  });

  it("filters Dealt with the same way", () => {
    expect(filterInbox(inbox, "session").dealtWith.map((d) => d.id)).toEqual([6]);
    expect(filterInbox(inbox, 12).dealtWith).toEqual([]);
  });
});
