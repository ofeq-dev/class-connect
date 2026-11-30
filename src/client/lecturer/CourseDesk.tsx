import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { isOpen, openByTopic } from "../../shared/feedback";
import { ErrorPage, Page } from "../ui/Page";
import { api, ok } from "../api";
import { useArrivals } from "../motion";
import { Time, wallClock } from "../Time";
import { DateField } from "../ui/DateField";
import { escapeTo, Field, useFormErrors } from "../ui/fields";
import { TIME_ERROR, TimeField } from "../ui/TimeField";
import { EditIcon, TrashIcon } from "./icons";
import { AttendanceSheetItem } from "./AttendanceSheetItem";
import { CommentCard, useSetStatus } from "./CommentsColumn";
import { DiagnosticsItem } from "./DiagnosticsItem";
import { LlmUsage } from "./LlmUsage";
import { Menu } from "../ui/Menu";
import { useProjectorLink, useProjectorWindow } from "./projectorWindow";
import { useConfirm } from "../ui/confirm";
import { CountBadge } from "../ui/marks";
import { topicGroups } from "../ui/TopicSelect";
import { AssignmentStateTag } from "./AssignmentStateTag";
import {
  formatDate,
  SUMMARY_STATE_LABEL,
  useAssignments,
  useCourse,
  useCourseLive,
  useComments,
  useRoster,
  useSessions,
  useSummaries,
  useTopics,
} from "./queries";

interface Session {
  id: number;
  date: string;
  start: string;
  end: string;
  /** Students attending, once the Session is held (dated today or earlier). */
  headcount: number | null;
}

const headcountText = (n: number | null) => (n === null ? null : `${n} here`);

export function CourseDesk() {
  const { courseId = "" } = useParams();
  useCourseLive(courseId);
  const course = useCourse(courseId);
  const roster = useRoster(courseId);

  if (course.error) return <ErrorPage error={course.error} backTo="/lecturer" backLabel="Your Courses" />;
  const claimed = roster.data?.filter((e) => e.claimed).length ?? 0;

  return (
    <Page title={[course.data?.name]}>
      <header className="top">
        <div className="top-stack">
          <Link className="crumb" to="/lecturer">← Your Courses</Link>
          <h1 className="title">{course.data?.name ?? "Course"}</h1>
        </div>
        <LlmUsage />
        <Menu label="Course">
          <Link to={`/lecturer/courses/${courseId}/roster`}>Roster</Link>
          <Link to={`/lecturer/courses/${courseId}/topics`}>Topics</Link>
          <Link to={`/lecturer/courses/${courseId}/comments`}>All comments</Link>
          <Link to={`/lecturer/courses/${courseId}/settings`}>Course settings</Link>
          <AttendanceSheetItem courseId={courseId} />
          <DiagnosticsItem />
        </Menu>
      </header>

      <div className="desk">
        <div className="desk-col">
          <SessionsSection courseId={courseId} />
          <AssignmentsSection courseId={courseId} />
        </div>
        <div className="desk-col">
          <CommentsSection courseId={courseId} />
          <ProjectorSection courseId={courseId} />
        </div>
        <div className="desk-col">
          <SummariesSection courseId={courseId} />
          <section className="sec" data-s="ros">
          <div className="sec-head">
            <h2><span className="hl">Roster</span></h2>
            <Link className="btn" to={`/lecturer/courses/${courseId}/roster`}>Open</Link>
          </div>
          {roster.data &&
            (roster.data.length === 0 ? (
              <p className="empty">No Students yet. Import the Roster CSV to list everyone enrolled.</p>
            ) : (
              <p>
                <b className="num">{roster.data.length}</b> Students, <b className="num">{claimed}</b> with a
                claimed phone.
              </p>
            ))}
          </section>
        </div>
      </div>
    </Page>
  );
}

