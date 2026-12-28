import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useParams } from "react-router";
import { FULL_GRADE, LEVEL_LABEL } from "../../shared/homework";
import { api, ok } from "../api";
import { base64 } from "../base64";
import { Actions, Dialog } from "../ui/Dialog";
import { ErrorMessage, Field, useFormErrors } from "../ui/fields";
import { FileDrop } from "../ui/FileDrop";
import { Plate, Tag } from "../ui/marks";
import { ErrorPage, Page } from "../ui/Page";
import { useAssignment, useCourse, useRoster } from "./queries";
import { CheckedCount } from "./SharePanel";

/*
 * What a Homework only Course has in place of phones: the Lecturer hands in each Student's work,
 * and gives the Reviews back on paper.
 */

type AssignmentData = NonNullable<ReturnType<typeof useAssignment>["data"]>;

/** A page about Sessions or Comments: in a Homework only Course it goes to the Course page instead. */
export function NotHomeworkOnly({ children }: { children: ReactNode }) {
  const { courseId = "" } = useParams();
  const course = useCourse(courseId);
  if (course.isPending) return null;
  if (course.data?.homeworkOnly) return <Navigate to={`/lecturer/courses/${courseId}`} replace />;
  return children;
}

/** An Assignment's state when Students never see it: how many Reviews are Checked. */
export function CheckedTag({ checked, of }: { checked: number; of: number }) {
  if (of === 0) return <Tag>Nothing handed in</Tag>;
  return checked === of ? <Tag go>All checked</Tag> : <Tag todo>{checked} of {of} checked</Tag>;
}

/** Hand in a Student's work for them: pasted text or a PDF with text in it. */
export function HandInDialog({ open, courseId, data, onClose }: { open: boolean; courseId: string; data: AssignmentData; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Add a Submission">
      {open && <HandInForm courseId={courseId} data={data} onClose={onClose} />}
    </Dialog>
  );
}

