import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { Page } from "../ui/Page";
import { api, ok } from "../api";
import { EditIcon, ResetIcon, TrashIcon } from "./icons";
import { useCourse, useCourseLive, useRoster } from "./queries";
import { useConfirm } from "../ui/confirm";
import { escapeTo, Field, useFormErrors } from "../ui/fields";
import { AccountMenu, CourseMenu } from "./menus";

type Report = { added: number; alreadyOnRoster: number; problems: { line: number; reason: string; raw: string }[] };

export function RosterPage() {
  const confirm = useConfirm();
  const { courseId = "" } = useParams();
  useCourseLive(courseId);
  const course = useCourse(courseId);
  const roster = useRoster(courseId);
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: ["roster", Number(courseId)] });
  const routes = api.api.lecturer.courses[":courseId"].roster;

  const [report, setReport] = useState<Report | null>(null);
  const importCsv = useMutation({
    mutationFn: async (csv: string) => ok(await routes.import.$post({ param: { courseId }, json: { csv } })),
    onSuccess: (r) => {
      setReport(r);
      return refresh();
    },
  });

  const [student, setStudent] = useState({ studentId: "", name: "" });
  const add = useMutation({
    mutationFn: async () => ok(await routes.$post({ param: { courseId }, json: student })),
    onSuccess: () => {
      setStudent({ studentId: "", name: "" });
      return refresh();
    },
  });

  const reset = useMutation({
    mutationFn: async (entryId: number) =>
      ok(await routes[":entryId"]["reset-claim"].$post({ param: { courseId, entryId: String(entryId) } })),
    onSuccess: refresh,
  });

  const [editing, setEditing] = useState<number | null>(null);
  const remove = useMutation({
    mutationFn: async (entryId: number) =>
      ok(await routes[":entryId"].$delete({ param: { courseId, entryId: String(entryId) } })),
    onSuccess: refresh,
  });

  async function chooseFile(file: File | undefined) {
    if (file) importCsv.mutate(await file.text());
  }
  const addErrors = useFormErrors<"studentId" | "name">();
  function submitAdd(e: FormEvent) {
    e.preventDefault();
    const ok = addErrors.check({
      studentId: !student.studentId.trim() && "Enter the Student’s student ID.",
      name: !student.name.trim() && "Enter the Student’s name.",
    });
    if (ok) add.mutate();
  }

  const entries = roster.data ?? [];
  const claimed = entries.filter((e) => e.claimed).length;

  return (
    <Page title={["Roster", course.data?.name]}>
      <header className="top">
        <div className="top-stack">
          <Link className="crumb" to={`/lecturer/courses/${courseId}`}>← {course.data?.name ?? "Course"}</Link>
          <h1 className="title">Roster</h1>
        </div>
        <CourseMenu courseId={courseId} />
        <AccountMenu />
      </header>

      <div className="desk">
        <section className="sec" data-s="ros">
          <div className="sec-head"><h2><span className="hl">Import</span></h2></div>
          <p className="notice">
            A CSV with each Student's name and student ID, with or without a header row. Importing again adds
            only new student IDs.
          </p>
          <input
            type="file"
            accept=".csv,text/csv,text/plain"
            aria-label="Roster CSV file"
            onChange={(e) => {
              void chooseFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {importCsv.error && <p className="error">{importCsv.error.message}</p>}
          {report && (
            <div className={`report${report.problems.length ? " has-problems" : ""}`} role="status">
              <b>
                Added {report.added}
                {report.alreadyOnRoster > 0 && `, ${report.alreadyOnRoster} already on the Roster`}
                {report.problems.length > 0 && `, ${report.problems.length} not imported`}.
              </b>
              {report.problems.map((p) => (
                <span key={p.line}>
                  Line {p.line}: {p.reason} <span className="muted">({p.raw || "empty"})</span>
                </span>
              ))}
            </div>
          )}

          <div className="sec-head"><h2><span className="hl">Add one Student</span></h2></div>
          <form className="form-row" noValidate onSubmit={submitAdd}>
            <Field label="Student ID" id={addErrors.fieldId("studentId")} error={addErrors.errors.studentId}>
              {(a11y) => (
                <input
                  {...a11y}
                  type="text"
                  value={student.studentId}
                  onChange={(e) => {
                    setStudent({ ...student, studentId: e.target.value });
                    addErrors.clear("studentId");
                  }}
                />
              )}
            </Field>
            <Field label="Name" id={addErrors.fieldId("name")} error={addErrors.errors.name}>
              {(a11y) => (
                <input
                  {...a11y}
                  type="text"
                  dir="auto"
                  value={student.name}
                  onChange={(e) => {
                    setStudent({ ...student, name: e.target.value });
                    addErrors.clear("name");
                  }}
                />
              )}
            </Field>
            <button className="btn primary" type="submit" disabled={add.isPending}>Add</button>
            {add.error && <p className="error">{add.error.message}</p>}
          </form>
        </section>

        <section className="sec" data-s="ros">
          <div className="sec-head">
            <h2><span className="hl">Students</span></h2>
            <span className="muted num">{entries.length} · {claimed} claimed</span>
          </div>
          {roster.data && entries.length === 0 && <p className="empty">Nobody on the Roster yet.</p>}
          <ul className="list">
            {entries.map((e) =>
              editing === e.id ? (
                <li key={e.id}>
                  <EditStudent courseId={courseId} entry={e} onDone={() => setEditing(null)} />
                </li>
              ) : (
                <li key={e.id}>
                  <span className="grow">
                    <b dir="auto">{e.name}</b> <span className="muted num">{e.studentId}</span>
                  </span>
                  {e.claimed ? <span className="chip c-ok">Claimed</span> : <span className="chip c-mute">Not claimed</span>}
                  <button className="ib" aria-label={`Edit ${e.name}`} title="Edit" onClick={() => setEditing(e.id)}>
                    <EditIcon />
                  </button>
                  <button
                    className="ib"
                    aria-label={`Reset ${e.name}'s Claim`}
                    title="Reset Claim"
                    disabled={!e.claimed || reset.isPending}
                    onClick={async () => {
                      const yes = await confirm({
                        title: `Reset ${e.name}’s Claim?`,
                        body: "Their phone stops working until they claim again. Attendance is kept.",
                        action: "Reset Claim",
                      });
                      if (yes) reset.mutate(e.id);
                    }}
                  >
                    <ResetIcon />
                  </button>
                  <button
                    className="ib bad"
                    aria-label={`Delete ${e.name}`}
                    title="Delete"
                    disabled={remove.isPending}
                    onClick={async () => {
                      const yes = await confirm({
                        title: `Delete ${e.name} (${e.studentId})?`,
                        body:
                          "Their attendance, Comments, Poll votes, Submissions with their Reviews, and Help requests and offers " +
                          "are deleted too (anyone they were matched with for Help loses that match), and their phone stops " +
                          "working. This can’t be undone. To move them to a new phone, use Reset Claim instead.",
                        action: "Delete Student",
                      });
                      if (yes) remove.mutate(e.id);
                    }}
                  >
                    <TrashIcon />
                  </button>
                </li>
              ),
            )}
          </ul>
          {reset.error && <p className="error">{reset.error.message}</p>}
          {remove.error && <p className="error">{remove.error.message}</p>}
        </section>
      </div>
    </Page>
  );
}

/** Corrects one Student's name and student ID in place; their Claim and records stay. */
function EditStudent(props: { courseId: string; entry: { id: number; studentId: string; name: string }; onDone: () => void }) {
  const client = useQueryClient();
  const [form, setForm] = useState({ studentId: props.entry.studentId, name: props.entry.name });
  const save = useMutation({
    mutationFn: async () =>
      ok(
        await api.api.lecturer.courses[":courseId"].roster[":entryId"].$patch({
          param: { courseId: props.courseId, entryId: String(props.entry.id) },
          json: form,
        }),
      ),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["roster", Number(props.courseId)] });
      props.onDone();
    },
  });
  const { errors, check, clear, fieldId } = useFormErrors<"studentId" | "name">();
  function submit(e: FormEvent) {
    e.preventDefault();
    const ok = check({
      studentId: !form.studentId.trim() && "Enter the Student’s student ID.",
      name: !form.name.trim() && "Enter the Student’s name.",
    });
    if (ok) save.mutate();
  }
  return (
    <form className="form-row" noValidate onSubmit={submit} onKeyDown={escapeTo(props.onDone)}>
      <Field label="Student ID" id={fieldId("studentId")} error={errors.studentId}>
        {(a11y) => (
          <input
            {...a11y}
            type="text"
            autoFocus
            value={form.studentId}
            onChange={(e) => {
              setForm({ ...form, studentId: e.target.value });
              clear("studentId");
            }}
          />
        )}
      </Field>
      <Field label="Name" id={fieldId("name")} error={errors.name}>
        {(a11y) => (
          <input
            {...a11y}
            type="text"
            dir="auto"
            value={form.name}
            onChange={(e) => {
              setForm({ ...form, name: e.target.value });
              clear("name");
            }}
          />
        )}
      </Field>
      <button className="btn primary" type="submit" disabled={save.isPending}>Save</button>
      <button className="btn" type="button" onClick={props.onDone}>Cancel</button>
      {save.error && <p className="error">{save.error.message}</p>}
    </form>
  );
}
