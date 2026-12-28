import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { isOpen } from "../../shared/feedback";
import { api, ok } from "../api";
import { useArrivals } from "../motion";
import { Time, useNow } from "../Time";
import { useConfirm } from "../ui/confirm";
import { DateField } from "../ui/DateField";
import { Actions, Dialog } from "../ui/Dialog";
import { ErrorMessage, Field, useFormErrors } from "../ui/fields";
import { DownIcon, TickIcon } from "../ui/icons";
import { Facts } from "../ui/marks";
import { ErrorPage, Page } from "../ui/Page";
import { TIME_ERROR, TimeField } from "../ui/TimeField";
import { CommentCard, useSetStatus } from "./CommentsColumn";
import { checkedIn, plural, sessionGroups, sessionName, startLabel, summaryRows } from "./course-page";
import { EditIcon, TrashIcon } from "./icons";
import { CheckedTag } from "./HomeworkOnly";
import { AssignmentStateTag } from "./AssignmentStateTag";
import { AccountMenu, CourseMenu } from "./menus";
import {
  SUMMARY_STATE_LABEL,
  useAssignments,
  useComments,
  useCourse,
  useCourseLive,
  useRoster,
  useSessions,
  useSummaries,
} from "./queries";

type Session = NonNullable<ReturnType<typeof useSessions>["data"]>["sessions"][number];
type SessionTimes = { date: string; start: string; end: string };

/**
 * The Course page: Sessions (each with its Session summary once it has started) on the left,
 * Comments then Assignments on the right, under the Course's name and its Roster line. A Homework
 * only Course has just the Assignments.
 */
export function CoursePage() {
  const { courseId = "" } = useParams();
  useCourseLive(courseId);
  const course = useCourse(courseId);
  const roster = useRoster(courseId);
  if (course.error) return <ErrorPage error={course.error} backTo="/lecturer" backLabel="Your Courses" />;
  const students = roster.data?.length ?? 0;
  const claimed = roster.data?.filter((e) => e.claimed).length ?? 0;
  const homeworkOnly = course.data?.homeworkOnly;

  return (
    <Page title={[course.data?.name]} className="wide">
      <div className="rack" aria-busy={course.isPending || undefined}>
        <header className="topbar">
          <Link className="crumb" to="/lecturer">← Your Courses</Link>
          <CourseMenu courseId={courseId} />
          <AccountMenu />
        </header>
        <div className="c-head">
          <h1><span className="uline">{course.data?.name ?? "Course"}</span></h1>
          {roster.data && (
            <Link className="roster-line dots num" to={`/lecturer/courses/${courseId}/roster`}>
              {students === 0 ? (
                homeworkOnly ? "No Students yet: add their names" : "No Students yet: import the Roster"
              ) : homeworkOnly ? (
                plural(students, "Student")
              ) : (
                <Facts items={[plural(students, "Student"), plural(claimed, "phone claimed", "phones claimed")]} />
              )}
            </Link>
          )}
        </div>
        {homeworkOnly && <AssignmentsSection courseId={courseId} homeworkOnly />}
        {homeworkOnly === false && (
          <div className="split course">
            <div className="col-stack">
              <SessionsSection courseId={courseId} students={students} />
            </div>
            <div className="col-stack">
              <CommentsSection courseId={courseId} />
              <AssignmentsSection courseId={courseId} />
            </div>
          </div>
        )}
      </div>
    </Page>
  );
}

type SummaryRow = ReturnType<typeof summaryRows<Session, NonNullable<ReturnType<typeof useSummaries>["data"]>[number]>>[number];

