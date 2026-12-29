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
import { ScanStrip, useScans } from "./ScansPage";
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
    <Dialog open={open} onClose={onClose} title="Add a Submission" wide>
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
  const scans = useScans(courseId, String(data.id)).data;
  const scanned = new Set(scans?.pages.filter((p) => p.confirmed).map((p) => p.rosterEntryId));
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
            {waiting.map((e) => <option key={e.id} value={e.id}>{e.name}{scanned.has(e.id) && " (scanned)"}</option>)}
          </select>
        )}
      </Field>
      {form.student && <ScanStrip courseId={courseId} assignmentId={data.id} scans={scans} rosterEntryId={Number(form.student)} />}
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
              hint="A PDF with text in it, up to 10 MB. For scans, use Scanned pages: they show here while you type."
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

/** Before class: the sheet to hand out, a copy for each Student. */
export function SheetPanel({ courseId, data }: { courseId: string; data: AssignmentData }) {
  const client = useQueryClient();
  const remove = useMutation({
    mutationFn: async () =>
      ok(
        await api.api.lecturer.courses[":courseId"].assignments[":assignmentId"].sheet.$delete({
          param: { courseId, assignmentId: String(data.id) },
        }),
      ),
    onSuccess: (a) => client.setQueryData(["assignment", data.id], a),
  });
  const printable = data.sheet || data.instructions.trim();
  return (
    <section className="rack hw-share">
      <Plate title="Hand out" />
      <div className="pad stack-form">
        <p className="hint">Print a copy for each Student, with their name and a QR code that says whose it is.</p>
        {data.sheet && (
          <p className="row">
            <span className="grow" dir="auto">{data.sheet.fileName}</span>
            <button type="button" className="btn sm" disabled={remove.isPending} onClick={() => remove.mutate()}>Remove PDF</button>
          </p>
        )}
        {printable ? (
          <Link className="btn primary" to={`/lecturer/courses/${courseId}/assignments/${data.id}/sheets`}>Print homework</Link>
        ) : (
          <p className="empty">Nothing to print yet: write the questions, or add a PDF, in Edit Assignment.</p>
        )}
        {remove.error && <p className="error">{remove.error.message}</p>}
      </div>
    </section>
  );
}

/** The blank sheet as a PDF: its text goes into the Questions, and the PDF is kept for printing. */
export function BlankSheetField(props: {
  courseId: string;
  /** The PDF chosen in this form, not saved yet. */
  chosen: File | null;
  /** The name of the one saved earlier. */
  saved: string | null;
  onRead: (file: File, text: string) => void;
  onClear: () => void;
}) {
  const read = useMutation({
    mutationFn: async (file: File) => {
      const json = { pdfBase64: await base64(file), fileName: file.name };
      const { text } = await ok(
        await api.api.lecturer.courses[":courseId"].assignments["read-sheet"].$post({ param: { courseId: props.courseId }, json }),
      );
      props.onRead(file, text);
      return text;
    },
  });
  return (
    <div className="stack-form">
      <FileDrop
        name="The blank sheet as a PDF"
        button={props.chosen || props.saved ? "Choose another PDF…" : "Choose PDF…"}
        accept="application/pdf,.pdf"
        disabled={read.isPending}
        hint="Already have a sheet? Add it blank, up to 10 pages. Its questions are copied above for you to correct, and it’s printed with your own layout. In Word, use Save as PDF."
        onFile={(file) => read.mutate(file)}
      />
      {read.isPending && <p role="status">Reading the PDF…</p>}
      {read.error && <p className="error" role="alert">{read.error.message}</p>}
      {(props.chosen || props.saved) && !read.isPending && (
        <p className="row" role="status">
          <span className="grow">
            <b dir="auto">{props.chosen?.name ?? props.saved}</b>
            {props.chosen && read.data === "" && " has no text to copy, only pictures. Type its questions above, so the Reviews know them."}
            {props.chosen && !!read.data && " added. Check the questions above."}
          </span>
          {props.chosen && <button type="button" className="btn sm" onClick={props.onClear}>Remove PDF</button>}
        </p>
      )}
    </div>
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
