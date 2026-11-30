import { useState } from "react";
import { Time, wallClock } from "../Time";
import { Link, NavLink, Route, Routes, useLocation, useParams } from "react-router";
import { checkInLine } from "../attendance";
import { CountBadge } from "../ui/marks";
import { NotFound, usePageTitle } from "../ui/Page";
import { useLiveEvents } from "../live";
import { SummaryView } from "../markdown/SummaryView";
import { AssignmentPage } from "./AssignmentPage";
import { CommentTab, MineTab } from "./CommentTabs";
import { NewPollBanner, PollsTab, unvoted, useNewPollBanner } from "./PollsTab";
import {
  longDate,
  useStudentAssignments,
  useStudentMe,
  useStudentPolls,
  useStudentSummaries,
  useStudentSummary,
} from "./queries";

const TABS = [
  { path: "/", key: "today", label: "Today" },
  { path: "/polls", key: "polls", label: "Polls" },
  { path: "/comment", key: "comment", label: "Comment" },
  { path: "/mine", key: "mine", label: "My comments" },
] as const;

type Me = Extract<NonNullable<ReturnType<typeof useStudentMe>["data"]>, { claimed: true }>;

/** The Student app at /: four ring-binder tabs, each with its own highlighter. */
export function StudentShell() {
  const me = useStudentMe();
  const claimed = me.data?.claimed === true;
  useLiveEvents(claimed ? "/api/student/events" : null);
  const { pathname } = useLocation();
  const polls = useStudentPolls(claimed);
  const newPoll = useNewPollBanner(polls.data, pathname === "/polls");
  const badge = unvoted(polls.data);

  if (me.isPending) return null;
  if (me.error) {
    return (
      <main className="flow">
        <Title parts={["Something went wrong"]} />
        <p className="eyebrow">Class Connect</p>
        <h1>Something went wrong</h1>
        <p className="err">{me.error.message}</p>
      </main>
    );
  }
  if (!me.data.claimed) return <Welcome />;

  const tab = TABS.find((t) => t.path === pathname)?.key ?? "today";
  return (
    <div className="binder" data-tab={tab}>
      <main className="page-sheet" key={pathname}>
        <Routes>
          <Route index element={<Today me={me.data} />} />
          <Route path="polls" element={<PollsTab />} />
          <Route path="comment" element={<CommentTab myName={me.data.me.name} today={me.data.today} />} />
          <Route path="mine" element={<MineTab />} />
          <Route path="assignments/:assignmentId" element={<AssignmentPage />} />
          <Route path="summaries/:sessionId" element={<SummaryRead />} />
          <Route path="*" element={<NotFound bare backTo="/" backLabel="Back to Today" />} />
        </Routes>
      </main>
      <nav className="tabbar" aria-label="Sections">
        {TABS.map((t) => (
          <NavLink key={t.key} to={t.path} end className="tab" data-k={t.key}>
            {t.label}
            {t.key === "polls" && badge > 0 && (
              <CountBadge count={badge} noun="Poll to vote on" plural="Polls to vote on" />
            )}
          </NavLink>
        ))}
      </nav>
      {newPoll.banner && <NewPollBanner poll={newPoll.banner} dismiss={newPoll.dismiss} />}
    </div>
  );
}

function Today({ me }: { me: Me }) {
  const { session } = me;
  usePageTitle("Today", me.course.name);
  return (
    <>
      <p className="bd-course">{me.course.name}</p>
      {session ? (
        <>
          <h1 className="bd-title">Today’s Session</h1>
          <p className="bd-when">
            {longDate(session.date)}, <Time at={wallClock(session.date, session.start)} /> to{" "}
            <Time at={wallClock(session.date, session.end)} />
          </p>
          {me.checkIn && <CheckInLine checkIn={me.checkIn} />}
        </>
      ) : (
        <>
          <h1 className="bd-title">No Session today</h1>
          <p className="bd-when">{longDate(me.today)}</p>
        </>
      )}
      <Assignments />
      <div className="quick">
        <OpenPolls />
        <Link className="qa" to="/comment">
          <b>{me.session ? "Comment on today’s Session" : "Comment to the Lecturer"}</b>
          <span>With your name or anonymously</span>
        </Link>
      </div>
      <Summaries />
      <p className="bd-who">
        This phone is set up for <b>{me.me.name}</b>.
      </p>
    </>
  );
}

