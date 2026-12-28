import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, ok } from "../api";
import { base64 } from "../base64";
import { localInput } from "../time";
import { Time } from "../Time";
import { useConfirm } from "../ui/confirm";
import { DateTimeField } from "../ui/DateTimeField";
import { Actions, Dialog } from "../ui/Dialog";
import { Field, useFormErrors } from "../ui/fields";
import { Plate } from "../ui/marks";
import { Page } from "../ui/Page";
import { AssignmentStateTag } from "./AssignmentStateTag";
import { TrashIcon } from "./icons";
import { CRITERIA_LIMITS, FULL_GRADE } from "../../shared/homework";
import { useAssignment, useAssignments, useCourse, useCourseLive } from "./queries";
import { splitEvenly, startsGraded } from "./assignment-form";
import { BlankSheetField, CheckedTag, PrintPanel, SheetPanel } from "./HomeworkOnly";
import { ReviewRun } from "./ReviewRun";
import { HelpTables, SharePanel } from "./SharePanel";
import { AccountMenu, CourseMenu } from "./menus";

type AssignmentData = NonNullable<ReturnType<typeof useAssignment>["data"]>;

interface Form {
  title: string;
  instructions: string;
  /** A datetime-local value, in the browser's time zone. */
  due: string;
  graded: boolean;
  gradingNotes: string;
  criteria: CriterionForm[];
}

/** Points as typed; they and the guidance count only on a graded Assignment. */
interface CriterionForm {
  label: string;
  points: string;
  guidance: string;
}

const blankCriterion: CriterionForm = { label: "", points: "", guidance: "" };


/** Homework only, the due date holds nothing up, so it starts filled in. */
const endOfToday = () => localInput(new Date(new Date().setHours(23, 59, 0, 0)));

const formOf = (a: AssignmentData): Form => ({
  title: a.title,
  instructions: a.instructions,
  due: localInput(a.dueAt),
  graded: a.graded,
  gradingNotes: a.gradingNotes,
  criteria: a.criteria.map((c) => ({ label: c.label, points: c.maxPoints?.toString() ?? "", guidance: c.guidance })),
});

/** The Assignment screen: New Assignment (one form), or an Assignment with its Submissions and Share reviews. */
export function AssignmentPage() {
  const { assignmentId } = useParams();
  return assignmentId ? <AssignmentScreen assignmentId={assignmentId} /> : <NewAssignment />;
}

function NewAssignment() {
  const { courseId = "" } = useParams();
  const course = useCourse(courseId);
  const assignments = useAssignments(courseId);
  const homeworkOnly = course.data?.homeworkOnly ?? false;
  const navigate = useNavigate();
  const back = `/lecturer/courses/${courseId}`;
  return (
    <Page title={["New Assignment", course.data?.name]} className="hw-new">
      <header className="top">
        <div className="top-stack">
          <Link className="crumb" to={back}>← {course.data?.name ?? "Course"}</Link>
          <h1 className="title">New Assignment</h1>
        </div>
        <CourseMenu courseId={courseId} />
        <AccountMenu />
      </header>
      <section className="rack">
        <div className="pad">
          {!assignments.isPending && !course.isPending && (
            <AssignmentForm
              courseId={courseId}
              initial={{
                title: "",
                instructions: "",
                due: homeworkOnly ? endOfToday() : "",
                graded: startsGraded(assignments.data ?? [], homeworkOnly),
                gradingNotes: "",
                criteria: [blankCriterion, blankCriterion, blankCriterion],
              }}
              criteriaLocked={false}
              homeworkOnly={homeworkOnly}
              onDone={(a) => void navigate(`${back}/assignments/${a.id}`, { replace: true })}
              onCancel={() => void navigate(back)}
            />
          )}
        </div>
      </section>
    </Page>
  );
}

/**
 * An Assignment: the Submissions wide in the main column (review run, Checked, the Review
 * editor), with Share reviews, the Criteria and the instructions pinned in the side column.
 */