function SessionsSection({ courseId, students }: { courseId: string; students: number }) {
  const sessions = useSessions(courseId);
  const summaries = useSummaries(courseId);
  const now = useNow();
  const [adding, setAdding] = useState(false);
  const data = sessions.data;
  const { todays, upcoming, past } = sessionGroups(data?.sessions ?? [], data?.today ?? "");
  // Each started Session's summary, shown on its own row.
  const summaryOf = new Map(summaryRows(summaries.data ?? [], data?.sessions ?? [], now).map((r) => [r.sessionId, r]));
  const toReview = past.filter((s) => summaryOf.get(s.id)?.needsYou).length;

  return (
    <section aria-labelledby="sessions-h" aria-busy={sessions.isPending || undefined}>
      <div className="plate">
        <h2 id="sessions-h">Sessions</h2>
        <button className="btn inv" onClick={() => setAdding(true)}>New Session</button>
      </div>
      <SessionDialog
        open={adding}
        courseId={courseId}
        initial={{ date: data?.today ?? "", start: "", end: "" }}
        onClose={() => setAdding(false)}
      />
      {sessions.error && <p className="pad error" role="alert">{sessions.error.message}</p>}

      {todays.map((s) => (
        <TodaySession key={s.id} courseId={courseId} session={s} students={students} summary={summaryOf.get(s.id)} />
      ))}

      {data && data.sessions.length === 0 && (
        <p className="pad empty">No Sessions yet. Add one for each time the Course meets.</p>
      )}
      {data && data.sessions.length > 0 && todays.length === 0 && <p className="pad empty">No Session today.</p>}

      {upcoming.length > 0 && (
        <>
          <h3 className="list-h" id="upcoming-h">Upcoming</h3>
          <ul className="dep" aria-labelledby="upcoming-h">
            {upcoming.map((s) => <SessionRow key={s.id} courseId={courseId} session={s} students={students} />)}
          </ul>
        </>
      )}

      {past.length > 0 && (
        // Open while a summary waits on the Lecturer, so it isn't hidden.
        <details className="past" open={toReview > 0 || undefined}>
          <summary>
            <DownIcon />
            Past Sessions{" "}
            <span className="num">
              {past.length}, last {sessionName(past[0]!)}
            </span>
            {toReview > 0 && <span className="tag todo">{plural(toReview, "summary", "summaries")} to review</span>}
          </summary>
          <ul className="dep" aria-label="Past Sessions">
            {past.map((s) => (
              <SessionRow key={s.id} courseId={courseId} session={s} students={students} summary={summaryOf.get(s.id)} />
            ))}
          </ul>
        </details>
      )}
      {summaries.error && <p className="pad error" role="alert">{summaries.error.message}</p>}
    </section>
  );
}

/**
 * Today's Session, the main card: Start Session (Return to Session once the Check-in window has
 * been opened) and a quieter Prepare, both to the live screen, which does the rest.
 */
function TodaySession({ courseId, session, students, summary }: { courseId: string; session: Session; students: number; summary?: SummaryRow }) {
  const live = `/lecturer/courses/${courseId}/sessions/${session.id}/live`;
  const count = checkedIn(session.headcount, students);
  const started = session.checkIn === "open" || session.checkIn === "closed";
  return (
    <div className="today">
      <p className="ro num">
        {session.start}
        <small>until {session.end}</small>
      </p>
      <div className="what">
        <p className={`status${session.checkIn === "open" ? "" : " off"}`}>
          {session.checkIn === "open" ? "Check-in open" : session.checkIn === "closed" ? "Check-in closed" : "Today"}
        </p>
        <h3 className="num">{sessionName(session)}</h3>
        <span>{started ? count : "Check-in opens when you start."}</span>
        {summary && <SummaryLink courseId={courseId} row={summary} />}
        <SessionTools courseId={courseId} session={session} />
      </div>
      <div className="go">
        <Link className="btn primary big" to={started ? live : `${live}?start=1`}>{startLabel(session.checkIn)}</Link>
        {!started && <Link className="link" to={`${live}?prepare=1`}>Prepare</Link>}
      </div>
    </div>
  );
}

function SessionRow({ courseId, session, students, summary }: { courseId: string; session: Session; students: number; summary?: SummaryRow }) {
  const [day] = sessionName(session).split(/ (?=\d\d:)/);
  const count = checkedIn(session.headcount, students);
  return (
    <li>
      <span className="d">{day}</span>
      <span className="tm num">{session.start}</span>
      <span className="e num dots"><Facts items={[`until ${session.end}`, ...(count ? [count] : [])]} /></span>
      <span className="sm-cell">{summary && <SummaryLink courseId={courseId} row={summary} />}</span>
      <SessionTools courseId={courseId} session={session} />
    </li>
  );
}

/** Words for a summary's state beside its Session; the ones waiting on the Lecturer get the yellow swipe. */
const SUMMARY_ROW_LABEL = { ...SUMMARY_STATE_LABEL, draft: "Review summary", failed: "Summary failed" } as const;

/** A started Session's summary: its state, linking to the Session summary page. */
function SummaryLink({ courseId, row }: { courseId: string; row: SummaryRow }) {
  const to = `/lecturer/courses/${courseId}/sessions/${row.sessionId}/summary`;
  const text = row.state === "published" ? "Summary shared" : row.needsYou ? SUMMARY_ROW_LABEL[row.state] : `Summary: ${SUMMARY_ROW_LABEL[row.state]}`;
  // The visible words first, so a voice user can say them; then which Session.
  const label = `${text}, ${sessionName(row.session)}`;
  return (
    <Link className="sum-link" to={to} aria-label={label}>
      {row.state === "published" ? (
        <span className="stamp done"><TickIcon />{text}</span>
      ) : row.needsYou ? (
        <span className="tag todo">{text}</span>
      ) : (
        text
      )}
    </Link>
  );
}

