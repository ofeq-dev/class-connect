import { describe, expect, it } from "vitest";
import { withStatus, type CachedComment, type CachedInbox } from "./comment-status";

const comment = (id: number, status: CachedComment["status"], createdAt: string, topicId = 1): CachedComment => ({
  id,
  topicId,
  status,
  createdAt,
});

const group = (commentIds: number[], to: string, topicId = 1) => ({
  kind: "reactions" as const,
  topicId,
  count: commentIds.length,
  to,
  commentIds,
});

const inbox = (): CachedInbox<CachedComment> => ({
  topics: [{ id: 1, open: 4 }, { id: 2, open: 0 }],
  pinned: [{ kind: "comment", comment: comment(1, "pinned", "2026-11-30T08:05:00Z") }],
  open: [
    { kind: "comment", comment: comment(3, "new", "2026-11-30T08:20:00Z") },
    group([4, 5], "2026-11-30T08:15:00Z"),
    { kind: "comment", comment: comment(2, "new", "2026-11-30T08:10:00Z") },
  ],
  dealtWith: [comment(6, "ignored", "2026-11-30T08:00:00Z")],
});

const ids = (data: CachedInbox<CachedComment>) => ({
  pinned: data.pinned.map((i) => (i.kind === "comment" ? i.comment.id : i.commentIds)),
  open: data.open.map((i) => (i.kind === "comment" ? i.comment.id : i.commentIds)),
  dealtWith: data.dealtWith.map((c) => c.id),
  open1: data.topics[0]!.open,
});

describe("applying a status change to the cached Comments before the server answers", () => {
  it("pins a Comment: it moves to the top list, newest first, with its status", () => {
    const after = withStatus(inbox(), [2], "pinned") as CachedInbox<CachedComment>;
    expect(ids(after)).toEqual({ pinned: [2, 1], open: [3, [4, 5]], dealtWith: [6], open1: 4 });
    expect(after.pinned[0]).toMatchObject({ comment: { id: 2, status: "pinned" } });
  });

  it("pins a quick-reaction group as one card, and unpins a Comment back into the list", () => {
    let after = withStatus(inbox(), [4, 5], "pinned") as CachedInbox<CachedComment>;
    expect(ids(after)).toEqual({ pinned: [[4, 5], 1], open: [3, 2], dealtWith: [6], open1: 4 });
    after = withStatus(after, [1], "new") as CachedInbox<CachedComment>;
    expect(ids(after)).toEqual({ pinned: [[4, 5]], open: [3, 2, 1], dealtWith: [6], open1: 4 });
  });

  it("moves an addressed Comment to Dealt with and an Ignored one back, keeping the open counts", () => {
    let after = withStatus(inbox(), [3], "addressed") as CachedInbox<CachedComment>;
    expect(ids(after)).toEqual({ pinned: [1], open: [[4, 5], 2], dealtWith: [3, 6], open1: 3 });
    after = withStatus(after, [6], "new") as CachedInbox<CachedComment>;
    expect(ids(after)).toEqual({ pinned: [1], open: [[4, 5], 2, 6], dealtWith: [3], open1: 4 });
  });

  it("drops an addressed group from the open lists; the refetch lists its Comments under Dealt with", () => {
    const after = withStatus(inbox(), [4, 5], "ignored") as CachedInbox<CachedComment>;
    expect(ids(after)).toEqual({ pinned: [1], open: [3, 2], dealtWith: [6], open1: 2 });
  });

  it("sets the status on a plain list of Comments and leaves the others alone", () => {
    const list = [comment(1, "new", "2026-11-30T08:05:00Z"), comment(2, "ignored", "2026-11-30T08:00:00Z")];
    expect(withStatus(list, [2], "new")).toEqual([list[0], { ...list[1], status: "new" }]);
  });
});