/** Today's shortcut to the open Polls, while there are any. */
function OpenPolls() {
  const polls = useStudentPolls();
  const open = polls.data?.open.length ?? 0;
  if (!open) return null;
  const waiting = unvoted(polls.data);
  return (
    <Link className="qa" to="/polls">
      <b>{open === 1 ? "1 open poll" : `${open} open polls`}</b>
      <span>{waiting ? "Not voted yet" : "You’ve voted"}</span>
    </Link>
  );
}

const MARK = { ok: "✓", wait: "?", todo: "", bad: "!" } as const;

/** Today's one Check-in spot: checked in, waiting for the Lecturer, not yet, or closed. */
function CheckInLine({ checkIn }: { checkIn: NonNullable<Me["checkIn"]> }) {
  const line = checkInLine(checkIn);
  return (
    <div className="bd-check" data-tone={line.tone} role="status">
      <span className="bd-box" aria-hidden="true" key={line.tone}>
        {MARK[line.tone]}
      </span>
      <div>
        <b className={line.tone === "ok" ? "hl" : undefined}>{line.title}</b>
        <span>{line.detail}</span>
      </div>
    </div>
  );
}

function Assignments() {
  const assignments = useStudentAssignments();
  if (!assignments.data?.length) return null;
  return (
    <section className="hw-list">
      <h2 className="st-h2">Assignments</h2>
      <ul aria-label="Assignments">
        {assignments.data.map((a) => (
          <li key={a.id}>
            <Link className="qa" to={`/assignments/${a.id}`}>
              <b dir="auto">{a.title}</b>
              <span>
                Due <Time at={a.dueAt} format="instant" />
                {" · "}
                {a.submitted ? "Handed in" : a.state !== "open" ? "Not handed in" : "To do"}
                {a.late && <span className="hw-late">Late</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Published Session summaries, newest first; hidden until there is one. */
function Summaries() {
  const list = useStudentSummaries();
  if (!list.data?.length) return null;
  return (
    <section className="st-summaries">
      <h2 className="st-h2">Session summaries</h2>
      <div className="quick">
        {list.data.map((s) => (
          <Link key={s.sessionId} className="qa" to={`/summaries/${s.sessionId}`}>
            <b>{longDate(s.date)}</b>
            <span>Session at <Time at={wallClock(s.date, s.start)} /></span>
          </Link>
        ))}
      </div>
    </section>
  );
}

/** A plain read page for one published Session summary. */
function SummaryRead() {
  const sessionId = Number(useParams().sessionId);
  // The browser's language by default; the server falls back to the source when there's no translation.
  const [lang, setLang] = useState(() => navigator.language);
  const summary = useStudentSummary(sessionId, lang);
  usePageTitle("Session summary", summary.data && longDate(summary.data.date));
  return (
    <>
      <Link className="st-back" to="/">← Today</Link>
      {summary.isPending ? null : summary.error ? (
        <>
          <h1 className="bd-title">Summary not available</h1>
          <p className="empty">This summary isn’t available.</p>
        </>
      ) : (
        <>
          <p className="bd-course">Session summary</p>
          <h1 className="bd-title">{longDate(summary.data.date)}</h1>
          {summary.data.languages.length > 0 && (
            <label className="field">
              <span>Language</span>
              <select value={summary.data.language ?? ""} onChange={(e) => setLang(e.target.value)}>
                <option value="">Original</option>
                {summary.data.languages.map((l) => (
                  <option key={l} value={l}>{languageName(l)}</option>
                ))}
              </select>
            </label>
          )}
          <SummaryView markdown={summary.data.markdown} />
        </>
      )}
    </>
  );
}

function Welcome() {
  usePageTitle("Welcome");
  return (
    <main className="flow">
      <p className="eyebrow">Class Connect</p>
      <h1>Scan the QR code on the board</h1>
      <p>
        <b>Student?</b> Scan your Lecturer’s QR code with your phone camera. The first time, you’ll enter your student
        ID; after that, one scan checks you in.
      </p>
      <p>
        <b>Lecturer?</b> <a href="/lecturer">Sign in to Class Connect</a>
      </p>
      <span className="grow" />
      {/* A full page load: the Lecturer app is its own route tree. */}
      <a className="lecturer-link" href="/lecturer">Lecturer sign-in →</a>
    </main>
  );
}

/** Sets the page title from inside a branch that can't call the hook itself. */
function Title({ parts }: { parts: string[] }) {
  usePageTitle(...parts);
  return null;
}

/** "ar" → "العربية", in the language's own name where the browser knows it. */
function languageName(code: string): string {
  try {
    return new Intl.DisplayNames([code], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}
