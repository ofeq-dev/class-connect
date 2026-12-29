import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Fragment, useState } from "react";
import { Link } from "react-router";
import { FULL_GRADE, isPoints, LEVEL_LABEL, LEVELS, sumPoints } from "../../shared/homework";
import { api, ok } from "../api";
import { Time } from "../Time";
import { Actions } from "../ui/Dialog";
import { escapeTo, Field, useFormErrors } from "../ui/fields";
import { Meter, Plate } from "../ui/marks";
import { useConfirm } from "../ui/confirm";
import { HandInDialog } from "./HomeworkOnly";
import { ScanStrip, useScans } from "./ScansPage";
import { TrashIcon } from "./icons";
import { type useAssignment } from "./queries";
import { CheckedCount } from "./SharePanel";

type AssignmentData = NonNullable<ReturnType<typeof useAssignment>["data"]>;
type SubmissionData = AssignmentData["submissions"][number];
type ReviewData = SubmissionData["review"];
type LevelData = ReviewData["levels"][number];
type Level = LevelData["level"];

/** Points as typed, with a decimal comma or point; NaN when it isn't a number. */
const toPoints = (typed: string) => (typed.trim() ? Number(typed.trim().replace(",", ".")) : NaN);

const percent = (x: number) => `${Math.round(x * 100)}%`;

/** A row's Review state: Draft, Checked or Shared once there is a Review; its job's state before. */
function reviewState(r: ReviewData): { label: string; chip: string } {
  switch (r.status) {
    case "drafted":
      if (r.releasedAt) return { label: "Shared", chip: "" };
      return r.checkedAt ? { label: "Checked", chip: "c-go" } : { label: "Draft", chip: "c-warn" };
    case "queued":
      return { label: "Queued", chip: "c-mute" };
    case "running":
      return { label: "Drafting…", chip: "c-mute" };
    case "failed":
      return { label: "Failed", chip: "c-bad" };
    case "not-started":
      return { label: "Not reviewed", chip: "c-mute" };
  }
}

function useRoutes(courseId: string, assignmentId: number) {
  const client = useQueryClient();
  const routes = api.api.lecturer.courses[":courseId"].assignments[":assignmentId"];
  const param = { courseId, assignmentId: String(assignmentId) };
  const settle = (a: AssignmentData) => {
    client.setQueryData(["assignment", assignmentId], a);
    void client.invalidateQueries({ queryKey: ["assignments"] });
    void client.invalidateQueries({ queryKey: ["llm-usage"] });
  };
  return { routes, param, settle };
}

/**
 * The Submissions, wide in the main column: the review run with its progress, "x of y checked",
 * one row per Submission (Draft, Checked or Shared) and the Review editor in a full-width row
 * under it, then the Similar Submissions and the class summary.
 */
