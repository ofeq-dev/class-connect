import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { api, ok } from "../api";
import { useConfirm } from "../ui/confirm";
import { Actions, Dialog } from "../ui/Dialog";
import { ErrorMessage, Field, useFormErrors } from "../ui/fields";
import { FileDrop } from "../ui/FileDrop";
import { Plate } from "../ui/marks";
import { ErrorPage, Page } from "../ui/Page";
import { EditIcon, ResetIcon, TrashIcon } from "./icons";
import { AccountMenu, CourseMenu } from "./menus";
import { useCourse, useCourseLive, useRoster } from "./queries";
import { CLAIM_FILTERS, filterRoster, rosterCount, type ClaimFilter } from "./roster";

type Report = { added: number; alreadyOnRoster: number; problems: { line: number; reason: string; raw: string }[] };
type Entry = NonNullable<ReturnType<typeof useRoster>["data"]>[number];

/** The Roster: the Students wide in the main column, Import and Add Student to the side. */
export function RosterPage() {
  const { courseId = "" } = useParams();
  useCourseLive(courseId);
  const course = useCourse(courseId);
  const roster = useRoster(courseId);
  const [adding, setAdding] = useState(false);
  const homeworkOnly = course.data?.homeworkOnly ?? false;
  if (course.error) return <ErrorPage error={course.error} backTo="/lecturer" backLabel="Your Courses" />;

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

      <div className="side-page">
        <Students courseId={courseId} entries={roster.data} error={roster.error} homeworkOnly={homeworkOnly} />
        <aside className="side-col" aria-label="Import and Add Student">
          {course.data && <ImportSection courseId={courseId} homeworkOnly={homeworkOnly} />}
          <section className="rack" aria-labelledby="add-h">
            <Plate title={<span id="add-h">Add a Student</span>} />
            <div className="pad stack">
              <p>One at a time, for someone who joins late.</p>
              <div>
                <button type="button" className="btn primary" onClick={() => setAdding(true)}>Add Student</button>
              </div>
            </div>
          </section>
        </aside>
      </div>
      <StudentDialog open={adding} courseId={courseId} homeworkOnly={homeworkOnly} onClose={() => setAdding(false)} />
    </Page>
  );
}