function SessionsSection({ courseId }: { courseId: string }) {
  const sessions = useSessions(courseId);
  const [adding, setAdding] = useState(false);
  const [showPast, setShowPast] = useState(false);
  const data = sessions.data;
  const today = data?.today ?? "";
  const todays = data?.sessions.filter((s) => s.date === today) ?? [];
  const upcoming = data?.sessions.filter((s) => s.date > today) ?? [];
  const past = (data?.sessions.filter((s) => s.date < today) ?? []).reverse();

  return (
    <section className="sec" data-s="att">
      <div className="sec-head">
        <h2><span className="hl">Sessions</span></h2>
        {!adding && <button className="btn" onClick={() => setAdding(true)}>+ Session</button>}
      </div>
      {adding && <SessionForm courseId={courseId} initial={{ date: today, start: "", end: "" }} onDone={() => setAdding(false)} />}

      {todays.map((s) => <TodaySession key={s.id} courseId={courseId} session={s} />)}

      {data && data.sessions.length === 0 && !adding && (
        <p className="empty">No Sessions yet. Add one for each time the Course meets.</p>
      )}

      {upcoming.length > 0 && (
        <ul className="list" aria-label="Upcoming Sessions">
          {upcoming.map((s) => <SessionRow key={s.id} courseId={courseId} session={s} />)}
        </ul>
      )}

      {past.length > 0 && (
        <>
          <button className="more" onClick={() => setShowPast(!showPast)}>
            {showPast ? "▾" : "▸"} Past Sessions ({past.length})
          </button>
          {showPast && (
            <ul className="list" aria-label="Past Sessions">
              {past.map((s) => <SessionRow key={s.id} courseId={courseId} session={s} />)}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

/** Open Comments at a glance, pinned first, with the same actions as the all-comments screen. */
function CommentsSection({ courseId }: { courseId: string }) {
  const comments = useComments(courseId);
  const setStatus = useSetStatus(courseId);
  const open = comments.data?.filter((c) => isOpen(c.status)) ?? [];
  const pinned = open.filter((c) => c.status === "pinned");
  const topics = useTopics(courseId, true);
  // Open Comments per Topic, in the Topics' group order (Sessions, then Course & other Topics).
  const order = new Map(topics.data?.map((x, i) => [x.id, { i, kind: x.kind }]));
  const perTopic = openByTopic(open)
    .map((t) => ({ ...t, kind: order.get(t.topicId)?.kind ?? "named", i: order.get(t.topicId)?.i ?? Infinity }))
    .sort((a, b) => a.i - b.i);
  const shown = [...pinned, ...open.filter((c) => c.status !== "pinned")].slice(0, 5);
  const isNew = useArrivals(comments.data && shown.map((c) => c.id));
  return (
    <section className="sec" data-s="cm">
      <div className="sec-head">
        <h2><span className="hl">Comments</span></h2>
        <Link className="btn" to={`/lecturer/courses/${courseId}/comments`}>All comments</Link>
      </div>
      {comments.data?.length === 0 && (
        <p className="empty">No Comments yet. Students send them from the Comment tab on their phones.</p>
      )}
      {comments.data && comments.data.length > 0 && (
        <p>
          <b className="num">{open.length}</b> open{pinned.length > 0 && <>, <b className="num">{pinned.length}</b> pinned</>}, of{" "}
          <span className="num">{comments.data.length}</span> in all.
        </p>
      )}
      {perTopic.length > 0 && (
        <p className="row" aria-label="Open Comments per Topic">
          {topicGroups(perTopic).map((g) => (
            <span key={g.label} className="filter-group" role="group" aria-label={g.label}>
              <span className="filter-label" aria-hidden="true">{g.label}</span>
              {g.items.map((t) => (
                <span key={t.topicId} className="chip c-mute">
                  {t.name}
                  <CountBadge count={t.open} noun="open Comment" />
                </span>
              ))}
            </span>
          ))}
        </p>
      )}
      <div className="cm-list" aria-label="Open Comments">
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
        <Link className="more" to={`/lecturer/courses/${courseId}/comments`}>
          {open.length - shown.length} more open
        </Link>
      )}
      {comments.error && <p className="error">{comments.error.message}</p>}
      {setStatus.error && <p className="error">{setStatus.error.message}</p>}
      {setStatus.toast}
    </section>
  );
}

function SummariesSection({ courseId }: { courseId: string }) {
  const sessions = useSessions(courseId);
  const summaries = useSummaries(courseId);
  const client = useQueryClient();
  const retry = useMutation({
    mutationFn: async (sessionId: number) =>
      ok(
        await api.api.lecturer.courses[":courseId"].sessions[":sessionId"].summary.retry.$post({
          param: { courseId, sessionId: String(sessionId) },
        }),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: ["summaries"] }),
  });
  const byId = new Map(sessions.data?.sessions.map((s) => [s.id, s]));
  const rows = [...(summaries.data ?? [])].reverse(); // newest Session first

  return (
    <section className="sec" data-s="sum">
      <div className="sec-head">
        <h2><span className="hl">Session summaries</span></h2>
      </div>
      {summaries.data && rows.length === 0 && <p className="empty">Add a Session to summarise it.</p>}
      <ul className="list" aria-label="Session summaries">
        {rows.map((row) => {
          const s = byId.get(row.sessionId);
          if (!s) return null;
          return (
            <li key={row.sessionId}>
              <Link className="grow" to={`/lecturer/courses/${courseId}/sessions/${row.sessionId}/summary`}>
                <b>{formatDate(s.date)}</b> <SessionClock date={s.date} start={s.start} />
              </Link>
              <span className={`chip ${row.state === "failed" ? "c-warn" : row.state === "draft" ? "c-ok" : "c-mute"}`}>
                {SUMMARY_STATE_LABEL[row.state]}
              </span>
              {row.state === "failed" && (
                <button className="btn" disabled={retry.isPending} onClick={() => retry.mutate(row.sessionId)}>
                  Retry
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {retry.error && <p className="error">{retry.error.message}</p>}
    </section>
  );
}

function AssignmentsSection({ courseId }: { courseId: string }) {
  const assignments = useAssignments(courseId);
  return (
    <section className="sec" data-s="hw">
      <div className="sec-head">
        <h2><span className="hl">Assignments</span></h2>
        <Link className="btn" to={`/lecturer/courses/${courseId}/assignments/new`}>+ Assignment</Link>
      </div>
      {assignments.data?.length === 0 && (
        <p className="empty">No Assignments yet. Set one with 3–5 Criteria and Students hand in from their phones.</p>
      )}
      <ul className="list" aria-label="Assignments">
        {assignments.data?.map((a) => (
          <li key={a.id}>
            <Link className="grow" to={`/lecturer/courses/${courseId}/assignments/${a.id}`}>
              <b>{a.title}</b> <span className="muted">due <Time className="num" at={a.dueAt} format="instant" /></span>
            </Link>
            <span className="muted small num">
              {a.reviewing && a.reviewRun
                ? `Drafting Reviews ${a.reviewRun.done} of ${a.reviewRun.total}`
                : a.state === "ready-to-share"
                  ? `${a.checked.checked} of ${a.checked.of} checked`
                  : `${a.submissionCount} handed in`}
            </span>
            <AssignmentStateTag state={a.state} />
          </li>
        ))}
      </ul>
      {assignments.error && <p className="error">{assignments.error.message}</p>}
    </section>
  );
}

/** Edit and delete (confirmed) for one Session, shared by Today's block and the Session rows. */
function useSessionActions(courseId: string, session: Session) {
  const confirm = useConfirm();
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const remove = useMutation({
    mutationFn: async () =>
      ok(
        await api.api.lecturer.courses[":courseId"].sessions[":sessionId"].$delete({
          param: { courseId, sessionId: String(session.id) },
        }),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: ["sessions"] }),
  });
  const form = (
    <SessionForm courseId={courseId} sessionId={session.id} initial={session} onDone={() => setEditing(false)} />
  );
  const buttons = (
    <>
      <button className="ib" aria-label="Edit Session" title="Edit" onClick={() => setEditing(true)}>
        <EditIcon />
      </button>
      <button
        className="ib bad"
        aria-label="Delete Session"
        title="Delete"
        onClick={async () => {
          const yes = await confirm({
            title: `Delete ${formatDate(session.date)} ${session.start}?`,
            body: "Students won’t see this Session in their timetable any more. This can’t be undone.",
            action: "Delete Session",
          });
          if (yes) remove.mutate();
        }}
      >
        <TrashIcon />
      </button>
    </>
  );
  return { editing, form, buttons, error: remove.error };
}

function TodaySession({ courseId, session }: { courseId: string; session: Session }) {
  const { editing, form, buttons, error } = useSessionActions(courseId, session);
  if (editing) return <div className="today">{form}</div>;
  return (
    <div className="today">
      <span className="muted small">Today</span>
      <span className="when"><SessionClock className="" date={session.date} start={session.start} end={session.end} /></span>
      <div className="row">
        <Link className="btn primary" to={`/lecturer/courses/${courseId}/sessions/${session.id}/live`}>Open live console</Link>
        <span className="grow muted small num">{headcountText(session.headcount)}</span>
        {buttons}
      </div>
      {error && <p className="error">{error.message}</p>}
    </div>
  );
}

function SessionRow({ courseId, session }: { courseId: string; session: Session }) {
  const { editing, form, buttons, error } = useSessionActions(courseId, session);
  if (editing) return <li>{form}</li>;
  return (
    <li>
      <span className="grow">
        <b>{formatDate(session.date)}</b> <SessionClock date={session.date} start={session.start} end={session.end} />
      </span>
      {session.headcount !== null && <span className="muted small num">{headcountText(session.headcount)}</span>}
      {buttons}
      {error && <p className="error">{error.message}</p>}
    </li>
  );
}

/** A Session's start (and end) on its date, with the relative-time tooltips. */
function SessionClock(props: { date: string; start: string; end?: string; className?: string }) {
  return (
    <span className={`num ${props.className ?? "muted"}`}>
      <Time at={wallClock(props.date, props.start)} />
      {props.end && <>–<Time at={wallClock(props.date, props.end)} /></>}
    </span>
  );
}

function SessionForm(props: {
  courseId: string;
  sessionId?: number;
  initial: { date: string; start: string; end: string };
  onDone: () => void;
}) {
  const client = useQueryClient();
  const [form, setForm] = useState(props.initial);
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
      props.onDone();
    },
  });
  // What's typed in each time field, so an empty field and a wrong one get different messages.
  const [typed, setTyped] = useState({ start: props.initial.start, end: props.initial.end });
  const { errors, check, clear, fieldId } = useFormErrors<"date" | "start" | "end">();
  const timeRule = (key: "start" | "end", label: string) =>
    !typed[key].trim() ? `Enter the time the Session ${label}.` : !form[key] ? TIME_ERROR : null;

  function submit(e: FormEvent) {
    e.preventDefault();
    const ok = check({
      date: !form.date && "Choose the Session’s date.",
      start: timeRule("start", "starts"),
      end: timeRule("end", "ends") ?? (form.start && form.end && form.end <= form.start ? "The Session must end after it starts." : null),
    });
    if (ok) save.mutate();
  }
  const setTime = (key: "start" | "end") => (value: string, raw: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setTyped((t) => ({ ...t, [key]: raw }));
    clear(key);
  };

  return (
    <form className="session-form" noValidate onSubmit={submit} onKeyDown={escapeTo(props.onDone)}>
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
      {save.error && <p className="error" role="alert">{save.error.message}</p>}
      <div className="actions">
        <button className="btn" type="button" onClick={props.onDone}>Cancel</button>
        <button className="btn primary" type="submit" disabled={save.isPending}>{props.sessionId ? "Save Session" : "Add Session"}</button>
      </div>
    </form>
  );
}

/**
 * The Course's Projector window link: open it on the laptop's second display or set it up once on a
 * classroom PC. "New link" replaces it, and the old one stops working (say, after it was shared).
 */
function ProjectorSection({ courseId }: { courseId: string }) {
  const { projector, url, copied, copy, renew, makeNew } = useProjectorLink(courseId);
  const { openWindow } = useProjectorWindow(projector.data?.secret);

  return (
    <section className="sec" data-s="att">
      <div className="sec-head">
        <h2><span className="hl">Projector window</span></h2>
      </div>
      <p className="notice">
        Shows the QR code and live count to the room, with no sign-in. Open it on the projector display or keep it on a
        classroom PC.
      </p>
      {projector.error && <p className="error">{projector.error.message}</p>}
      {projector.data && (
        <>
          <input className="linkbox" type="text" readOnly value={url} aria-label="Projector link" onFocus={(e) => e.target.select()} />
          <div className="row">
            <button type="button" className="btn sm" onClick={() => void copy()}>
              {copied ? "Copied" : "Copy link"}
            </button>
            <button type="button" className="btn sm" onClick={openWindow}>
              Open
            </button>
            <button type="button" className="btn sm" disabled={renew.isPending} onClick={makeNew}>
              {renew.isPending ? "Making…" : "New link"}
            </button>
          </div>
        </>
      )}
      {renew.error && <p className="error" role="alert">{renew.error.message}</p>}
    </section>
  );
}
