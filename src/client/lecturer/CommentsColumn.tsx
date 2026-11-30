import { isOpen } from "../../shared/feedback";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, ok } from "../api";
import { arriveClass, useArrivals } from "../motion";
import { Time, useAgeStyle } from "../Time";
import { useToast } from "../toast";
import { BackIcon, CheckIcon, IgnoreIcon, PinIcon } from "./icons";
import { withStatus } from "./comment-status";
import { STATUS_LABEL, useInbox, type CommentStatus } from "./queries";
import { Chip, Plate } from "../ui/marks";
import { filterInbox, type CommentFilter } from "./comment-filter";

type Inbox = NonNullable<ReturnType<typeof useInbox>["data"]>;
type Item = Inbox["open"][number];
export type LecturerComment = Inbox["dealtWith"][number];

/**
 * Sets statuses with Undo: the toast puts every Comment back to the status it had. Each change
 * shows at once in every cached Comment list (optimistic), then the refetch confirms it; a
 * refused change puts the lists back.
 */
export function useSetStatus(courseId: string) {
  const client = useQueryClient();
  const toast = useToast();
  const route = api.api.lecturer.courses[":courseId"].comments.status;
  const send = async (ids: number[], status: CommentStatus) =>
    ok(await route.$post({ param: { courseId }, json: { ids, status } }));
  const comments = { queryKey: ["comments"] };
  async function showNow(ids: number[], status: CommentStatus) {
    await client.cancelQueries(comments);
    const before = client.getQueriesData(comments);
    client.setQueriesData(comments, (data: unknown) => (data === undefined ? data : withStatus(data, ids, status)));
    return before;
  }
  const putBack = (before: Awaited<ReturnType<typeof showNow>>) => {
    for (const [key, data] of before) client.setQueryData(key, data);
  };

  type Change = { before: { id: number; status: CommentStatus }[]; status: CommentStatus };
  const mutation = useMutation({
    mutationKey: ["comment-status"],
    mutationFn: (change: Change) => send(change.before.map((c) => c.id), change.status),
    onMutate: (change: Change) => showNow(change.before.map((c) => c.id), change.status),
    onError: (_error, _change, before) => before && putBack(before),
    // While another change is still on its way, its own settle refetches; refetching now would
    // briefly show the server's state without it (two quick pins flickering).
    onSettled: () => (client.isMutating({ mutationKey: ["comment-status"] }) > 1 ? undefined : client.invalidateQueries(comments)),
    onSuccess: (_, change) => {
      const n = change.before.length;
      const what = n === 1 ? "Comment" : `${n} Comments`;
      const message = change.status === "new" ? "Back in the list" : `${what} ${STATUS_LABEL[change.status].toLowerCase()}`;
      toast.show(message, () => {
        const byStatus = new Map<CommentStatus, { id: number }[]>();
        for (const c of change.before) byStatus.set(c.status, [...(byStatus.get(c.status) ?? []), c]);
        void Promise.all(
          [...byStatus].map(async ([status, cs]) => {
            const ids = cs.map((c) => c.id);
            const before = await showNow(ids, status);
            await send(ids, status).catch(() => putBack(before));
          }),
        ).then(() => client.invalidateQueries(comments));
      });
    },
  });
  return { mutate: mutation.mutate, error: mutation.error, toast: toast.view };
}

/**
 * The live screen's Comments column: filter chips (this Session plus General by default, each named
 * Topic, All Topics), each with its open count by one rule (comment-filter.ts); pinned on top, grouped
 * quick reactions, and Dealt with.
 */