function AssignmentScreen({ assignmentId }: { assignmentId: string }) {
  const { courseId = "" } = useParams();
  useCourseLive(courseId);
  const course = useCourse(courseId);
  const assignment = useAssignment(courseId, assignmentId);
  const data = assignment.data;
  const [editing, setEditing] = useState(false);
  const homeworkOnly = course.data?.homeworkOnly ?? false;

  return (
    <Page title={[data?.title ?? "Assignment", course.data?.name]} className="wide">
      <header className="top">
        <div className="top-stack">
          <Link className="crumb" to={`/lecturer/courses/${courseId}`}>← {course.data?.name ?? "Course"}</Link>
          <div className="title-row">
            <h1 className="title">{data?.title ?? "Assignment"}</h1>
            {data && (homeworkOnly ? <CheckedTag {...data.checked} /> : <AssignmentStateTag state={data.state} />)}
            {data && !data.releasedAt && (
              <button type="button" className="btn sm" onClick={() => setEditing(true)}>Edit Assignment</button>
            )}
          </div>
          {data && (
            <p className="meta nowrap">
              {data.state === "open" ? "Due" : "Was due"} <Time className="num" at={data.dueAt} format="instant" />
            </p>
          )}
        </div>
        <CourseMenu courseId={courseId} />
        <AccountMenu />
      </header>
      {assignment.error && <p className="error">{assignment.error.message}</p>}

      {course.isPending && <p className="meta" aria-busy="true">Loading…</p>}
      {data && !course.isPending && (
        <div className="hw-page">
          <div className="hw-main">
            <ReviewRun courseId={courseId} data={data} homeworkOnly={homeworkOnly} />
            {data.releasedAt && !homeworkOnly && <HelpTables data={data} />}
          </div>
          <aside className="hw-side" aria-label={homeworkOnly ? "Hand out, Give back and Criteria" : "Share reviews and Criteria"}>
            {homeworkOnly && <SheetPanel courseId={courseId} data={data} />}
            {homeworkOnly ? <PrintPanel courseId={courseId} data={data} /> : <SharePanel courseId={courseId} data={data} />}
            <CriteriaPanel courseId={courseId} data={data} onEdit={() => setEditing(true)} />
            <section className="rack">
              <Plate title={homeworkOnly ? "Questions" : "Instructions"} level={2} />
              <div className="pad">
                {data.instructions ? (
                  <p className="hw-instructions" dir="auto">{data.instructions}</p>
                ) : (
                  <p className="empty">{homeworkOnly ? "No questions yet." : "No instructions."}</p>
                )}
              </div>
            </section>
          </aside>
          <Dialog open={editing} onClose={() => setEditing(false)} title="Edit Assignment" wide>
            {editing && (
              <AssignmentForm
                courseId={courseId}
                assignmentId={data.id}
                initial={formOf(data)}
                criteriaLocked={data.criteriaLocked}
                homeworkOnly={homeworkOnly}
                savedSheet={data.sheet?.fileName}
                onDone={() => setEditing(false)}
                onCancel={() => setEditing(false)}
              />
            )}
          </Dialog>
        </div>
      )}
    </Page>
  );
}

/**
 * The Criteria, read-only once reviewing starts. Before Share reviews, Edit Criteria discards
 * every Review (after a confirm) so they can change and be reviewed again; after it they're
 * locked for good.
 */
