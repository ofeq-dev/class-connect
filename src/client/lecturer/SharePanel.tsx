import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { LEVEL_LABEL } from "../../shared/homework";
import { api, ok } from "../api";
import { localInput } from "../time";
import { Time } from "../Time";
import { useConfirm } from "../ui/confirm";
import { DateTimeField } from "../ui/DateTimeField";
import { Field } from "../ui/fields";
import { Meter, Plate, Stamp } from "../ui/marks";
import { type useAssignment } from "./queries";

type AssignmentData = NonNullable<ReturnType<typeof useAssignment>["data"]>;

const TWO_DAYS = 2 * 24 * 60 * 60 * 1000;

/** "3 of 8 checked", with its meter: one segment per Submission. */
export function CheckedCount({ data }: { data: AssignmentData }) {
  const { checked, of } = data.checked;
  if (of === 0) return null;
  return (
    <div className="hw-checked">
      <Meter paper lit={checked} total={of} />
      <span className="num">{checked} of {of} checked</span>
    </div>
  );
}

/**
 * Share reviews, pinned in the side column: the checked count, the match deadline and the one
 * button (with the reason while it's refused, and a confirm that says how many Reviews are
 * unchecked). After sharing: when, the Help match, and Match now.
 */
export function SharePanel({ courseId, data }: { courseId: string; data: AssignmentData }) {
  const confirm = useConfirm();
  const client = useQueryClient();
  const routes = api.api.lecturer.courses[":courseId"].assignments[":assignmentId"];
  const param = { courseId, assignmentId: String(data.id) };
  const settle = (a: AssignmentData) => {
    client.setQueryData(["assignment", data.id], a);
    void client.invalidateQueries({ queryKey: ["assignments"] });
  };
  const [deadline, setDeadline] = useState(() => localInput(new Date(Date.now() + TWO_DAYS)));

  const share = useMutation({
    mutationFn: async (shareUnchecked: boolean) =>
      ok(await routes.release.$post({ param, json: { matchDeadline: new Date(deadline).toISOString(), shareUnchecked } })),
    onSuccess: settle,
  });
  const matchNow = useMutation({
    mutationFn: async () => ok(await routes["match-now"].$post({ param })),
    onSuccess: settle,
  });

  async function shareReviews() {
    const n = data.unchecked;
    const yes = await confirm(
      n > 0
        ? {
            title:
              n === 1
                ? "1 Review is an unchecked automatic draft. Share anyway?"
                : `${n} Reviews are unchecked automatic drafts. Share anyway?`,
            body: "Students see them exactly as drafted. Sharing can’t be undone.",
            action: "Share anyway",
            tone: "primary",
          }
        : {
            title: "Share reviews with Students?",
            body: "Every Student sees their Review and the class summary now, and Help opens. Sharing can’t be undone.",
            action: "Share reviews",
            tone: "primary",
          },
    );
    if (yes) share.mutate(n > 0);
  }

  if (data.releasedAt) {
    return (
      <section className="rack hw-share">
        <Plate title="Reviews shared" />
        <div className="pad stack-form">
          <p className="row">
            <Stamp>Shared</Stamp>
            <span className="meta num"><Time at={data.releasedAt} format="instant" /></span>
          </p>
          <p className="num">
            {data.matchedAt ? (
              <>Help matched <Time at={data.matchedAt} format="instant" /></>
            ) : (
              <>Help match <Time at={data.matchDeadline!} format="instant" /></>
            )}
          </p>
          {!data.matchedAt && (
            <>
              <button className="btn" disabled={matchNow.isPending} onClick={() => matchNow.mutate()}>
                Match now
              </button>
              <p className="hint">After the match, no more Help requests or offers are taken.</p>
            </>
          )}
          {matchNow.error && <p className="error">{matchNow.error.message}</p>}
        </div>
      </section>
    );
  }

  return (
    <section className="rack hw-share">
      <Plate title="Share reviews" />
      <div className="pad stack-form">
        <CheckedCount data={data} />
        <p className="hint">
          Every Student sees their Review and the class summary at once, and can ask for or offer help until the match.
        </p>
        <Field label="Help match" hint="Students who asked for or offered help are paired then.">
          {(a11y) => (
            <DateTimeField
              label="Help match"
              id={a11y.id}
              labelledBy={`${a11y.id}-label`}
              describedBy={a11y["aria-describedby"]}
              value={deadline}
              onChange={setDeadline}
            />
          )}
        </Field>
        <button
          className="btn primary"
          disabled={share.isPending || !!data.releaseBlocker || !deadline}
          aria-describedby={data.releaseBlocker ? "share-blocker" : undefined}
          onClick={() => void shareReviews()}
        >
          Share reviews with Students
        </button>
        {data.releaseBlocker && <p id="share-blocker" className="hint" role="status">{data.releaseBlocker}</p>}
        {share.error && <p className="error">{share.error.message}</p>}
      </div>
    </section>
  );
}

/** After Share reviews: the Help matches, requests and offers. */
export function HelpTables({ data }: { data: AssignmentData }) {
  const { requests, offers, matches } = data.help;
  return (
    <section className="rack">
      <Plate title="Help" />
      <div className="pad stack-form">
        <h3>Matches</h3>
        {matches.length === 0 ? (
          <p className="empty">{data.matchedAt ? "Nobody was matched." : "Matches appear here after the Help match."}</p>
        ) : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Matches">
            <table className="table">
              <thead><tr><th scope="col">Criterion</th><th scope="col">Student</th><th scope="col">Helper</th></tr></thead>
              <tbody>
                {matches.map((m) => (
                  <tr key={`${m.criterionId}-${m.student.rosterEntryId}`}>
                    <td dir="auto">{m.criterion}</td>
                    <td>{m.student.name}</td>
                    <td>{m.helper.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <h3>Help requests</h3>
        {requests.length === 0 ? (
          <p className="empty">No Help requests yet.</p>
        ) : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Help requests">
            <table className="table">
              <thead>
                <tr><th scope="col">Criterion</th><th scope="col">Student</th><th scope="col">Level</th><th scope="col">Asked</th><th scope="col">Helper</th></tr>
              </thead>
              <tbody>
                {requests.map((r) => (
                  <tr key={r.id}>
                    <td dir="auto">{r.criterion}</td>
                    <td>{r.student.name}</td>
                    <td>{LEVEL_LABEL[r.level]}</td>
                    <td className="num nowrap"><Time at={r.createdAt} format="instant" /></td>
                    <td>{r.helper?.name ?? (data.matchedAt ? <span className="chip c-warn">No Helper</span> : "—")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <h3>Helper offers</h3>
        {offers.length === 0 ? (
          <p className="empty">No offers yet.</p>
        ) : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Helper offers">
            <table className="table">
              <thead><tr><th scope="col">Criterion</th><th scope="col">Helper</th><th scope="col">Offered</th><th scope="col">Helping</th></tr></thead>
              <tbody>
                {offers.map((o) => (
                  <tr key={o.id}>
                    <td dir="auto">{o.criterion}</td>
                    <td>{o.student.name}</td>
                    <td className="num nowrap"><Time at={o.createdAt} format="instant" /></td>
                    <td>{o.matched.map((s) => s.name).join(", ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