export function ReviewRun({ courseId, data, homeworkOnly }: { courseId: string; data: AssignmentData; homeworkOnly: boolean }) {
  const confirm = useConfirm();
  const [adding, setAdding] = useState(false);
  const { routes, param, settle } = useRoutes(courseId, data.id);
  const [open, setOpen] = useState<number | null>(null);

  const start = useMutation({
    mutationFn: async () => ok(await routes["review-run"].$post({ param })),
    onSuccess: settle,
  });
  const retry = useMutation({
    mutationFn: async (submissionId: number) =>
      ok(
        await routes.submissions[":submissionId"].review.retry.$post({
          param: { ...param, submissionId: String(submissionId) },
        }),
      ),
    onSuccess: settle,
  });
  const retryRun = useMutation({
    mutationFn: async () => ok(await routes["review-run"].retry.$post({ param })),
    onSuccess: settle,
  });
  const shareOne = useMutation({
    mutationFn: async (submissionId: number) =>
      ok(
        await routes.submissions[":submissionId"].review.release.$post({
          param: { ...param, submissionId: String(submissionId) },
        }),
      ),
    onSuccess: settle,
  });

  const remove = useMutation({
    mutationFn: async (submissionId: number) =>
      ok(await routes.submissions[":submissionId"].$delete({ param: { ...param, submissionId: String(submissionId) } })),
    onSuccess: settle,
  });

  const scans = useScans(courseId, String(data.id), homeworkOnly).data;
  const run = data.reviewRun;
  const unreviewed = data.submissions.filter((s) => s.review.status === "not-started").length;
  // Homework only, reviewing doesn't wait for the due date.
  const past = homeworkOnly || data.state !== "open";
  // Surprising grades first, each group in the order it was handed in.
  const subs = [...data.submissions].sort((a, b) => Number(!!b.review.surprise) - Number(!!a.review.surprise));
  const reviewed = subs.filter((s) => s.review.grade !== null);
  const surprising = reviewed.filter((s) => s.review.surprise).length;
  const noHistory = reviewed.filter((s) => s.review.usualGrade === null).length;
  const openIndex = subs.findIndex((s) => s.id === open);
  /** After a save or Looks right, the next Student, or close at the end. */
  const advance = () => setOpen(subs[openIndex + 1]?.id ?? null);

  return (
    <>
      <section className="rack">
        <Plate title="Submissions">
          <span className="meta num">{subs.length} handed in</span>
          {homeworkOnly && <Link className="btn inv" to={`/lecturer/courses/${courseId}/assignments/${data.id}/scans`}>Scanned pages</Link>}
          {homeworkOnly && <button type="button" className="btn inv" onClick={() => setAdding(true)}>Add a Submission</button>}
        </Plate>
        {homeworkOnly && <HandInDialog open={adding} courseId={courseId} data={data} onClose={() => setAdding(false)} />}
        <div className="pad stack-form">
          {past && (data.reviewing || unreviewed > 0 || subs.length > 0) && (
            <div className="hw-toolbar">
              {data.reviewing && run ? (
                <div className="hw-checked" role="status">
                  <Meter paper lit={run.done} total={run.total} />
                  <span className="num">
                    {run.done < run.total
                      ? `Drafting Reviews: ${run.done} of ${run.total}`
                      : run.compare !== "done"
                        ? "Comparing Submissions…"
                        : "Writing the class summary…"}
                  </span>
                </div>
              ) : (
                <CheckedCount data={data} />
              )}
              {run && run.failed > 0 && <span className="chip c-bad num">{run.failed} failed</span>}
              {!data.reviewing && unreviewed > 0 && (
                <span className="hw-run">
                  <button className="btn primary" disabled={start.isPending} onClick={() => start.mutate()}>
                    {run ? `Review ${unreviewed} more` : "Start review run"}
                  </button>
                  {!data.criteriaLocked && <span className="hint">Starting locks the Criteria.</span>}
                </span>
              )}
            </div>
          )}
          {run?.error && (
            <p className="error row">
              <span className="grow">{run.error}</span>
              <button className="btn" disabled={retryRun.isPending} onClick={() => retryRun.mutate()}>
                Retry
              </button>
            </p>
          )}
          {[retryRun, start, retry, shareOne, remove].map(
            (m, i) => m.error && <p key={i} className="error">{m.error.message}</p>,
          )}

          {reviewed.length > 0 && (
            <p className="hint">
              {surprising > 0 && <b>{surprising === 1 ? "1 surprising grade is" : `${surprising} surprising grades are`} listed first. </b>}
              {noHistory > 0 &&
                `${noHistory === 1 ? "1 Student has" : `${noHistory} Students have`} too few earlier grades to compare with. `}
              A grade that isn’t flagged can still be wrong, so check every Review.
            </p>
          )}
          {subs.length === 0 ? (
            <p className="empty">
              {homeworkOnly
                ? "Nothing handed in yet. Add the scanned pages, type in each Student’s work beside them, then start the review run."
                : "Nothing handed in yet. Students hand in from the Assignment on their phone’s Today tab."}
            </p>
          ) : (
            <div className="table-wrap">
              <table className="table hw-subs">
                <thead>
                  <tr>
                    <th scope="col">Student</th>
                    <th scope="col">Handed in</th>
                    <th scope="col">Review</th>
                    {data.graded && <th scope="col">Grade</th>}
                    <th scope="col"><span className="vh">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {subs.map((s, i) => {
                    const r = s.review;
                    const busy = r.status === "queued" || r.status === "running";
                    const state = reviewState(r);
                    return (
                      <Fragment key={s.id}>
                        <tr className={open === s.id ? "is-open" : undefined}>
                          <td>
                            <b>{s.studentName}</b> <span className="muted small num">{s.studentId}</span>
                            {s.fileName && <div className="muted small">{s.fileName}</div>}
                          </td>
                          <td className="num nowrap">
                            <Time at={s.submittedAt} format="instant" />
                            {s.late && <> <span className="chip c-warn">Late</span></>}
                          </td>
                          <td>
                            <span className={`chip ${state.chip}`}>{state.label}</span>
                            {r.status === "drafted" && r.author === "lecturer" && <span className="muted small"> by hand</span>}
                            {r.error && <div className="error small">{r.error}</div>}
                          </td>
                          {data.graded && (
                            <td className="num">
                              {r.grade !== null && (
                                <b>
                                  {r.grade}
                                  <span className="hw-of"> of {FULL_GRADE}</span>
                                </b>
                              )}
                              {r.gradeOverride !== null && <span className="muted small"> set by you</span>}
                              {r.surprise && (
                                <div className="small">
                                  <span className="chip c-warn">{r.surprise === "lower" ? "Lower" : "Higher"} than usual</span>{" "}
                                  usually about {Math.round(r.usualGrade!)}
                                </div>
                              )}
                            </td>
                          )}
                          <td className="hw-act">
                            {r.status === "failed" && (
                              <button className="btn sm" disabled={retry.isPending} onClick={() => retry.mutate(s.id)}>
                                Retry
                              </button>
                            )}
                            {homeworkOnly && s.byLecturer && !data.reviewing && (
                              <button
                                className="icon-btn del"
                                aria-label={`Remove ${s.studentName}’s Submission`}
                                title="Remove"
                                disabled={remove.isPending}
                                onClick={async () => {
                                  const yes = await confirm({
                                    title: `Remove ${s.studentName}’s Submission?`,
                                    body: "Its Review is deleted too. You can then add their work again. This can’t be undone.",
                                    action: "Remove Submission",
                                  });
                                  if (yes) remove.mutate(s.id);
                                }}
                              >
                                <TrashIcon />
                              </button>
                            )}
                            {data.releasedAt && !homeworkOnly && r.status === "drafted" && !r.releasedAt && (
                              <button className="btn sm" disabled={shareOne.isPending} onClick={() => shareOne.mutate(s.id)}>
                                Share this Review
                              </button>
                            )}
                            {!busy && past && (
                              <button
                                className="btn sm"
                                aria-expanded={open === s.id}
                                aria-controls={`review-${s.id}`}
                                onClick={() => setOpen(open === s.id ? null : s.id)}
                              >
                                {open === s.id
                                  ? "Close"
                                  : r.status !== "drafted"
                                    ? "Write by hand"
                                    : r.checkedAt || r.releasedAt
                                      ? "Edit"
                                      : "Check"}
                                <span className="vh"> {s.studentName}</span>
                              </button>
                            )}
                          </td>
                        </tr>
                        {open === s.id && (
                          <tr className="hw-editor-row">
                            <td colSpan={data.graded ? 5 : 4} id={`review-${s.id}`}>
                              <ReviewEditor
                                key={s.id}
                                courseId={courseId}
                                data={data}
                                scans={scans}
                                submission={s}
                                position={{ index: i, total: subs.length }}
                                onPrevious={i > 0 ? () => setOpen(subs[i - 1]!.id) : undefined}
                                onNext={i < subs.length - 1 ? () => setOpen(subs[i + 1]!.id) : undefined}
                                onDone={advance}
                                onClose={() => setOpen(null)}
                              />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {run && <SimilarPairs data={data} />}
      {data.classSummary && <ClassSummaryPreview summary={data.classSummary} shared={homeworkOnly ? null : !!data.releasedAt} />}
    </>
  );
}

/**
 * One Review: the Submission on one side, a level, evidence and feedback per Criterion on the
 * other. Save Review or Looks right checks it; Previous and Next move between Students.
 */
function ReviewEditor(props: {
  courseId: string;
  data: AssignmentData;
  /** The scanned pages, in a Homework only Course. */
  scans: ReturnType<typeof useScans>["data"];
  submission: SubmissionData;
  position: { index: number; total: number };
  onPrevious?: () => void;
  onNext?: () => void;
  onDone: () => void;
  onClose: () => void;
}) {
  const { data, submission } = props;
  const review = submission.review;
  const { routes, param, settle } = useRoutes(props.courseId, data.id);
  const [override, setOverride] = useState(review.gradeOverride?.toString() ?? "");
  // Points as typed, by Criterion, so a half-typed "7." isn't lost.
  const [typed, setTyped] = useState<string[]>(() =>
    data.criteria.map((c) => review.levels.find((l) => l.criterionId === c.id)?.points?.toString() ?? ""),
  );
  const [levels, setLevels] = useState<LevelData[]>(() =>
    data.criteria.map(
      (c) =>
        review.levels.find((l) => l.criterionId === c.id) ?? {
          criterionId: c.id,
          level: "partly",
          points: null,
          evidence: "",
          feedback: "",
        },
    ),
  );
  const [dirty, setDirty] = useState(false);
  const subParam = { ...param, submissionId: String(submission.id) };
  const save = useMutation({
    mutationFn: async () =>
      ok(
        await routes.submissions[":submissionId"].review.$put({
          param: subParam,
          json: {
            levels: levels.map((l, i) => ({ ...l, points: data.graded ? toPoints(typed[i]!) : undefined })),
            gradeOverride: override.trim() ? toPoints(override) : undefined,
          },
        }),
      ),
    onSuccess: (a) => {
      settle(a);
      props.onDone();
    },
  });
  const looksRight = useMutation({
    mutationFn: async () => ok(await routes.submissions[":submissionId"].review.check.$post({ param: subParam })),
    onSuccess: (a) => {
      settle(a);
      props.onDone();
    },
  });
  const set = (i: number, changes: Partial<LevelData>) => {
    setLevels((ls) => ls.map((l, j) => (j === i ? { ...l, ...changes } : l)));
    setDirty(true);
  };
  const { errors, check, clear, fieldId } = useFormErrors<string>();
  const sum = sumPoints(typed.map((x) => ({ points: toPoints(x) || 0 })));
  const canLookRight = review.status === "drafted" && !review.checkedAt && !dirty;
  const headingId = `review-heading-${submission.id}`;

  return (
    <form
      className="hw-editor"
      noValidate
      aria-labelledby={headingId}
      onKeyDown={escapeTo(props.onClose)}
      onSubmit={(e) => {
        e.preventDefault();
        const rules: Record<string, string | false> = {};
        for (const [i, l] of levels.entries()) {
          const most = data.criteria[i]!.maxPoints;
          if (most !== null) {
            rules[`points-${i}`] = !isPoints(toPoints(typed[i]!), most) && `Give 0 to ${most} points, in whole or half points.`;
          }
          rules[`feedback-${i}`] = !l.feedback.trim() && "Write the feedback for this Criterion.";
        }
        rules.grade =
          !!override.trim() && !isPoints(toPoints(override), FULL_GRADE) && `Give a grade from 0 to ${FULL_GRADE}, in whole or half points.`;
        if (check(rules)) save.mutate();
      }}
    >
      <div className="hw-editor-head">
        <h3 id={headingId}>
          Review: {submission.studentName}{" "}
          <span className="meta num">({props.position.index + 1} of {props.position.total})</span>
        </h3>
        <div className="row">
          <button type="button" className="btn sm" disabled={!props.onPrevious} onClick={props.onPrevious}>
            ← Previous Student
          </button>
          <button type="button" className="btn sm" disabled={!props.onNext} onClick={props.onNext}>
            Next Student →
          </button>
        </div>
      </div>
      <div className="hw-editor-body">
        <div className="hw-editor-sub">
          <h4>
            Submission
            {submission.fileName && <span className="meta"> · {submission.fileName}</span>}
          </h4>
          <ScanStrip courseId={props.courseId} assignmentId={data.id} scans={props.scans} rosterEntryId={submission.rosterEntryId} />
          <p className="transcript" dir="auto" tabIndex={0} role="region" aria-label={`${submission.studentName}’s Submission`}>
            {submission.text}
          </p>
        </div>
        <div className="hw-editor-criteria">
          {data.criteria.map((c, i) => (
            <fieldset key={c.id} className="field">
              <legend dir="auto">{c.label}</legend>
              {c.maxPoints !== null ? (
                <Field
                  label={`Points of ${c.maxPoints}`}
                  id={fieldId(`points-${i}`)}
                  hint={c.guidance || undefined}
                  error={errors[`points-${i}`]}
                >
                  {(a11y) => (
                    <input
                      {...a11y}
                      type="text"
                      inputMode="decimal"
                      className="hw-points num"
                      value={typed[i]}
                      onChange={(e) => {
                        setTyped((ts) => ts.map((x, j) => (j === i ? e.target.value : x)));
                        setDirty(true);
                        clear(`points-${i}`);
                      }}
                    />
                  )}
                </Field>
              ) : (
                <Field label="Level">
                  {(a11y) => (
                    <select {...a11y} value={levels[i]!.level} onChange={(e) => set(i, { level: e.target.value as Level })}>
                      {LEVELS.map((l) => (
                        <option key={l} value={l}>{LEVEL_LABEL[l]}</option>
                      ))}
                    </select>
                  )}
                </Field>
              )}
              <Field label="Evidence" hint="A short quote from the Submission.">
                {(a11y) => (
                  <textarea {...a11y} dir="auto" rows={2} value={levels[i]!.evidence} onChange={(e) => set(i, { evidence: e.target.value })} />
                )}
              </Field>
              <Field label="Feedback" id={fieldId(`feedback-${i}`)} error={errors[`feedback-${i}`]}>
                {(a11y) => (
                  <textarea
                    {...a11y}
                    dir="auto"
                    rows={3}
                    value={levels[i]!.feedback}
                    onChange={(e) => {
                      set(i, { feedback: e.target.value });
                      clear(`feedback-${i}`);
                    }}
                  />
                )}
              </Field>
            </fieldset>
          ))}
          {data.graded && (
            <div className="hw-total">
              <p>
                Points add up to <b className="num">{sum} of {FULL_GRADE}</b>
                {review.usualGrade !== null && <span className="meta num"> · usually about {Math.round(review.usualGrade)}</span>}
              </p>
              <Field
                label="Give a different grade (optional)"
                hint="Leave empty to use the points."
                id={fieldId("grade")}
                error={errors.grade}
              >
                {(a11y) => (
                  <input
                    {...a11y}
                    type="text"
                    inputMode="decimal"
                    className="hw-points num"
                    value={override}
                    onChange={(e) => {
                      setOverride(e.target.value);
                      setDirty(true);
                      clear("grade");
                    }}
                  />
                )}
              </Field>
            </div>
          )}
        </div>
      </div>
      {(save.error ?? looksRight.error) && <p className="error">{(save.error ?? looksRight.error)!.message}</p>}
      <Actions>
        <button type="button" className="btn" onClick={props.onClose}>Close</button>
        {canLookRight && (
          <button type="button" className="btn" disabled={looksRight.isPending} onClick={() => looksRight.mutate()}>
            Looks right
          </button>
        )}
        <button className="btn primary" type="submit" disabled={save.isPending}>Save Review</button>
      </Actions>
    </form>
  );
}

function SimilarPairs({ data }: { data: AssignmentData }) {
  return (
    <section className="rack">
      <Plate title="Similar Submissions">
        <span className="meta">Only you see these. They change no level.</span>
      </Plate>
      <div className="pad stack-form">
        {data.similarPairs.length === 0 ? (
          <p className="empty">{data.reviewRun?.compare === "done" ? "No similar Submissions." : "Compared once the drafts are done."}</p>
        ) : (
          data.similarPairs.map((p) => (
            <div key={`${p.a.submissionId}-${p.b.submissionId}`} className="card">
              <div className="row">
                <b className="grow">{p.a.studentName} · {p.b.studentName}</b>
                <span className="chip c-warn num">{percent(p.score)}</span>
              </div>
              <p className="meta num">
                Wording {percent(p.fingerprintOverlap)} alike · Meaning{" "}
                {p.embeddingSimilarity === null ? "not compared" : `${percent(p.embeddingSimilarity)} alike`}
              </p>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr><th scope="col">{p.a.studentName}</th><th scope="col">{p.b.studentName}</th></tr>
                  </thead>
                  <tbody>
                    {p.passages.map((passage, i) => (
                      <tr key={i}>
                        <td dir="auto">{passage.a}</td>
                        <td dir="auto">{passage.b}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

function ClassSummaryPreview({ summary, shared }: { summary: NonNullable<AssignmentData["classSummary"]>; /** Null when it's never shared (Homework only). */ shared: boolean | null }) {
  return (
    <section className="rack">
      <Plate title="Class summary">
        <span className="meta num">
          from {summary.reviewCount} Reviews
          {shared !== null && ` · ${shared ? (summary.reviewCount < 5 ? "shared, hidden from Students below 5" : "shared") : "preview"}`}
        </span>
      </Plate>
      <div className="pad stack-form">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Criterion</th>
                <th scope="col">{LEVEL_LABEL["not-yet"]}</th>
                <th scope="col">{LEVEL_LABEL.partly}</th>
                <th scope="col">{LEVEL_LABEL.secure}</th>
              </tr>
            </thead>
            <tbody>
              {summary.counts.map((c) => (
                <tr key={c.criterionId}>
                  <td dir="auto">{c.label}</td>
                  <td className="num">{c.notYet}</td>
                  <td className="num">{c.partly}</td>
                  <td className="num">{c.secure}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {summary.commonMistakes.length > 0 && (
          <>
            <h3>Common mistakes</h3>
            <ul>
              {summary.commonMistakes.map((m, i) => (
                <li key={i} dir="auto">{m}</li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
