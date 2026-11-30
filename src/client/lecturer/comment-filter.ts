/**
 * The live screen's Comment filters, and the one rule for what counts as open: a Comment that is New
 * or Pinned, each quick reaction counted (a group of 3 counts 3). Every chip's count is the number
 * of open Comments its list shows, so the counts agree everywhere.
 *
 * - "session" (the default): this Session's Topic and General, plus Pinned Comments carried over
 *   from earlier Sessions (Pinned stays at the top until it is Addressed).
 * - "all": every Topic.
 * - a Topic id: that named Topic alone.
 */
export type CommentFilter = "session" | "all" | number;

type Item = { kind: "comment"; comment: { topicId: number } } | { kind: "reactions"; topicId: number; count: number };

export interface FilterableInbox<I extends Item = Item, D extends { topicId: number } = { topicId: number }> {
  topics: { id: number; name: string; kind: "general" | "session" | "named" }[];
  pinned: I[];
  open: I[];
  dealtWith: D[];
}

const topicOf = (item: Item) => (item.kind === "comment" ? item.comment.topicId : item.topicId);
const weight = (item: Item) => (item.kind === "reactions" ? item.count : 1);

export function filterInbox<I extends Item, D extends { topicId: number }>(inbox: FilterableInbox<I, D>, filter: CommentFilter) {
  const here = new Set(inbox.topics.filter((t) => t.kind !== "named").map((t) => t.id));
  const fits = (topicId: number, pinned: boolean) =>
    filter === "all" ? true : filter === "session" ? pinned || here.has(topicId) : topicId === filter;
  const pinned = inbox.pinned.filter((i) => fits(topicOf(i), true));
  const open = inbox.open.filter((i) => fits(topicOf(i), false));
  return {
    pinned,
    open,
    dealtWith: inbox.dealtWith.filter((d) => fits(d.topicId, false)),
    count: [...pinned, ...open].reduce((n, i) => n + weight(i), 0),
  };
}