/** Edit (in a dialog) and Delete (confirmed) for one Session. */
function SessionTools({ courseId, session }: { courseId: string; session: Session }) {
  const confirm = useConfirm();
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const name = sessionName(session);
  const remove = useMutation({
    mutationFn: async () =>
      ok(
        await api.api.lecturer.courses[":courseId"].sessions[":sessionId"].$delete({
          param: { courseId, sessionId: String(session.id) },
        }),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: ["sessions"] }),
  });
  return (
    <>
    <span className="tools">
      <button className="icon-btn" aria-label={`Edit ${name}`} title="Edit" onClick={() => setEditing(true)}>
        <EditIcon />
      </button>
      <button
        className="icon-btn del"
        aria-label={`Delete ${name}`}
        title="Delete"
        onClick={async () => {
          const yes = await confirm({
            title: `Delete ${name}?`,
            body: "Students won’t see this Session in their timetable any more. This can’t be undone.",
            action: "Delete Session",
          });
          if (yes) remove.mutate();
        }}
      >
        <TrashIcon />
      </button>
      {remove.error && <span className="error" role="alert">{remove.error.message}</span>}
    </span>
      <SessionDialog
        open={editing}
        courseId={courseId}
        sessionId={session.id}
        title={`Edit ${name}`}
        initial={session}
        onClose={() => setEditing(false)}
      />
    </>
  );
}

/** New Session and Edit Session: the date picker and the two time fields, checked on submit. */
function SessionDialog(props: {
  open: boolean;
  courseId: string;
  sessionId?: number;
  title?: string;
  initial: SessionTimes;
  onClose: () => void;
}) {
  return (
    <Dialog open={props.open} onClose={props.onClose} title={props.title ?? "New Session"}>
      {/* Mounted only while open, so each opening starts from the Session's own times. */}
      {props.open && <SessionForm {...props} />}
    </Dialog>
  );
}

function SessionForm(props: { courseId: string; sessionId?: number; initial: SessionTimes; onClose: () => void }) {
  const client = useQueryClient();
  const [form, setForm] = useState<SessionTimes>({ date: props.initial.date, start: props.initial.start, end: props.initial.end });
  const save = useMutation({
    mutationFn: async () => {
      const courses = api.api.lecturer.courses[":courseId"];
      return props.sessionId
        ? ok(await courses.sessions[":sessionId"].$patch({
            param: { courseId: props.courseId, sessionId: String(props.sessionId) },
            json: form,
          }))
        : ok(await courses.sessions.$post({ param: { courseId: props.courseId }, json: form }));
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["sessions"] });
      props.onClose();
    },
  });
  // What's typed in each time field, so an empty field and a wrong one get different messages.
  const [typed, setTyped] = useState({ start: props.initial.start, end: props.initial.end });
  const { errors, check, clear, fieldId } = useFormErrors<"date" | "start" | "end">();
  const timeRule = (key: "start" | "end", label: string) =>
    !typed[key].trim() ? `Enter the time the Session ${label}.` : !form[key] ? TIME_ERROR : null;

  function submit(e: FormEvent) {
    e.preventDefault();
    const valid = check({
      date: !form.date && "Choose the Session’s date.",
      start: timeRule("start", "starts"),
      end: timeRule("end", "ends") ?? (form.start && form.end && form.end <= form.start ? "The Session must end after it starts." : null),
    });
    if (valid) save.mutate();
  }
  const setTime = (key: "start" | "end") => (value: string, raw: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setTyped((t) => ({ ...t, [key]: raw }));
    clear(key);
  };

  return (
    <form className="session-form" noValidate onSubmit={submit}>
      <Field label="Date" id={fieldId("date")} error={errors.date}>
        {(a11y) => (
          <DateField
            id={a11y.id}
            labelledBy={`${a11y.id}-label`}
            invalid={!!errors.date}
            describedBy={a11y["aria-describedby"]}
            value={form.date}
            onChange={(date) => {
              setForm((f) => ({ ...f, date }));
              clear("date");
            }}
          />
        )}
      </Field>
      <div className="times">
        <Field label="Starts" id={fieldId("start")} error={errors.start}>
          {(a11y) => <TimeField {...a11y} value={form.start} onChange={setTime("start")} stepFrom="09:00" />}
        </Field>
        <Field label="Ends" id={fieldId("end")} error={errors.end}>
          {(a11y) => <TimeField {...a11y} value={form.end} onChange={setTime("end")} stepFrom={form.start || "10:30"} />}
        </Field>
      </div>
      <p className="hint">Times are 24-hour. ↑ and ↓ change them by 5 minutes.</p>
      {save.error && (
        <p role="alert">
          <ErrorMessage>{save.error.message}</ErrorMessage>
        </p>
      )}
      <Actions>
        <button className="btn" type="button" onClick={props.onClose}>Cancel</button>
        <button className="btn primary" type="submit" disabled={save.isPending}>
          {props.sessionId ? "Save Session" : "Add Session"}
        </button>
      </Actions>
    </form>
  );
}