function HandInForm({ courseId, data, onClose }: { courseId: string; data: AssignmentData; onClose: () => void }) {
  const client = useQueryClient();
  const roster = useRoster(courseId);
  const [form, setForm] = useState<{ student: string; text: string; file: File | null }>({ student: "", text: "", file: null });
  const [added, setAdded] = useState<string | null>(null);
  const { errors, check, clear, fieldId } = useFormErrors<"student" | "work">();
  const handedIn = new Set(data.submissions.map((s) => s.rosterEntryId));
  const waiting = (roster.data ?? []).filter((e) => !handedIn.has(e.id));

  const save = useMutation({
    mutationFn: async () => {
      const work = form.file
        ? { text: undefined, pdfBase64: await base64(form.file), fileName: form.file.name }
        : { text: form.text, pdfBase64: undefined, fileName: "" };
      return ok(
        await api.api.lecturer.courses[":courseId"].assignments[":assignmentId"].submissions.$post({
          param: { courseId, assignmentId: String(data.id) },
          json: { rosterEntryId: Number(form.student), ...work },
        }),
      );
    },
    onSuccess: (a) => {
      client.setQueryData(["assignment", data.id], a);
      void client.invalidateQueries({ queryKey: ["assignments"] });
      setAdded(waiting.find((e) => String(e.id) === form.student)?.name ?? null);
      setForm({ student: "", text: "", file: null });
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setAdded(null);
    const valid = check({
      student: !form.student && "Choose the Student.",
      work: !form.file && !form.text.trim() && "Type or paste their work, or choose a PDF.",
    });
    if (valid) save.mutate();
  }

  return (
    <form className="stack-form" noValidate onSubmit={submit}>
      <p role="status">{added ? <>Added <b dir="auto">{added}</b>. {waiting.length} still to add.</> : `${waiting.length} still to add.`}</p>
      <Field label="Student" id={fieldId("student")} error={errors.student}>
        {(a11y) => (
          <select
            {...a11y}
            value={form.student}
            onChange={(e) => {
              setForm((f) => ({ ...f, student: e.target.value }));
              clear("student");
            }}
          >
            <option value="">Choose a Student</option>
            {waiting.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        )}
      </Field>
      {form.file ? (
        <p className="row">
          <span className="grow">{form.file.name}</span>
          <button type="button" className="btn sm" onClick={() => setForm((f) => ({ ...f, file: null }))}>Remove PDF</button>
        </p>
      ) : (
        <>
          <Field label="Their work" hint="Type it exactly as they wrote it, mistakes included." id={fieldId("work")} error={errors.work}>
            {(a11y) => (
              <textarea
                {...a11y}
                dir="auto"
                rows={8}
                value={form.text}
                onChange={(e) => {
                  setForm((f) => ({ ...f, text: e.target.value }));
                  clear("work");
                }}
              />
            )}
          </Field>
          {!form.text.trim() && (
            <FileDrop
              name="Their work as a PDF"
              button="Choose PDF…"
              accept="application/pdf,.pdf"
              hint="A PDF with text in it, up to 10 MB. Photos and scans can’t be read yet."
              onFile={(file) => {
                setForm((f) => ({ ...f, file }));
                clear("work");
              }}
            />
          )}
        </>
      )}
      {save.error && (
        <p role="alert">
          <ErrorMessage>{save.error.message}</ErrorMessage>
        </p>
      )}
      <Actions>
        <button type="button" className="btn" onClick={onClose}>Done</button>
        <button type="submit" className="btn primary" disabled={save.isPending}>{save.isPending ? "Adding…" : "Add Submission"}</button>
      </Actions>
    </form>
  );
}

/** In place of Share reviews: how many are Checked, and the page that prints them. */
export function PrintPanel({ courseId, data }: { courseId: string; data: AssignmentData }) {
  return (
    <section className="rack hw-share">
      <Plate title="Give back" />
      <div className="pad stack-form">
        <CheckedCount data={data} />
        <p className="hint">Print one page for each Student. Only checked Reviews are printed.</p>
        {data.checked.checked > 0 ? (
          <Link className="btn primary" to={`/lecturer/courses/${courseId}/assignments/${data.id}/print`}>Print Reviews</Link>
        ) : (
          <p className="empty">Nothing to print yet: check a Review first.</p>
        )}
      </div>
    </section>
  );
}

/** Every Checked Review, a page each. The surprising-grade flag and the answer key are never on it. */
export function PrintReviewsPage() {
  const { courseId = "", assignmentId = "" } = useParams();
  const course = useCourse(courseId);
  const assignment = useAssignment(courseId, assignmentId);
  const back = `/lecturer/courses/${courseId}/assignments/${assignmentId}`;
  if (assignment.error) return <ErrorPage error={assignment.error} backTo={back} backLabel="Assignment" />;
  const data = assignment.data;
  const checked = (data?.submissions ?? [])
    .filter((s) => s.review.checkedAt)
    .sort((a, b) => a.studentName.localeCompare(b.studentName));
  const left = (data?.submissions.length ?? 0) - checked.length;
  return (
    <Page title={["Print Reviews", data?.title]}>
      <header className="top no-print">
        <div className="top-stack">
          <Link className="crumb" to={back}>← {data?.title ?? "Assignment"}</Link>
          <h1 className="title">Print Reviews</h1>
          {data && (
            <p className="meta num">
              {checked.length} {checked.length === 1 ? "page or more" : "pages or more"}, one Student each.
              {left > 0 && ` ${left} not checked, so left out.`}
            </p>
          )}
        </div>
        <button type="button" className="btn primary" disabled={checked.length === 0} onClick={() => window.print()}>Print</button>
      </header>
      {data && checked.length === 0 && <section className="rack pad"><p className="empty">No checked Reviews yet.</p></section>}
      {data && checked.map((s) => {
        const levels = new Map(s.review.levels.map((l) => [l.criterionId, l]));
        return (
          <article className="print-review" key={s.id} aria-labelledby={`print-${s.id}`}>
            <p className="meta" dir="auto">{course.data?.name} · {data.title}</p>
            <h2 id={`print-${s.id}`} dir="auto">{s.studentName}</h2>
            {s.review.grade !== null && <p className="print-grade num"><b>{s.review.grade}</b> of {FULL_GRADE}</p>}
            <ol>
              {data.criteria.map((c) => {
                const l = levels.get(c.id);
                if (!l) return null;
                return (
                  <li key={c.id}>
                    <p className="print-crit">
                      <b dir="auto">{c.label}</b>
                      <span className="num">{l.points === null ? LEVEL_LABEL[l.level] : `${l.points} of ${c.maxPoints}`}</span>
                    </p>
                    {l.evidence && <q dir="auto">{l.evidence}</q>}
                    <p dir="auto">{l.feedback}</p>
                  </li>
                );
              })}
            </ol>
          </article>
        );
      })}
    </Page>
  );
}
