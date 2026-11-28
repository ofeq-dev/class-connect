import { isOpen, type CommentStatus } from "../../shared/feedback";

/**
 * Optimistic Comment status changes: what the cached Comment queries look like once the server
 * has applied a status, so a pin (or any status change) shows at once instead of after the POST
 * and the refetch. The refetch that follows replaces the guess with the server's answer.
 */

/** The fields this needs from a Lecturer's Comment; the cached objects keep their other fields. */
export interface CachedComment {
  id: number;
  topicId: number;
  status: CommentStatus;
  createdAt: string;
}

type Group = { kind: "reactions"; topicId: number; count: number; to: string; commentIds: number[] };
type Item<C> = { kind: "comment"; comment: C } | Group;

/** The console's inbox, as cached. */
export interface CachedInbox<C extends CachedComment> {
  topics: { id: number; open: number }[];
  pinned: Item<C>[];
  open: Item<C>[];
  dealtWith: C[];
}

const isInbox = <C extends CachedComment>(data: unknown): data is CachedInbox<C> =>
  !!data && typeof data === "object" && "pinned" in data && "open" in data && "dealtWith" in data;

const itemIds = <C extends CachedComment>(item: Item<C>) => (item.kind === "comment" ? [item.comment.id] : item.commentIds);
const itemTime = <C extends CachedComment>(item: Item<C>) => (item.kind === "comment" ? item.comment.createdAt : item.to);
const newestFirst = <C extends CachedComment>(a: Item<C>, b: Item<C>) => itemTime(b).localeCompare(itemTime(a));

/** A cached Comment list or inbox with these Comments set to `status`; anything else unchanged. */
export function withStatus<T>(data: T, ids: number[], status: CommentStatus): T {
  const chosen = new Set(ids);
  if (Array.isArray(data)) {
    return data.map((c: CachedComment) => (chosen.has(c.id) ? { ...c, status } : c)) as T;
  }
  if (!isInbox(data)) return data;
  const inbox = data as CachedInbox<CachedComment>;

  const moves = (item: Item<CachedComment>) => itemIds(item).some((id) => chosen.has(id));
  const moving: Item<CachedComment>[] = [
    ...[...inbox.pinned, ...inbox.open].filter(moves),
    ...inbox.dealtWith.filter((c) => chosen.has(c.id)).map((comment) => ({ kind: "comment" as const, comment })),
  ];
  const opened = new Map<number, number>(); // topic → change in its open count
  const moved = moving.map((item): Item<CachedComment> => {
    const was = item.kind === "comment" ? item.comment.status : inbox.pinned.includes(item) ? "pinned" : "new";
    const delta = (isOpen(status) ? 1 : 0) - (isOpen(was) ? 1 : 0);
    const [topicId, n] = item.kind === "comment" ? [item.comment.topicId, 1] : [item.topicId, item.count];
    opened.set(topicId, (opened.get(topicId) ?? 0) + delta * n);
    return item.kind === "comment" ? { kind: "comment", comment: { ...item.comment, status } } : item;
  });

  const stay = (items: Item<CachedComment>[]) => items.filter((item) => !moves(item));
  /** The moved items, when the new status files them under `target`. */
  const movedInto = (target: CommentStatus) => (status === target ? moved : []);
  return {
    ...inbox,
    topics: inbox.topics.map((x) => ({ ...x, open: x.open + (opened.get(x.id) ?? 0) })),
    pinned: [...stay(inbox.pinned), ...movedInto("pinned")].sort(newestFirst),
    open: [...stay(inbox.open), ...movedInto("new")].sort(newestFirst),
    dealtWith: isOpen(status)
      ? inbox.dealtWith.filter((c) => !chosen.has(c.id))
      : [
          ...inbox.dealtWith.filter((c) => !chosen.has(c.id)),
          // A group's own Comments aren't cached; the refetch lists them here.
          ...moved.flatMap((item) => (item.kind === "comment" ? [item.comment] : [])),
        ].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  } as T;
}