export function CommentsColumn({ courseId, sessionId }: { courseId: string; sessionId: string }) {
  const inbox = useInbox(courseId, sessionId);
  const setStatus = useSetStatus(courseId);
  const [filter, setFilter] = useState<CommentFilter>("session");
  const [showDone, setShowDone] = useState(false);
  const data = inbox.data;
  const sessionTopic = data?.topics.find((x) => x.kind === "session")?.id;
  const named = data?.topics.filter((x) => x.kind === "named") ?? [];
  // A named Topic archived since it was chosen falls back to the default.
  const current = typeof filter === "number" && !named.some((x) => x.id === filter) ? "session" : filter;
  const shown = data ? filterInbox(data, current) : null;
  const pinned = shown?.pinned ?? [];
  const open = shown?.open ?? [];
  const done = shown?.dealtWith ?? [];
  const isNew = useArrivals(data && [...data.pinned, ...data.open].map(key));

  const act = (comments: { id: number; status: CommentStatus }[], status: CommentStatus) =>
    setStatus.mutate({ before: comments.map((c) => ({ id: c.id, status: c.status })), status });

  return (
    <section data-s="cm" aria-busy={!data}>
      <Plate title="Comments">{shown && <span className="meta num">{shown.count} open</span>}</Plate>
      <div className="body">
        {inbox.error && <p className="error">{inbox.error.message}</p>}
        {data && (
          <div className="chips" role="group" aria-label="Show Comments from">
            <Chip label="This Session" count={filterInbox(data, "session").count} noun="open Comment" pressed={current === "session"} onClick={() => setFilter("session")} />
            {named.map((x) => (
              <Chip key={x.id} label={x.name} count={filterInbox(data, x.id).count} noun="open Comment" pressed={current === x.id} onClick={() => setFilter(x.id)} />
            ))}
            <Chip label="All Topics" count={filterInbox(data, "all").count} noun="open Comment" pressed={current === "all"} onClick={() => setFilter("all")} />
          </div>
        )}
        <div className="cm-list" aria-live="polite">
          {pinned.map((item) => (
            <ItemCard key={key(item)} item={item} pinned fresh={isNew(key(item))} sessionTopic={sessionTopic} showTopic act={act} />
          ))}
          {open.map((item) => (
            <ItemCard key={key(item)} item={item} fresh={isNew(key(item))} sessionTopic={sessionTopic} showTopic act={act} />
          ))}
          {data && !pinned.length && !open.length && <p className="empty">All caught up.</p>}
        </div>
        {data && (
          <button className="more" onClick={() => setShowDone(!showDone)} aria-expanded={showDone}>
            {showDone ? "▾" : "▸"} Dealt with ({done.length})
          </button>
        )}
        {showDone && (
          <div className="cm-list">
            {done.map((c) => (
              <div className="card cm" key={c.id}>
                <div className="body">
                  <div className="cm-text">{c.text}</div>
                  <div className="cm-meta">
                    <CommentMeta c={c} sessionTopic={sessionTopic} showTopic />
                    <span>{STATUS_LABEL[c.status]}</span>
                  </div>
                </div>
                <span className="icons">
                  <StatusSelect status={c.status} onChange={(status) => act([c], status)} />
                  <button className="ib" aria-label="Back to the list" title="Back to the list" onClick={() => act([c], "new")}>
                    <BackIcon />
                  </button>
                </span>
              </div>
            ))}
          </div>
        )}
        {setStatus.error && <p className="error">{setStatus.error.message}</p>}
        {setStatus.toast}
      </div>
    </section>
  );
}

const key = (item: Item) => (item.kind === "comment" ? `c${item.comment.id}` : `g${item.commentIds.join(",")}`);

type Act = (comments: { id: number; status: CommentStatus }[], status: CommentStatus) => void;

function ItemCard(props: { item: Item; pinned?: boolean; fresh: boolean; sessionTopic?: number; showTopic: boolean; act: Act }) {
  const { item, pinned = false, act } = props;
  const age = useAgeStyle(item.kind === "comment" ? item.comment.createdAt : item.to);
  const cls = `card cm aged${pinned ? " pinned" : ""}${arriveClass(props.fresh)}`;
  const [who, setWho] = useState(false);
  const status: CommentStatus = pinned ? "pinned" : "new";
  const members = item.kind === "comment" ? [{ id: item.comment.id, status }] : item.commentIds.map((id) => ({ id, status }));
  const icons = (
    <span className="icons">
      <button
        className={`ib ${pinned ? "on" : ""}`}
        aria-label={pinned ? "Unpin" : "Pin to top"}
        aria-pressed={pinned}
        title={pinned ? "Unpin" : "Pin to top"}
        onClick={() => act(members, pinned ? "new" : "pinned")}
      >
        <PinIcon />
      </button>
      <button className="ib ok" aria-label="Addressed" title="Addressed" onClick={() => act(members, "addressed")}>
        <CheckIcon />
      </button>
      <button className="ib bad" aria-label="Ignore" title="Ignore" onClick={() => act(members, "ignored")}>
        <IgnoreIcon />
      </button>
    </span>
  );

  if (item.kind === "comment") {
    return (
      <div className={cls} style={age}>
        <div className="body">
          <div className="cm-text">{item.comment.text}</div>
          <div className="cm-meta">
            <CommentMeta c={item.comment} sessionTopic={props.sessionTopic} showTopic={props.showTopic} />
          </div>
        </div>
        {icons}
      </div>
    );
  }
  const people = [...item.named, ...(item.anonymous ? [`${item.anonymous} anonymous`] : [])].join(", ");
  return (
    <div className={cls} style={age}>
      <span className="n"><span className="hl">×{item.count}</span></span>
      <div className="body">
        <div className="cm-text"><b>{item.text}</b></div>
        <div className="cm-meta">
          {props.showTopic && item.topicId !== props.sessionTopic && <span>{item.topicName}</span>}
          <span className="num"><Time at={item.from} />–<Time at={item.to} /></span>
          {who && <span>{people}</span>}
          <button className="link small" onClick={() => setWho(!who)} aria-expanded={who}>
            {who ? "hide names" : "who?"}
          </button>
        </div>
      </div>
      {icons}
    </div>
  );
}