function CriteriaPanel({ courseId, data, onEdit }: { courseId: string; data: AssignmentData; onEdit: () => void }) {
  const confirm = useConfirm();
  const client = useQueryClient();
  const reviews = data.submissions.filter((s) => s.review.status === "drafted").length;
  const discard = useMutation({
    mutationFn: async () =>
      ok(
        await api.api.lecturer.courses[":courseId"].assignments[":assignmentId"]["discard-reviews"].$post({
          param: { courseId, assignmentId: String(data.id) },
        }),
      ),
    onSuccess: (a) => {
      client.setQueryData(["assignment", data.id], a);
      void client.invalidateQueries({ queryKey: ["assignments"] });
      onEdit();
    },
  });

  async function editCriteria() {
    if (!data.criteriaLocked) return onEdit();
    const yes = await confirm({
      title: reviews === 1 ? "Discard 1 Review?" : `Discard ${reviews} Reviews?`,
      body: "The Criteria are locked because Reviews were made against them. Editing them deletes every Review, checked or not, and the class summary, so you can review again.",
      action: "Discard Reviews",
    });
    if (yes) discard.mutate();
  }

  return (
    <section className="rack">
      <Plate title="Criteria">
        {!data.releasedAt && (
          <button
            type="button"
            className="btn sm"
            disabled={discard.isPending || data.reviewing}
            onClick={() => void editCriteria()}
          >
            Edit Criteria
          </button>
        )}
      </Plate>
      <div className="pad hw-criteria-panel">
        <ol className="hw-criteria-list">
          {data.criteria.map((c) => (
            <li key={c.id}>
              <span dir="auto">{c.label}</span>
              {c.maxPoints !== null && <span className="meta num"> · {c.maxPoints} points</span>}
              {c.guidance && <p className="hw-guidance" dir="auto">{c.guidance}</p>}
            </li>
          ))}
        </ol>
        {data.gradingNotes && (
          <details>
            <summary>Answer key</summary>
            <p className="hw-instructions" dir="auto">{data.gradingNotes}</p>
          </details>
        )}
        <p className="hint">
          {data.releasedAt
            ? "Locked for good: the Reviews are shared."
            : data.criteriaLocked
              ? "Locked while there are Reviews. Edit Criteria discards them."
              : "Starting the review run locks the Criteria."}
        </p>
        {data.reviewing && !data.releasedAt && <p className="hint">Wait for the review run to finish to edit them.</p>}
        {discard.error && <p className="error">{discard.error.message}</p>}
      </div>
    </section>
  );
}

/**
 * Title, instructions, due date and Criteria with "Draft with AI"; graded, each Criterion also has
 * points (adding up to 100) and what earns them, and there's an answer key. Creates an Assignment,
 * or edits one (in the Edit dialog), where what the Reviews were judged by is shown read-only.
 */