/** Open Comments, pinned first, with the same controls as the live screen. */
function CommentsSection({ courseId }: { courseId: string }) {
  const comments = useComments(courseId);
  const setStatus = useSetStatus(courseId);
  const open = comments.data?.filter((c) => isOpen(c.status)) ?? [];
  const pinned = open.filter((c) => c.status === "pinned");
  const shown = [...pinned, ...open.filter((c) => c.status !== "pinned")].slice(0, 5);
  const isNew = useArrivals(comments.data && shown.map((c) => c.id));
  const all = `/lecturer/courses/${courseId}/comments`;
  return (
    <section aria-labelledby="comments-h" aria-busy={comments.isPending || undefined}>
      <div className="plate">
        <h2 id="comments-h">Comments</h2>
        {comments.data && comments.data.length > 0 && (
          <Link className="link" to={all}>All {comments.data.length}</Link>
        )}
      </div>
      <div className="pad stack">
        {comments.data?.length === 0 && (
          <p className="empty">No Comments yet. Students send them from the Comment tab on their phones.</p>
        )}
        {comments.data && comments.data.length > 0 && (
          <p className="num">
            {open.length === 0 ? "No open Comments." : `${plural(open.length, "open Comment")}${pinned.length > 0 ? `, ${pinned.length} pinned` : ""}.`}
          </p>
        )}
        <div className="cm-list" role="group" aria-label="Open Comments">
          {shown.map((c) => (
            <CommentCard
              key={c.id}
              c={c}
              showDate
              aged
              fresh={isNew(c.id)}
              act={(status) => setStatus.mutate({ before: [{ id: c.id, status: c.status }], status })}
            />
          ))}
        </div>
        {open.length > shown.length && (
          <Link className="more" to={all}>{open.length - shown.length} more open</Link>
        )}
        {comments.error && <p className="error" role="alert">{comments.error.message}</p>}
        {setStatus.error && <p className="error" role="alert">{setStatus.error.message}</p>}
        {setStatus.toast}
      </div>
    </section>
  );
}

function AssignmentsSection({ courseId, homeworkOnly }: { courseId: string; homeworkOnly?: boolean }) {
  const assignments = useAssignments(courseId);
  return (
    <section aria-labelledby="assignments-h" aria-busy={assignments.isPending || undefined}>
      <div className="plate">
        <h2 id="assignments-h">Assignments</h2>
        <Link className="btn inv" to={`/lecturer/courses/${courseId}/assignments/new`}>New Assignment</Link>
      </div>
      <div className="pad">
        {assignments.data?.length === 0 && (
          <p className="empty">
            {homeworkOnly
              ? "No Assignments yet. Create one, add each Student’s work, and get a draft Review of it."
              : "No Assignments yet. Set one with 3–5 Criteria and Students hand in from their phones."}
          </p>
        )}
        <ul className="rowlist" aria-labelledby="assignments-h">
          {assignments.data?.map((a) => (
            <li key={a.id}>
              <span>
                <Link to={`/lecturer/courses/${courseId}/assignments/${a.id}`}><b>{a.title}</b></Link>
                <br />
                <span className="meta num">
                  Due <Time at={a.dueAt} format="instant" />.{" "}
                  {a.reviewing && a.reviewRun
                    ? `Drafting Reviews ${a.reviewRun.done} of ${a.reviewRun.total}`
                    : a.state === "ready-to-share" && !homeworkOnly
                      ? `${a.checked.checked} of ${a.checked.of} checked`
                      : `${a.submissionCount} handed in`}
                </span>
              </span>
              {homeworkOnly ? <CheckedTag {...a.checked} /> : <AssignmentStateTag state={a.state} />}
            </li>
          ))}
        </ul>
        {assignments.error && <p className="error" role="alert">{assignments.error.message}</p>}
      </div>
    </section>
  );
}