/** Author (or Anonymous), the Topic when it isn't this Session's, before / after, presence and time. */
export function CommentMeta({ c, sessionTopic, showTopic = true }: { c: LecturerComment; sessionTopic?: number; showTopic?: boolean }) {
  return (
    <>
      <b>{c.author?.name ?? "Anonymous"}</b>
      {showTopic && c.topicId !== sessionTopic && <span>{c.topicName}</span>}
      {c.timing && c.timing !== "during" && <span>{c.timing} the Session</span>}
      {c.present !== null && <span>{c.present ? "checked in" : "not checked in"}</span>}
      <Time className="num" at={c.createdAt} />
    </>
  );
}

/** Every status for every Comment, Ignored and Addressed included, so any can be moved back. */
export function StatusSelect({ status, onChange }: { status: CommentStatus; onChange: (status: CommentStatus) => void }) {
  return (
    <select className="status-select" aria-label="Status" value={status} onChange={(e) => onChange(e.target.value as CommentStatus)}>
      {(Object.keys(STATUS_LABEL) as CommentStatus[]).map((s) => (
        <option key={s} value={s}>{STATUS_LABEL[s]}</option>
      ))}
    </select>
  );
}

/**
 * One Comment with its actions, on the all-comments screen and the Course page: pin, Addressed
 * and Ignore while open, Back to the list once dealt with (one set of controls, as on the live screen).
 */
export function CommentCard(props: {
  c: LecturerComment;
  act: (status: CommentStatus) => void;
  showDate?: boolean;
  /** Grey out with age, as in a live list (the Course page); off for the history screen. */
  aged?: boolean;
  /** Arrived over Live events after the list loaded: animate it in. */
  fresh?: boolean;
}) {
  const { c, act, showDate = false } = props;
  const pinned = c.status === "pinned";
  const age = useAgeStyle(c.createdAt);
  return (
    <div
      className={`card cm${pinned ? " pinned" : ""}${props.aged ? " aged" : ""}${arriveClass(!!props.fresh)}`}
      style={props.aged ? age : undefined}
    >
      <div className="body">
        <div className={`cm-text ${isOpen(c.status) ? "" : "muted"}`}>{c.text}</div>
        <div className="cm-meta">
          <CommentMeta c={c} />
          {showDate && (
            <Time className="num" at={c.createdAt} format="day" />
          )}
        </div>
      </div>
      <span className="icons">
        {isOpen(c.status) ? (
          <>
            <button
              className={`ib ${pinned ? "on" : ""}`}
              aria-label={pinned ? "Unpin" : "Pin to top"}
              aria-pressed={pinned}
              title={pinned ? "Unpin" : "Pin to top"}
              onClick={() => act(pinned ? "new" : "pinned")}
            >
              <PinIcon />
            </button>
            <button className="ib ok" aria-label="Addressed" title="Addressed" onClick={() => act("addressed")}>
              <CheckIcon />
            </button>
            <button className="ib bad" aria-label="Ignore" title="Ignore" onClick={() => act("ignored")}>
              <IgnoreIcon />
            </button>
          </>
        ) : (
          <button className="ib" aria-label="Back to the list" title="Back to the list" onClick={() => act("new")}>
            <BackIcon />
          </button>
        )}
      </span>
    </div>
  );
}