function Students({
  courseId,
  entries,
  error,
  homeworkOnly,
}: {
  courseId: string;
  entries: Entry[] | undefined;
  error: Error | null;
  homeworkOnly: boolean;
}) {
  const confirm = useConfirm();
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: ["roster", Number(courseId)] });
  const routes = api.api.lecturer.courses[":courseId"].roster;
  const [text, setText] = useState("");
  const [claim, setClaim] = useState<ClaimFilter>("all");
  const [editing, setEditing] = useState<Entry | null>(null);

  const reset = useMutation({
    mutationFn: async (entryId: number) =>
      ok(await routes[":entryId"]["reset-claim"].$post({ param: { courseId, entryId: String(entryId) } })),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: async (entryId: number) => ok(await routes[":entryId"].$delete({ param: { courseId, entryId: String(entryId) } })),
    onSuccess: refresh,
  });

  const all = entries ?? [];
  const shown = filterRoster(all, { text, claim });
  const claimed = all.filter((e) => e.claimed).length;

  return (
    <section className="rack" aria-labelledby="students-h" aria-busy={!entries || undefined}>
      <Plate title={<span id="students-h">Students</span>}>
        {entries && <span className="meta num" role="status">{rosterCount(shown.length, all.length, homeworkOnly ? null : claimed)}</span>}
      </Plate>
      <div className="pad stack">
        {error && <p className="error" role="alert">{error.message}</p>}
        {entries && all.length === 0 && (
          <p className="empty">
            {homeworkOnly ? "Nobody on the Roster yet. Paste their names." : "Nobody on the Roster yet. Import a CSV or add Students one at a time."}
          </p>
        )}
        {all.length > 0 && (
          <div className="roster-filters">
            <Field label="Find a Student" className="grow">
              {(a11y) => (
                <input {...a11y} type="search" dir="auto" placeholder="Name or student ID" value={text} onChange={(e) => setText(e.target.value)} />
              )}
            </Field>
            {!homeworkOnly && (
              <div className="field">
                <span id="claim-filter">Claim</span>
                <div className="segs" role="group" aria-labelledby="claim-filter">
                  {CLAIM_FILTERS.map((f) => (
                    <button key={f.value} type="button" aria-pressed={claim === f.value} onClick={() => setClaim(f.value)}>
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
        {all.length > 0 && shown.length === 0 && <p className="empty">No Students match.</p>}
        {shown.length > 0 && (
          <table className="roster">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Student ID</th>
                {!homeworkOnly && <th scope="col">Claim</th>}
                <th scope="col"><span className="vh">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((e) => (
                <tr key={e.id}>
                  <td className="r-name"><b dir="auto">{e.name}</b></td>
                  <td className="r-id num">{e.studentId || <span className="meta">None</span>}</td>
                  {!homeworkOnly && (
                    <td className="r-claim">
                      {e.claimed ? (
                        <span className="tag">Claimed</span>
                      ) : (
                        <span className="meta">{e.studentId ? "Not claimed" : "Needs a student ID"}</span>
                      )}
                    </td>
                  )}
                  <td className="r-act">
                    <span className="tools">
                      <button className="icon-btn" aria-label={`Edit ${e.name}`} title="Edit" onClick={() => setEditing(e)}>
                        <EditIcon />
                      </button>
                      {e.claimed && !homeworkOnly && (
                        <button
                          className="icon-btn"
                          aria-label={`Reset ${e.name}’s Claim`}
                          title="Claim reset"
                          disabled={reset.isPending}
                          onClick={async () => {
                            const yes = await confirm({
                              title: `Reset ${e.name}’s Claim?`,
                              body: "Their phone stops working until they claim again. Their attendance is kept.",
                              action: "Reset Claim",
                            });
                            if (yes) reset.mutate(e.id);
                          }}
                        >
                          <ResetIcon />
                        </button>
                      )}
                      <button
                        className="icon-btn del"
                        aria-label={`Delete ${e.name}`}
                        title="Delete"
                        disabled={remove.isPending}
                        onClick={async () => {
                          const yes = await confirm({
                            title: `Delete ${e.name}${e.studentId && ` (${e.studentId})`}?`,
                            body: homeworkOnly
                              ? "Everything recorded for them is deleted too, including their Submissions and Reviews. This can’t be undone."
                              : "Their attendance, Comments, Poll votes, Submissions with their Reviews, and Help requests and offers " +
                              "are deleted too (anyone they were matched with for Help loses that match), and their phone stops " +
                              "working. This can’t be undone. To move them to a new phone, reset their Claim instead.",
                            action: "Delete Student",
                          });
                          if (yes) remove.mutate(e.id);
                        }}
                      >
                        <TrashIcon />
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {reset.error && <p className="error" role="alert">{reset.error.message}</p>}
        {remove.error && <p className="error" role="alert">{remove.error.message}</p>}
      </div>
      <StudentDialog open={editing !== null} courseId={courseId} homeworkOnly={homeworkOnly} entry={editing ?? undefined} onClose={() => setEditing(null)} />
    </section>
  );
}

function ImportSection({ courseId, homeworkOnly }: { courseId: string; homeworkOnly: boolean }) {
  const client = useQueryClient();
  const [names, setNames] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const importCsv = useMutation({
    mutationFn: async (csv: string) =>
      ok(await api.api.lecturer.courses[":courseId"].roster.import.$post({ param: { courseId }, json: { csv } })),
    onSuccess: (r) => {
      setReport(r);
      setNames("");
      return client.invalidateQueries({ queryKey: ["roster", Number(courseId)] });
    },
  });
  return (
    <section className="rack" aria-labelledby="import-h">
      <Plate title={<span id="import-h">{homeworkOnly ? "Paste names" : "Import"}</span>} />
      <div className="pad stack">
        {homeworkOnly ? (
          <form
            className="stack-form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (names.trim()) importCsv.mutate(names);
            }}
          >
            <Field label="Names, one on each line" hint="You can copy a column from Excel or Google Sheets. Student IDs are optional. Pasting again adds only new names.">
              {(a11y) => (
                <textarea {...a11y} dir="auto" rows={8} placeholder={"Dana Levi\nOmar Haddad"} value={names} onChange={(e) => setNames(e.target.value)} />
              )}
            </Field>
            <Actions start>
              <button type="submit" className="btn primary" disabled={!names.trim() || importCsv.isPending}>Add names</button>
            </Actions>
          </form>
        ) : (
          <FileDrop
            name="Roster CSV file"
            button="Choose CSV…"
            accept=".csv,text/csv,text/plain"
            disabled={importCsv.isPending}
            hint="Each Student’s student ID and name, with or without a header row. Importing again adds only new student IDs."
            sample="1001,Dana Levi"
            onFile={async (file) => importCsv.mutate(await file.text())}
          />
        )}
        {importCsv.isPending && <p role="status">Importing…</p>}
        {importCsv.error && <p className="error" role="alert">{importCsv.error.message}</p>}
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
      </div>
    </section>
  );
}

/** Add Student, or Edit one (name and student ID; their Claim and records stay). */
function StudentDialog(props: { open: boolean; courseId: string; homeworkOnly: boolean; entry?: Entry; onClose: () => void }) {
  return (
    <Dialog open={props.open} onClose={props.onClose} title={props.entry ? `Edit ${props.entry.name}` : "Add Student"}>
      {props.open && <StudentForm {...props} />}
    </Dialog>
  );
}

function StudentForm(props: { courseId: string; homeworkOnly: boolean; entry?: Entry; onClose: () => void }) {
  const client = useQueryClient();
  const [form, setForm] = useState({ studentId: props.entry?.studentId ?? "", name: props.entry?.name ?? "" });
  const routes = api.api.lecturer.courses[":courseId"].roster;
  const save = useMutation({
    mutationFn: async () =>
      props.entry
        ? ok(await routes[":entryId"].$patch({ param: { courseId: props.courseId, entryId: String(props.entry.id) }, json: form }))
        : ok(await routes.$post({ param: { courseId: props.courseId }, json: form })),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["roster", Number(props.courseId)] });
      props.onClose();
    },
  });
  const { errors, check, clear, fieldId } = useFormErrors<"studentId" | "name">();
  function submit(e: FormEvent) {
    e.preventDefault();
    const valid = check({
      studentId: !props.homeworkOnly && !form.studentId.trim() && "Enter the Student’s student ID.",
      name: !form.name.trim() && "Enter the Student’s name.",
    });
    if (valid) save.mutate();
  }
  const set = (key: "studentId" | "name") => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    clear(key);
  };
  return (
    <form className="stack-form" noValidate onSubmit={submit}>
      <Field label={props.homeworkOnly ? "Student ID (optional)" : "Student ID"} id={fieldId("studentId")} error={errors.studentId}>
        {(a11y) => <input {...a11y} type="text" inputMode="numeric" autoComplete="off" value={form.studentId} onChange={set("studentId")} />}
      </Field>
      <Field label="Name" id={fieldId("name")} error={errors.name}>
        {(a11y) => <input {...a11y} type="text" dir="auto" autoComplete="off" value={form.name} onChange={set("name")} />}
      </Field>
      {props.entry && !props.homeworkOnly && <p className="hint">Their Claim, attendance and Comments stay as they are.</p>}
      {save.error && (
        <p role="alert">
          <ErrorMessage>{save.error.message}</ErrorMessage>
        </p>
      )}
      <Actions>
        <button className="btn" type="button" onClick={props.onClose}>Cancel</button>
        <button className="btn primary" type="submit" disabled={save.isPending}>{props.entry ? "Save Student" : "Add Student"}</button>
      </Actions>
    </form>
  );
}
