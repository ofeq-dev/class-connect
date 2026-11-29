import { localInput } from "../time";
import { DateTimeField } from "../ui/DateTimeField";
import { Field, useFormErrors } from "../ui/fields";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Page } from "../ui/Page";
import { api, ok } from "../api";
import { TrashIcon } from "./icons";
import { ASSIGNMENT_STATE_LABEL, useAssignment, useCourse, useCourseLive } from "./queries";
import { ReleasePanel } from "./ReleasePanel";
import { ReviewRun } from "./ReviewRun";
import { useConfirm } from "../ui/confirm";

const MIN = 3;
const MAX = 5;

interface Form {
  title: string;
  instructions: string;
  /** A datetime-local value, in the browser's time zone. */
  due: string;
  criteria: string[];
}


/**
 * The Assignment screen (apricot), minimal: title, instructions, due date and the Criteria
 * editor with "Draft with AI"; then the Submissions and, after the due date, the review run,
 * Release, and Help.
 */
export function AssignmentPage() {
  const { courseId = "", assignmentId } = useParams();
  useCourseLive(courseId);
  const course = useCourse(courseId);
  const assignment = useAssignment(courseId, assignmentId);
  const data = assignment.data;

  return (
    <Page title={[assignmentId ? data?.title : "New Assignment", course.data?.name]}>
      <header className="top">
        <div className="top-stack">
          <Link className="crumb" to={`/lecturer/courses/${courseId}`}>← {course.data?.name ?? "Course"}</Link>
          <h1 className="title">{assignmentId ? (data?.title ?? "Assignment") : "New Assignment"}</h1>
        </div>
        {data && <span className="chip c-mute">{ASSIGNMENT_STATE_LABEL[data.state]}</span>}
      </header>
      {assignment.error && <p className="error">{assignment.error.message}</p>}

      <div className="desk">
        {(!assignmentId || data) && (
          <AssignmentForm
            key={data?.id ?? "new"}
            courseId={courseId}
            assignmentId={data?.id}
            initial={
              data
                ? {
                    title: data.title,
                    instructions: data.instructions,
                    due: localInput(data.dueAt),
                    criteria: data.criteria.map((c) => c.label),
                  }
                : { title: "", instructions: "", due: "", criteria: ["", "", ""] }
            }
          />
        )}

        {data && <ReviewRun courseId={courseId} data={data} />}
        {data && data.state !== "open" && <ReleasePanel courseId={courseId} data={data} />}
      </div>
    </Page>
  );
}

function AssignmentForm(props: { courseId: string; assignmentId?: number; initial: Form }) {
  const confirm = useConfirm();
  const { courseId, assignmentId } = props;
  const client = useQueryClient();
  const navigate = useNavigate();
  const [form, setForm] = useState(props.initial);
  const [saved, setSaved] = useState(false);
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
      await client.invalidateQueries({ queryKey: ["assignments"] });
      await client.invalidateQueries({ queryKey: ["assignment", a.id] });
      setSaved(true);
      if (!assignmentId) void navigate(`/lecturer/courses/${courseId}/assignments/${a.id}`, { replace: true });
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
      setSaved(false);
      return client.invalidateQueries({ queryKey: ["llm-usage"] });
    },
  });

  const edit = (changes: Partial<Form>) => {
    setForm((f) => ({ ...f, ...changes }));
    setSaved(false);
  };
  const setCriterion = (i: number, label: string) => edit({ criteria: form.criteria.map((c, j) => (j === i ? label : c)) });

  const { errors, check, clear, fieldId } = useFormErrors<"title" | "due">();
  function submit(e: FormEvent) {
    e.preventDefault();
    const ok = check({
      title: !form.title.trim() && "Enter a title for the Assignment.",
      due: !form.due && "Choose the date and time it is due.",
    });
    if (ok) save.mutate();
  }

  return (
    <form className="sec" data-s="hw" noValidate onSubmit={submit}>
      <div className="sec-head"><h2><span className="hl">Assignment</span></h2></div>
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
      <label className="field">
        <span>Instructions</span>
        <textarea dir="auto" rows={6} value={form.instructions} onChange={(e) => edit({ instructions: e.target.value })} />
      </label>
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

      <div className="sec-head">
        <h3>Criteria <span className="muted small">({MIN}–{MAX})</span></h3>
        <button
          type="button"
          className="btn"
          disabled={draft.isPending || !form.instructions.trim()}
          title={form.instructions.trim() ? undefined : "Write the instructions first"}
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
      </div>
      <ol className="list" aria-label="Criteria">
        {form.criteria.map((c, i) => (
          <li key={i}>
            <span className="muted num">{i + 1}.</span>
            <input
              type="text"
              className="grow"
              dir="auto"
              aria-label={`Criterion ${i + 1}`}
              value={c}
              onChange={(e) => setCriterion(i, e.target.value)}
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
      <div className="row">
        {form.criteria.length < MAX && (
          <button type="button" className="link" onClick={() => edit({ criteria: [...form.criteria, ""] })}>
            + Criterion
          </button>
        )}
      </div>
      {draft.error && <p className="error">{draft.error.message}</p>}

      <div className="row">
        <button className="btn primary" type="submit" disabled={save.isPending}>
          {assignmentId ? "Save" : "Set Assignment"}
        </button>
        {saved && !save.isPending && <span className="muted small" role="status">Saved</span>}
      </div>
      {save.error && <p className="error">{save.error.message}</p>}
    </form>
  );
}