function AssignmentForm(props: {
  courseId: string;
  assignmentId?: number;
  initial: Form;
  criteriaLocked: boolean;
  /** The instructions are then the questions on a sheet, which can come from a PDF. */
  homeworkOnly: boolean;
  savedSheet?: string;
  onDone: (a: AssignmentData) => void;
  onCancel: () => void;
}) {
  const confirm = useConfirm();
  const { courseId, assignmentId, criteriaLocked, homeworkOnly } = props;
  const [sheet, setSheet] = useState<File | null>(null);
  const client = useQueryClient();
  const [form, setForm] = useState(props.initial);
  const routes = api.api.lecturer.courses[":courseId"].assignments;

  const save = useMutation({
    mutationFn: async () => {
      const json = {
        title: form.title,
        instructions: form.instructions,
        dueAt: form.due ? new Date(form.due).toISOString() : "",
        graded: form.graded,
        gradingNotes: form.gradingNotes,
        criteria: form.criteria.map((c) => ({ label: c.label, points: Number(c.points) || 0, guidance: c.guidance })),
        sheet: sheet ? { pdfBase64: await base64(sheet), fileName: sheet.name } : undefined,
      };
      return assignmentId
        ? ok(await routes[":assignmentId"].$put({ param: { courseId, assignmentId: String(assignmentId) }, json }))
        : ok(await routes.$post({ param: { courseId }, json }));
    },
    onSuccess: async (a) => {
      client.setQueryData(["assignment", a.id], a);
      await client.invalidateQueries({ queryKey: ["assignments"] });
      props.onDone(a);
    },
  });

  const draft = useMutation({
    mutationFn: async (): Promise<CriterionForm[]> => {
      const json = { title: form.title, instructions: form.instructions };
      if (!form.graded) {
        const { criteria } = await ok(await routes["draft-criteria"].$post({ param: { courseId }, json }));
        return criteria.map((label) => ({ ...blankCriterion, label }));
      }
      const { criteria } = await ok(
        await routes["draft-rubric"].$post({ param: { courseId }, json: { ...json, gradingNotes: form.gradingNotes } }),
      );
      return criteria.map((c) => ({ ...c, points: String(c.points) }));
    },
    onSuccess: (criteria) => {
      clear("criteria");
      setForm((f) => ({ ...f, criteria }));
      return client.invalidateQueries({ queryKey: ["llm-usage"] });
    },
  });

  const edit = (changes: Partial<Form>) => setForm((f) => ({ ...f, ...changes }));
  const setCriterion = (i: number, changes: Partial<CriterionForm>) => {
    edit({ criteria: form.criteria.map((c, j) => (j === i ? { ...c, ...changes } : c)) });
    clear("criteria");
  };
  const { min, max } = CRITERIA_LIMITS[form.graded ? "graded" : "levels"];
  const filled = form.criteria.filter((c) => c.label.trim());
  const total = filled.reduce((sum, c) => sum + (Number(c.points) || 0), 0);

  const { errors, check, clear, fieldId } = useFormErrors<"title" | "due" | "criteria">();
  function submit(e: FormEvent) {
    e.preventDefault();
    const badPoints = filled.find((c) => !/^[1-9]\d*$/.test(c.points.trim()));
    const valid = check({
      title: !form.title.trim() && "Enter a title for the Assignment.",
      due: !form.due && "Choose the date and time it is due.",
      criteria:
        !criteriaLocked &&
        ((filled.length < min && `Write at least ${min} ${min === 1 ? "Criterion" : "Criteria"}.`) ||
          (filled.length > max && `Keep to ${max} Criteria.`) ||
          (form.graded && badPoints && `Give “${badPoints.label.trim()}” a whole number of points, at least 1.`) ||
          (form.graded && total !== FULL_GRADE && `The points must add up to ${FULL_GRADE}. They add up to ${total} now.`)),
    });
    if (valid) save.mutate();
  }
  const noInstructions = !form.instructions.trim();

  return (
    <form className="stack-form hw-form" noValidate onSubmit={submit}>
      <Field label="Title" id={fieldId("title")} error={errors.title}>
        {(a11y) => (
          <input
            {...a11y}
            type="text"
            dir="auto"
            value={form.title}
            onChange={(e) => {
              edit({ title: e.target.value });
              clear("title");
            }}
          />
        )}
      </Field>
      <Field
        label={homeworkOnly ? "Questions" : "Instructions"}
        hint={homeworkOnly ? "Everything on the sheet, with the questions numbered: 1. 2. 3. The Reviews are made from this." : undefined}
      >
        {(a11y) => (
          <textarea
            {...a11y}
            dir="auto"
            rows={homeworkOnly ? 10 : 6}
            value={form.instructions}
            onChange={(e) => edit({ instructions: e.target.value })}
          />
        )}
      </Field>
      {homeworkOnly && (
        <BlankSheetField
          courseId={courseId}
          chosen={sheet}
          saved={props.savedSheet ?? null}
          onRead={(file, text) => {
            setSheet(file);
            // Never over what's already written: the Lecturer may have corrected it.
            setForm((f) => (text && !f.instructions.trim() ? { ...f, instructions: text } : f));
          }}
          onClear={() => setSheet(null)}
        />
      )}
      <Field label="Due" id={fieldId("due")} error={errors.due}>
        {(a11y) => (
          <DateTimeField
            label="Due"
            id={a11y.id}
            labelledBy={`${a11y.id}-label`}
            invalid={!!errors.due}
            describedBy={a11y["aria-describedby"]}
            value={form.due}
            onChange={(due) => {
              edit({ due });
              clear("due");
            }}
          />
        )}
      </Field>

      <fieldset className="field hw-criteria-edit" aria-describedby={errors.criteria ? `${fieldId("criteria")}-error` : undefined}>
        <legend>Criteria <span className="hint">({min}–{max})</span></legend>
        {criteriaLocked ? (
          <>
            <ol className="hw-criteria-list">
              {form.criteria.map((c, i) => (
                <li key={i}>
                  <span dir="auto">{c.label}</span>
                  {form.graded && <span className="meta num"> · {c.points} points</span>}
                </li>
              ))}
            </ol>
            <p className="hint">Locked while there are Reviews. Use Edit Criteria beside the list to discard them first.</p>
          </>
        ) : (
          <>
            <label className="check-row">
              <input type="checkbox" checked={form.graded} onChange={(e) => {
                edit({ graded: e.target.checked });
                clear("criteria");
              }} />
              <span>Grade out of {FULL_GRADE}</span>
            </label>
            {form.graded && (
              <Field label="Answer key (optional)" hint="Add any rules to follow, such as “ignore spelling in part 2”. Students never see this.">
                {(a11y) => (
                  <textarea {...a11y} dir="auto" rows={3} value={form.gradingNotes} onChange={(e) => edit({ gradingNotes: e.target.value })} />
                )}
              </Field>
            )}
            <div className="row">
              <button
                type="button"
                className="btn sm"
                disabled={draft.isPending || noInstructions}
                aria-describedby={noInstructions ? "draft-ai-reason" : undefined}
                onClick={async () => {
                  if (
                    !filled.length ||
                    (await confirm({
                      title: "Replace the Criteria?",
                      body: "A fresh draft from the instructions replaces the Criteria you have now.",
                      action: "Replace Criteria",
                    }))
                  ) {
                    draft.mutate();
                  }
                }}
              >
                {draft.isPending ? "Drafting…" : "Draft with AI"}
              </button>
              {noInstructions && <span id="draft-ai-reason" className="hint">{homeworkOnly ? "Write the questions first, then Draft with AI." : "Write the instructions first, then Draft with AI."}</span>}
            </div>
            <ol className="list hw-criteria-inputs" aria-label="Criteria">
              {form.criteria.map((c, i) => (
                <li key={i}>
                  <span className="muted num" aria-hidden="true">{i + 1}.</span>
                  <input
                    id={i === 0 ? fieldId("criteria") : undefined}
                    type="text"
                    className="grow"
                    dir="auto"
                    aria-label={`Criterion ${i + 1}`}
                    aria-invalid={errors.criteria && filled.length < min && !c.label.trim() ? true : undefined}
                    value={c.label}
                    onChange={(e) => setCriterion(i, { label: e.target.value })}
                  />
                  {form.graded && (
                    <input
                      type="text"
                      inputMode="numeric"
                      className="hw-points num"
                      placeholder="Points"
                      aria-label={`Points for Criterion ${i + 1}`}
                      value={c.points}
                      onChange={(e) => setCriterion(i, { points: e.target.value })}
                    />
                  )}
                  <button
                    type="button"
                    className="ib bad"
                    aria-label={`Remove Criterion ${i + 1}`}
                    title="Remove"
                    disabled={form.criteria.length <= min}
                    onClick={() => edit({ criteria: form.criteria.filter((_, j) => j !== i) })}
                  >
                    <TrashIcon />
                  </button>
                  {form.graded && (
                    <textarea
                      className="hw-guidance-input"
                      dir="auto"
                      rows={2}
                      placeholder="What earns the points, and what loses some"
                      aria-label={`What earns the points for Criterion ${i + 1}`}
                      value={c.guidance}
                      onChange={(e) => setCriterion(i, { guidance: e.target.value })}
                    />
                  )}
                </li>
              ))}
            </ol>
            <div className="row">
              {form.criteria.length < max && (
                <button type="button" className="link" onClick={() => edit({ criteria: [...form.criteria, blankCriterion] })}>
                  + Criterion
                </button>
              )}
              {form.graded && (
                <>
                  <span className="grow" />
                  <button
                    type="button"
                    className="link"
                    disabled={filled.length === 0}
                    onClick={() => {
                      const points = splitEvenly(filled.length);
                      edit({ criteria: filled.map((c, i) => ({ ...c, points: String(points[i]) })) });
                      clear("criteria");
                    }}
                  >
                    Split evenly
                  </button>
                  <b className="num" role="status">{total} of {FULL_GRADE} points</b>
                </>
              )}
            </div>
            {errors.criteria && <p id={`${fieldId("criteria")}-error`} className="errmsg">{errors.criteria}</p>}
            {draft.error && <p className="error">{draft.error.message}</p>}
          </>
        )}
      </fieldset>

      {save.error && <p className="error">{save.error.message}</p>}
      <Actions>
        <button type="button" className="btn" onClick={props.onCancel}>Cancel</button>
        <button className="btn primary" type="submit" disabled={save.isPending}>
          {assignmentId ? "Save" : "Create Assignment"}
        </button>
      </Actions>
    </form>
  );
}
