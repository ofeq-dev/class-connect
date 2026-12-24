import { Time } from "../Time";
import { escapeTo } from "../ui/fields";
import { TimeField } from "../ui/TimeField";
import { TopicSelect } from "../ui/TopicSelect";
import { defaultTopic } from "../../shared/topics";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { TickIcon } from "../ui/icons";
import { api, ok } from "../api";
import { useToast } from "../ui/toast";
import { useConfirm } from "../ui/confirm";
import { currentPoll, useProjector, useSessionPolls, useSessions, useTopics, type LecturerPoll } from "./queries";
import { CorrectMark, Plate } from "../ui/marks";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * The live console's Poll column (pink): the current Poll (the last one touched, else open, else next
 * scheduled, else the most recent), the rest behind "All polls (n)", and "+ New poll" always. Closing
 * ends voting; then Reopen (Votes kept), Restart (Votes cleared) or Share results. Only one Poll is
 * open at a time: when an action closes another, a toast says so with Undo (reopening it).
 * The projector follows: a Poll goes up when it opens and its results when shared (the live header's
 * Clear screen clears them); Show on screen puts the Poll on the card back up.
 */
export function PollColumn(props: { courseId: string; sessionId: string }) {
  const { courseId, sessionId } = props;
  const client = useQueryClient();
  const polls = useSessionPolls(courseId, sessionId);
  const [focus, setFocus] = useState<number | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const current = currentPoll(polls.data, focus);
  const toast = useToast();
  const confirm = useConfirm();
  const projector = useProjector(courseId);
  const onScreen = projector.data?.view.poll?.id;
  const show = useMutation({
    mutationFn: async (pollId: number) =>
      ok(
        await api.api.lecturer.courses[":courseId"].projector["show-poll"][":pollId"].$post({
          param: { courseId, pollId: String(pollId) },
        }),
      ),
    onSuccess: (data) => client.setQueryData(["projector", "course", Number(courseId)], data),
  });

  const pollRoute = api.api.lecturer.courses[":courseId"].polls[":pollId"];
  const refetch = () => client.invalidateQueries({ queryKey: ["polls"] });
  /** After an action that opened a Poll: say which open one it closed, with Undo. */
  const closedOther = (poll: PollChange) => {
    const other = poll.closedPoll;
    if (!other) return;
    toast.show(`Closed “${other.question || "Untitled poll"}”`, () => action.mutate({ id: other.id, verb: "reopen" }));
  };
  const action = useMutation({
    mutationFn: async ({ id, verb }: { id: number; verb: Verb }): Promise<LecturerPoll & Partial<PollChange>> => {
      const param = { courseId, pollId: String(id) };
      if (verb === "open") return ok(await pollRoute.open.$post({ param }));
      if (verb === "reopen") return ok(await pollRoute.reopen.$post({ param }));
      if (verb === "restart") return ok(await pollRoute.restart.$post({ param }));
      if (verb === "close") return ok(await pollRoute.close.$post({ param }));
      if (verb === "share") return ok(await pollRoute.share.$post({ param }));
      return ok(await pollRoute.copy.$post({ param }));
    },
    onSuccess: (poll, { verb }) => {
      void refetch();
      if (verb === "copy") setForm(formFrom(poll));
      else setFocus(poll.id);
      if (poll.closedPoll) closedOther(poll as PollChange);
    },
  });
  const act = async (p: LecturerPoll, verb: Verb) => {
    if (
      verb === "restart" &&
      p.votes > 0 &&
      !(await confirm({
        title: "Restart this Poll?",
        body: `This clears ${plural(p.votes, "Vote")} and opens the Poll again from zero.`,
        action: "Restart Poll",
      }))
    ) {
      return;
    }
    action.mutate({ id: p.id, verb });
  };
  const error = action.error ?? show.error;
  return (
    <section data-s="poll" aria-busy={!polls.data}>
      <Plate title="Poll">{current && current.status !== "draft" && current.status !== "scheduled" && <span className="meta num">{plural(current.votes, "vote")}</span>}</Plate>
      <div className="body">
      {polls.error && <p className="error">{polls.error.message}</p>}
      {form ? (
        <PollForm
          courseId={courseId}
          sessionId={sessionId}
          initial={form}
          onDone={(poll) => {
            setForm(null);
            if (poll) {
              setFocus(poll.id);
              closedOther(poll);
            }
          }}
        />
      ) : (
        polls.data && (
          <>
            <Glance
              poll={current}
              busy={action.isPending}
              act={(verb) => current && act(current, verb)}
              edit={() => current && setForm(formFrom(current))}
              onScreen={!!current && onScreen === current.id}
              show={current && projector.data ? () => show.mutate(current.id) : undefined}
              showing={show.isPending}
            />
            <button className="btn" onClick={() => setForm(blankForm())}>+ New poll</button>
          </>
        )
      )}
      {error && <p className="error" role="alert">{error.message}</p>}
      {toast.view}
      {polls.data && polls.data.length > 0 && (
        <>
          <button className="more" onClick={() => setListOpen(!listOpen)} aria-expanded={listOpen}>
            {listOpen ? "▾" : "▸"} All polls ({polls.data.length})
          </button>
          {listOpen && (
            <div>
              {polls.data.map((p) => (
                <div className="prow" key={p.id}>
                  <StatusChip poll={p} />
                  <button className="grow" onClick={() => setFocus(p.id)} title="Show on the card">
                    {p.question || "Untitled poll"}
                    {p.status === "closed" && <span className="small muted"> {plural(p.votes, "vote")}</span>}
                  </button>
                  {!p.shared && (
                    <button className="link small" onClick={() => setForm(formFrom(p))}>Edit</button>
                  )}
                  {p.status === "draft" && p.complete && (
                    <button className="btn sm" onClick={() => action.mutate({ id: p.id, verb: "open" })}>Open</button>
                  )}
                  {p.rerunnable && (
                    <button className="link small" onClick={() => act(p, "reopen")}>Reopen</button>
                  )}
                  {p.status === "closed" && (
                    <button className="link small" onClick={() => action.mutate({ id: p.id, verb: "copy" })}>Copy</button>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
      </div>
    </section>
  );
}

type Verb = "open" | "reopen" | "restart" | "close" | "share" | "copy";
/** What the server returns from an action that may open a Poll. */
type PollChange = LecturerPoll & { closedPoll: { id: number; question: string } | null };

function StatusChip({ poll }: { poll: LecturerPoll }) {
  if (poll.status === "open") return <span className="chip c-go">Open</span>;
  if (poll.status === "scheduled") return <span className="chip c-warn">{poll.opensAt ? <Time at={poll.opensAt} /> : "Scheduled"}</span>;
  if (poll.status === "closed") return <span className="chip c-mute">{poll.shared ? "Shared" : "Closed"}</span>;
  return <span className="chip c-mute">{poll.complete ? "Saved" : "Draft"}</span>;
}

function Bars({ poll }: { poll: LecturerPoll }) {
  return (
    <div className="bars">
      {poll.options.map((o) => {
        const pct = poll.votes ? Math.round((o.votes * 100) / poll.votes) : 0;
        return (
          <div className="bar" key={o.id}>
            <i style={{ width: `${pct}%` }} />
            <span dir="auto">
              {o.label}
              {poll.correctOptionId === o.id && <CorrectMark />}
            </span>
            <b>{o.votes}</b>
          </div>
        );
      })}
    </div>
  );
}

function Glance(props: {
  poll: LecturerPoll | undefined;
  busy: boolean;
  act: (verb: "open" | "reopen" | "restart" | "close" | "share" | "copy") => void;
  edit: () => void;
  /** Whether this Poll is what the projector shows now. */
  onScreen: boolean;
  /** Show on screen, for an open or closed Poll that isn't up (after Clear screen, or replaced). */
  show?: () => void;
  showing: boolean;
}) {
  const { poll: p, busy } = props;
  if (!p) return <p className="empty">No poll running.</p>;
  const question = <div className="poll-q" dir="auto">{p.question || "Untitled poll"}</div>;
  const screen = props.onScreen ? (
    <span className="small muted">On the projector</span>
  ) : (
    props.show && (
      <button className="link small" disabled={props.showing} onClick={props.show}>
        Show on screen
      </button>
    )
  );

  if (p.status === "open") {
    return (
      <>
        <div className="state">
          <span className="dot on" />
          <span className="grow" aria-live="polite">
            Open · {plural(p.votes, "vote")}
            {p.closesAt && <> · closes <Time at={p.closesAt} /></>}
          </span>
        </div>
        {question}
        <Bars poll={p} />
        <div className="row">
          <button className="btn primary" disabled={busy} onClick={() => props.act("close")}>Close poll</button>
          <button className="link small" onClick={props.edit}>Edit</button>
          {screen}
        </div>
      </>
    );
  }
  if (p.status === "closed") {
    return (
      <>
        <div className="state">
          <span className="dot" />
          <span className="grow">
            Closed{p.closesAt && <> <Time at={p.closesAt} /></>} · {plural(p.votes, "vote")} ·{" "}
            {p.shared ? "results shared" : "only you see the results"}
          </span>
        </div>
        {question}
        <Bars poll={p} />
        {p.explanation && <p className="small" dir="auto">{p.explanation}</p>}
        {!p.shared && (
          <div className="row">
            {p.rerunnable && (
              <>
                <button className="btn" disabled={busy} onClick={() => props.act("reopen")}>Reopen</button>
                <button className="btn del" disabled={busy} onClick={() => props.act("restart")}>Restart</button>
              </>
            )}
            <button className="btn primary" disabled={busy} onClick={() => props.act("share")}>Share results</button>
          </div>
        )}
        <div className="row">
          {!p.shared && <button className="link small" onClick={props.edit}>Edit</button>}
          {!p.rerunnable && <button className="link small" disabled={busy} onClick={() => props.act("copy")}>Copy</button>}
          {screen}
        </div>
      </>
    );
  }
  if (p.status === "scheduled") {
    return (
      <>
        <div className="state">
          <span className="dot" />
          <span className="grow">Next poll opens {p.opensAt && <Time at={p.opensAt} />}</span>
        </div>
        {question}
        <div className="row">
          <button className="btn sm" disabled={busy} onClick={() => props.act("open")}>Open now</button>
          <button className="link small" onClick={props.edit}>Edit</button>
        </div>
      </>
    );
  }
  return (
    <>
      <div className="state">
        <span className="dot" />
        <span className="grow">Saved · not open yet</span>
      </div>
      {question}
      <div className="row">
        {p.complete && (
          <button className="btn sm" disabled={busy} onClick={() => props.act("open")}>Open now</button>
        )}
        <button className="link small" onClick={props.edit}>Edit</button>
      </div>
    </>
  );
}

interface FormState {
  editId?: number;
  /** Editing a Poll that has opened: only the question and answers; new answers clear its Votes. */
  opened?: { votes: number; answers: string[] };
  topicId?: number;
  question: string;
  options: string[];
  /** The index in `options` of the correct answer, or null for an opinion Poll. */
  correct: number | null;
  explanation: string;
  opens: "now" | "at" | "later";
  openAt: string;
  closes: "hand" | "after";
  minutes: number;
  /** Topic, Opens and Closes are folded away until "More options". */
  more: boolean;
}

const hhmm = (d: Date) => d.toTimeString().slice(0, 5);
const blankForm = (): FormState => ({
  question: "",
  options: ["", "", ""],
  correct: null,
  explanation: "",
  opens: "now",
  openAt: hhmm(new Date(Date.now() + 10 * 60_000)),
  closes: "hand",
  minutes: 3,
  more: false,
});
const formFrom = (p: LecturerPoll): FormState => ({
  editId: p.shared ? undefined : p.id,
  opened:
    p.status === "open" || p.status === "closed" ? { votes: p.votes, answers: p.options.map((o) => o.label) } : undefined,
  topicId: p.topicId,
  question: p.question,
  options: [...p.options.map((o) => o.label), ...(p.options.length < 2 ? [""] : [])],
  correct: p.correctOptionId === null ? null : p.options.findIndex((o) => o.id === p.correctOptionId),
  explanation: p.explanation ?? "",
  opens: p.status === "scheduled" ? "at" : "later",
  openAt: p.opensAt ? hhmm(new Date(p.opensAt)) : blankForm().openAt,
  closes: p.closeAfterMinutes ? "after" : "hand",
  minutes: p.closeAfterMinutes ?? 3,
  more: true,
});

/** "At" a time today, on this laptop's clock. */
function todayAt(time: string): string {
  const [h, m] = time.split(":").map(Number);
  const d = new Date();
  d.setHours(h ?? 0, m ?? 0, 0, 0);
  return d.toISOString();
}

/**
 * "+ New poll" (and Edit): question and 2–6 answers, then Open poll. Under "More options": Topic,
 * Opens now / at a time / later, and Closes by hand / after N min.
 */
function PollForm(props: {
  courseId: string;
  sessionId: string;
  initial: FormState;
  onDone: (poll: PollChange | null) => void;
}) {
  const { courseId, sessionId } = props;
  const client = useQueryClient();
  const topics = useTopics(courseId);
  const sessions = useSessions(courseId);
  const [f, setF] = useState(props.initial);
  const confirm = useConfirm();
  const set = (patch: Partial<FormState>) => setF((prev) => ({ ...prev, ...patch }));
  // Default Topic: this Session's.
  const sessionTopic = topics.data?.find((x) => x.kind === "session" && x.sessionId === Number(sessionId))?.id;
  const topicId = f.topicId ?? sessionTopic ?? defaultTopic(topics.data ?? [], sessions.data?.today ?? "")?.id;

  const save = useMutation({
    mutationFn: async (clearVotes: boolean) => {
      const json = {
        topicId: topicId ?? 0,
        question: f.question,
        options: f.options,
        correctOption: f.correct ?? undefined,
        explanation: f.correct === null ? undefined : f.explanation,
        opensAt: f.opens === "now" ? "now" : f.opens === "at" ? todayAt(f.openAt) : undefined,
        closeAfterMinutes: f.opens !== "later" && f.closes === "after" ? f.minutes : undefined,
        clearVotes,
      };
      const route = api.api.lecturer.courses[":courseId"].polls;
      return f.editId
        ? ok(await route[":pollId"].$put({ param: { courseId, pollId: String(f.editId) }, json }))
        : ok(await route.$post({ param: { courseId }, json }));
    },
    onSuccess: (poll) => {
      void client.invalidateQueries({ queryKey: ["polls"] });
      props.onDone(poll);
    },
  });

  return (
    <form
      className="card poll-form"
      noValidate
      onKeyDown={escapeTo(() => props.onDone(null))}
      onSubmit={async (e) => {
        e.preventDefault();
        const was = f.opened;
        const answers = f.options.map((o) => o.trim()).filter(Boolean);
        const clears = !!was && was.votes > 0 && answers.join("\n") !== was.answers.join("\n");
        if (
          clears &&
          !(await confirm({
            title: "Save the new answers?",
            body: `Changing the answers clears ${plural(was.votes, "Vote")}.`,
            action: "Save and clear Votes",
          }))
        ) {
          return;
        }
        save.mutate(clears);
      }}
    >
      <label className="field">
        <span>Question</span>
        <input
          type="text"
          dir="auto"
          value={f.question}
          placeholder="Ready to move on?"
          onChange={(e) => set({ question: e.target.value })}
          autoFocus
        />
      </label>
      <div className="field">
        <span>Answers</span>
        <div className="answers">
          {f.options.map((o, i) => (
            <div className="answer" key={i}>
              <input
                type="text"
                dir="auto"
                value={o}
                placeholder={`Answer ${i + 1}`}
                aria-label={`Answer ${i + 1}`}
                onChange={(e) =>
                  set({
                    options: f.options.map((x, j) => (j === i ? e.target.value : x)),
                    // An emptied answer can't be the correct one.
                    correct: f.correct === i && !e.target.value.trim() ? null : f.correct,
                  })
                }
              />
              <button
                type="button"
                className="btn sm"
                aria-pressed={f.correct === i}
                aria-label={`Answer ${i + 1} is correct`}
                disabled={!o.trim()}
                onClick={() => set({ correct: f.correct === i ? null : i })}
              >
                <TickIcon />
              </button>
            </div>
          ))}
        </div>
        {f.options.length < 6 && (
          <button type="button" className="link small" style={{ alignSelf: "flex-start" }} onClick={() => set({ options: [...f.options, ""] })}>
            + answer
          </button>
        )}
        {f.correct === null && <span className="small muted">Tick the correct answer, if there is one.</span>}
      </div>
      {f.correct !== null && (
        <label className="field">
          <span>Why it’s correct (optional)</span>
          <textarea
            dir="auto"
            rows={2}
            maxLength={500}
            value={f.explanation}
            onChange={(e) => set({ explanation: e.target.value })}
          />
          <span className="small muted">Students see the correct answer and this when you share the results.</span>
        </label>
      )}
      {f.opened ? null : f.more ? (
        <>
        {topics.data && topics.data.length > 1 && (
          <label className="field">
            <span>Topic</span>
            <TopicSelect
              topics={topics.data}
              today={sessions.data?.today ?? ""}
              value={topicId ?? ""}
              onPick={(id) => id !== "" && set({ topicId: id })}
            />
          </label>
        )}
        <div className="field">
          <span>Opens</span>
          <div className="row">
            <span className="seg" role="group" aria-label="Opens">
              {(
                [
                  ["now", "Now"],
                  ["at", "At"],
                  ["later", "Later"],
                ] as const
              ).map(([v, label]) => (
                <button key={v} type="button" aria-pressed={f.opens === v} onClick={() => set({ opens: v })}>
                  {label}
                </button>
              ))}
            </span>
            {f.opens === "at" && (
              <TimeField aria-label="Opens at" value={f.openAt} onChange={(openAt) => set({ openAt })} />
            )}
          </div>
        </div>
        {f.opens !== "later" ? (
          <div className="field">
            <span>Closes</span>
            <div className="row">
              <span className="seg" role="group" aria-label="Closes">
                {(
                  [
                    ["hand", "When I close it"],
                    ["after", "After"],
                  ] as const
                ).map(([v, label]) => (
                  <button key={v} type="button" aria-pressed={f.closes === v} onClick={() => set({ closes: v })}>
                    {label}
                  </button>
                ))}
              </span>
              {f.closes === "after" && (
                <>
                  <select aria-label="Minutes" value={f.minutes} onChange={(e) => set({ minutes: Number(e.target.value) })}>
                    {[1, 2, 3, 5, 10].map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                  min
                </>
              )}
            </div>
          </div>
        ) : (
          <span className="small muted">Saved polls can be half-written; finish them later.</span>
        )}
        </>
      ) : (
        <button type="button" className="link small" style={{ alignSelf: "flex-start" }} onClick={() => set({ more: true })}>
          More options (Topic, when it opens and closes)
        </button>
      )}
      {save.error && <p className="error" role="alert">{save.error.message}</p>}
      <div className="row">
        <button className="btn primary" type="submit" disabled={save.isPending || topicId === undefined}>
          {f.opened ? "Save" : f.opens === "now" ? "Open poll" : f.opens === "at" ? "Schedule" : "Save"}
        </button>
        <button type="button" className="link" onClick={() => props.onDone(null)}>Cancel</button>
      </div>
    </form>
  );
}
