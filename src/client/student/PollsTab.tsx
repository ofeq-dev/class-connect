import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api, ok } from "../api";
import { useStudentPolls } from "./queries";
import { usePageTitle } from "../ui/Page";
import { CorrectMark, Stamp, Status } from "../ui/marks";

type Polls = NonNullable<ReturnType<typeof useStudentPolls>["data"]>;
type Poll = Polls["open"][number];

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Open Polls not yet voted on: the badge on the Polls tab. */
export const unvoted = (polls: Polls | undefined) => polls?.open.filter((p) => p.myVote === null).length ?? 0;

/**
 * "New poll: …" when a Poll opens (or is Reopened or Restarted) while the Student is on another tab. Never jumps tabs: the banner
 * links to Polls, and goes once seen or dismissed.
 */
export function useNewPollBanner(polls: Polls | undefined, onPollsTab: boolean) {
  const seen = useRef<Set<number> | null>(null);
  const [banner, setBanner] = useState<Poll | null>(null);
  useEffect(() => {
    if (!polls) return;
    const open = polls.open;
    // The Polls already open when the app loads aren't news.
    if (seen.current === null) seen.current = new Set(open.map((p) => p.id));
    const fresh = open.filter((p) => !seen.current!.has(p.id));
    // Forget closed ones, so a Poll that's Reopened or Restarted is news again.
    seen.current = new Set(open.map((p) => p.id));
    if (onPollsTab) setBanner(null);
    else if (fresh.length) setBanner(fresh[fresh.length - 1]!);
    else if (banner && !open.some((p) => p.id === banner.id)) setBanner(null);
  }, [polls, onPollsTab, banner]);
  return { banner, dismiss: () => setBanner(null) };
}

export function NewPollBanner({ poll, dismiss }: { poll: Poll; dismiss: () => void }) {
  return (
    <div className="st-banner" role="status">
      <Link to="/polls" onClick={dismiss}>
        <b>New poll:</b> <span dir="auto">{poll.question}</span>
      </Link>
      <button type="button" className="link" aria-label="Dismiss" onClick={dismiss}>✕</button>
    </div>
  );
}

/** The Polls tab: open Polls first (choose an answer, then Send vote), then closed ones, with results once shared. */
export function PollsTab() {
  usePageTitle("Polls");
  const polls = useStudentPolls();
  const data = polls.data;
  return (
    <>
      <h1 className="tab-title">Polls</h1>
      {polls.error && <p className="err">{polls.error.message}</p>}
      {data && (
        <>
          {data.open.length ? (
            data.open.map((p) => <PollCard key={p.id} poll={p} />)
          ) : (
            <p className="empty">No open Polls right now. When your Lecturer opens one, it shows here.</p>
          )}
          {data.closed.length > 0 && (
            <>
              <h2 className="st-h2">Closed</h2>
              {data.closed.map((p) => (
                <PollCard key={p.id} poll={p} />
              ))}
            </>
          )}
        </>
      )}
    </>
  );
}

function PollCard({ poll }: { poll: Poll }) {
  return poll.status === "open" ? <OpenPoll poll={poll} /> : <ClosedPoll poll={poll} />;
}

/** An open Poll, as in the reference: the answers as radio rows, then Send vote. */
function OpenPoll({ poll }: { poll: Poll }) {
  const client = useQueryClient();
  const [picked, setPicked] = useState<number | null>(null);
  const vote = useMutation({
    mutationFn: async (optionId: number) =>
      ok(await api.api.student.polls[":pollId"].vote.$post({ param: { pollId: String(poll.id) }, json: { optionId } })),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["student", "polls"] });
      setPicked(null);
    },
    onError: () => client.invalidateQueries({ queryKey: ["student", "polls"] }),
  });
  const chosen = picked ?? poll.myVote;
  const unsent = chosen !== null && chosen !== poll.myVote;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (chosen !== null && unsent) vote.mutate(chosen);
  }

  return (
    <form className="st-poll" noValidate onSubmit={submit}>
      <div className="st-poll-meta">
        <Status>Poll open</Status>
        <span dir="auto">{poll.topicName}</span>
      </div>
      <fieldset className="st-poll-set">
        <legend className="st-poll-q" dir="auto">{poll.question}</legend>
        <div className="opts">
          {poll.options.map((o) => (
            <label key={o.id} className="choice">
              <input
                type="radio"
                name={`poll-${poll.id}`}
                checked={chosen === o.id}
                onChange={() => setPicked(o.id)}
              />
              <span dir="auto">{o.label}</span>
              {poll.myVote === o.id && <span className="st-your">Your vote</span>}
            </label>
          ))}
        </div>
      </fieldset>
      <button className="btn primary big" type="submit" disabled={!unsent || vote.isPending}>
        {poll.myVote === null ? "Send vote" : "Change vote"}
      </button>
      {vote.error && <p className="err" role="alert">{vote.error.message}</p>}
      <p className="hint" role="status">
        {poll.myVote === null ? "" : "Vote saved. "}You can change your Vote until the Poll closes. You’ll see the results if your Lecturer shares them.
      </p>
    </form>
  );
}

/** A closed Poll: your Vote, and the results once the Lecturer shares them. */
function ClosedPoll({ poll }: { poll: Poll }) {
  const mine = poll.myVote;
  return (
    <div className="st-poll">
      <div className="st-poll-meta">
        {poll.shared && <Stamp>Results shared</Stamp>}
        <span dir="auto">{poll.topicName}</span>
      </div>
      <h3 className="st-poll-q" dir="auto">{poll.question}</h3>
      <div className="opts">
        {poll.options.map((o) => {
          const pct = poll.shared && poll.votes ? Math.round(((o.votes ?? 0) * 100) / poll.votes) : null;
          return (
            <div key={o.id} className={`res${mine === o.id ? " mine" : ""}`}>
              {pct !== null && <div className="bar" style={{ inlineSize: `${pct}%` }} />}
              <span dir="auto">
                {o.label}
                {mine === o.id && " · your Vote"}
                {poll.correctOptionId === o.id && <CorrectMark />}
              </span>
              {pct !== null && <b>{pct}%</b>}
            </div>
          );
        })}
      </div>
      {poll.explanation && <p className="st-poll-why" dir="auto">{poll.explanation}</p>}
      <p className="st-poll-foot">{poll.shared ? plural(poll.votes ?? 0, "Vote") : "Results not shared"}</p>
    </div>
  );
}
