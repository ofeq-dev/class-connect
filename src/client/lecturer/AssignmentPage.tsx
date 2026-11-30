import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, ok } from "../api";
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
import { useAssignment, useCourse, useCourseLive } from "./queries";
import { ReviewRun } from "./ReviewRun";
import { HelpTables, SharePanel } from "./SharePanel";
import { AccountMenu, CourseMenu } from "./menus";

const MIN = 3;
const MAX = 5;

type AssignmentData = NonNullable<ReturnType<typeof useAssignment>["data"]>;

interface Form {
  title: string;
  instructions: string;
  /** A datetime-local value, in the browser's time zone. */
  due: string;
  criteria: string[];
}

const formOf = (a: AssignmentData): Form => ({
  title: a.title,
  instructions: a.instructions,
  due: localInput(a.dueAt),
  criteria: a.criteria.map((c) => c.label),
});

/** The Assignment screen: New Assignment (one form), or an Assignment with its Submissions and Share reviews. */
export function AssignmentPage() {
  const { assignmentId } = useParams();
  return assignmentId ? <AssignmentScreen assignmentId={assignmentId} /> : <NewAssignment />;
}

function NewAssignment() {
  const { courseId = "" } = useParams();
  const course = useCourse(courseId);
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
          <AssignmentForm
            courseId={courseId}
            initial={{ title: "", instructions: "", due: "", criteria: ["", "", ""] }}
            criteriaLocked={false}
            onDone={(a) => void navigate(`${back}/assignments/${a.id}`, { replace: true })}
            onCancel={() => void navigate(back)}
          />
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

  return (
    <Page title={[data?.title ?? "Assignment", course.data?.name]} className="wide">
      <header className="top">
        <div className="top-stack">
          <Link className="crumb" to={`/lecturer/courses/${courseId}`}>← {course.data?.name ?? "Course"}</Link>
          <div className="title-row">
            <h1 className="title">{data?.title ?? "Assignment"}</h1>
            {data && <AssignmentStateTag state={data.state} />}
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

      {data && (
        <div className="hw-page">
          <div className="hw-main">
            <ReviewRun courseId={courseId} data={data} />
            {data.releasedAt && <HelpTables data={data} />}
          </div>
          <aside className="hw-side" aria-label="Share reviews and Criteria">
            <SharePanel courseId={courseId} data={data} />
            <CriteriaPanel courseId={courseId} data={data} onEdit={() => setEditing(true)} />
            <section className="rack">
              <Plate title="Instructions" level={2} />
              <div className="pad">
                {data.instructions ? (
                  <p className="hw-instructions" dir="auto">{data.instructions}</p>
                ) : (
                  <p className="empty">No instructions.</p>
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
          {data.criteria.map((c) => <li key={c.id} dir="auto">{c.label}</li>)}
        </ol>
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
 * Title, instructions, due date and 3–5 Criteria with "Draft with AI". Creates an Assignment, or
 * edits one (in the Edit dialog), where locked Criteria are shown read-only.
 */
function AssignmentForm(props: {
  courseId: string;
  assignmentId?: number;
  initial: Form;
  criteriaLocked: boolean;
  onDone: (a: AssignmentData) => void;
  onCancel: () => void;
}) {
  const confirm = useConfirm();
  const { courseId, assignmentId, criteriaLocked } = props;
  const client = useQueryClient();
  const [form, setForm] = useState(props.initial);
  const routes = api.api.lecturer.courses[":courseId"].assignments;

  const save = useMutation({
    mutationFn: async () => {
      const json = {
        title: form.title,
        instructions: form.instructions,
        dueAt: form.due ? new Date(form.due).toISOString() : "",
        criteria: form.criteria,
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
    mutationFn: async () =>
      ok(
        await routes["draft-criteria"].$post({
          param: { courseId },
          json: { title: form.title, instructions: form.instructions },
        }),
      ),
    onSuccess: ({ criteria }) => {
      setForm((f) => ({ ...f, criteria }));
      return client.invalidateQueries({ queryKey: ["llm-usage"] });
    },
  });

  const edit = (changes: Partial<Form>) => setForm((f) => ({ ...f, ...changes }));
  const setCriterion = (i: number, label: string) => edit({ criteria: form.criteria.map((c, j) => (j === i ? label : c)) });

  const { errors, check, clear, fieldId } = useFormErrors<"title" | "due" | "criteria">();
  function submit(e: FormEvent) {
    e.preventDefault();
    const filled = form.criteria.filter((c) => c.trim()).length;
    const valid = check({
      title: !form.title.trim() && "Enter a title for the Assignment.",
      due: !form.due && "Choose the date and time it is due.",
      criteria: !criteriaLocked && filled < MIN && `Write at least ${MIN} Criteria.`,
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
      <Field label="Instructions">
        {(a11y) => (
          <textarea {...a11y} dir="auto" rows={6} value={form.instructions} onChange={(e) => edit({ instructions: e.target.value })} />
        )}
      </Field>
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
        <legend>Criteria <span className="hint">({MIN}–{MAX})</span></legend>
        {criteriaLocked ? (
          <>
            <ol className="hw-criteria-list">
              {form.criteria.map((c, i) => <li key={i} dir="auto">{c}</li>)}
            </ol>
            <p className="hint">Locked while there are Reviews. Use Edit Criteria beside the list to discard them first.</p>
          </>
        ) : (
          <>
            <div className="row">
              <button
                type="button"
                className="btn sm"
                disabled={draft.isPending || noInstructions}
                aria-describedby={noInstructions ? "draft-ai-reason" : undefined}
                onClick={async () => {
                  if (
                    !form.criteria.some((c) => c.trim()) ||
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
              {noInstructions && <span id="draft-ai-reason" className="hint">Write the instructions first, then Draft with AI.</span>}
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
                    aria-invalid={errors.criteria && !c.trim() ? true : undefined}
                    value={c}
                    onChange={(e) => {
                      setCriterion(i, e.target.value);
                      clear("criteria");
                    }}
                  />
                  <button
                    type="button"
                    className="ib bad"
                    aria-label={`Remove Criterion ${i + 1}`}
                    title="Remove"
                    disabled={form.criteria.length <= MIN}
                    onClick={() => edit({ criteria: form.criteria.filter((_, j) => j !== i) })}
                  >
                    <TrashIcon />
                  </button>
                </li>
              ))}
            </ol>
            {form.criteria.length < MAX && (
              <button type="button" className="link" onClick={() => edit({ criteria: [...form.criteria, ""] })}>
                + Criterion
              </button>
            )}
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
