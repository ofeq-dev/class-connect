import { useState, type FormEvent } from "react";
import { Time, wallClock } from "../Time";
import { Link, NavLink, Route, Routes, useLocation, useParams, useSearchParams } from "react-router";
import { checkInLine } from "../attendance";
import { ClockIcon, HourglassIcon, NextIcon, QrIcon, StopIcon, TickIcon } from "../ui/icons";
import { CountBadge } from "../ui/marks";
import { NotFound, usePageTitle } from "../ui/Page";
import { useLiveEvents } from "../live";
import { SummaryView } from "../markdown/SummaryView";
import { AssignmentPage } from "./AssignmentPage";
import { BackLink } from "./BackLink";
import { CommentTab, MineTab } from "./CommentTabs";
import { NewPollBanner, PollsTab, unvoted, useNewPollBanner } from "./PollsTab";
import { QrScanner } from "./QrScanner";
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

/** The first word of a name, for the plate: "Lena" for "Lena Ortiz". */
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** The Student app at /: the Course plate on top, the sheet, and four tabs along the bottom. */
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
      {/* The Course on a sign plate above every screen: the same top on every tab, so no heading is clipped. */}
      <header className="plate st-plate">
        <b dir="auto">{me.data.course.name}</b>
        <span dir="auto">{firstName(me.data.me.name)}</span>
      </header>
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
      {session ? (
        <>
          <h1 className="bd-title">Today’s Session</h1>
          <p className="bd-when">
            {longDate(session.date)}, <Time at={wallClock(session.date, session.start)} /> to{" "}
            <Time at={wallClock(session.date, session.end)} />
          </p>
          {me.checkIn && <CheckInLine checkIn={me.checkIn} name={me.me.name} start={wallClock(session.date, session.start)} />}
        </>
      ) : (
        <>
          <h1 className="bd-title">No Session today</h1>
          <p className="bd-when">{longDate(me.today)}</p>
        </>
      )}
      <OpenPolls />
      <section className="st-sec" aria-labelledby="st-comment">
        <h2 className="st-h2" id="st-comment">Comment</h2>
        <Link className="qa" to="/comment">
          <b>{me.session ? "Comment on today’s Session" : "Comment to the Lecturer"}</b>
          <span>With your name or anonymously</span>
        </Link>
      </section>
      <Assignments />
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
    <section className="st-sec" aria-labelledby="st-polls">
      <h2 className="st-h2" id="st-polls">Polls</h2>
      <Link className="qa" to="/polls">
        <b>{open === 1 ? "1 open Poll" : `${open} open Polls`}</b>
        {waiting ? <span className="tag todo">Not voted yet</span> : <span>You’ve voted</span>}
      </Link>
    </section>
  );
}

/** One icon per Check-in state: never an empty box that reads as a checkbox. */
const CHECK_IN_ICON = {
  "not-opened": ClockIcon,
  open: QrIcon,
  pending: HourglassIcon,
  held: HourglassIcon,
  closed: StopIcon,
  present: TickIcon,
} as const;

/** Today's one Check-in spot: a readout once checked in; otherwise an icon, what it means and what to do. */
function CheckInLine({ checkIn, name, start }: { checkIn: NonNullable<Me["checkIn"]>; name: string; start: Date }) {
  const line = checkInLine(checkIn);
  if (checkIn.status === "present" && checkIn.at) {
    return (
      <div className="st-ci-ok" role="status">
        <div className="ro okro">
          <p className="lamp">You’re checked in</p>
          <p className="tm num">
            <Time at={checkIn.at} />
          </p>
          <dl>
            <dt>Session</dt>
            <dd className="num">
              Today <Time at={start} />
            </dd>
            <dt>Name</dt>
            <dd dir="auto">{name}</dd>
          </dl>
        </div>
        <p className="bd-when">{line.detail}</p>
      </div>
    );
  }
  const Icon = CHECK_IN_ICON[checkIn.status];
  return (
    <div className="st-ci" data-tone={line.tone} data-status={checkIn.status} role="status">
      <span className="st-ci-icon" aria-hidden="true">
        <Icon />
      </span>
      <div>
        <b>{line.title}</b>
        <span>{line.detail}</span>
      </div>
    </div>
  );
}

function Assignments() {
  const assignments = useStudentAssignments();
  if (!assignments.data?.length) return null;
  return (
    <section className="st-sec" aria-labelledby="st-assignments">
      <h2 className="st-h2" id="st-assignments">Assignments</h2>
      <ul aria-label="Assignments">
        {assignments.data.map((a) => (
          <li key={a.id}>
            <Link className="qa" to={`/assignments/${a.id}`}>
              <b dir="auto">{a.title}</b>
              <span>
                Due <Time at={a.dueAt} format="instant" />
                {" · "}
                {a.submitted ? "Handed in" : a.state !== "open" ? "Not handed in" : "To do"}
                {a.late && <span className="tag st-late">Late</span>}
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
    <section className="st-sec" aria-labelledby="st-summaries">
      <h2 className="st-h2" id="st-summaries">Session summaries</h2>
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
      <BackLink />
      {summary.isPending ? null : summary.error ? (
        <>
          <h1 className="bd-title">Summary not available</h1>
          <p className="empty">This summary isn’t available.</p>
        </>
      ) : (
        <>
          <p className="st-eyebrow">Session summary</p>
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

/**
 * The three words under a QR code, however they were typed: "Amber otter lamp", "amber-otter-lamp"
 * or the whole link. Null when it isn't three words.
 */
export function wordLinkFrom(typed: string): string | null {
  const words = typed
    .trim()
    .toLowerCase()
    .replace(/^(https?:\/\/)?[^/\s]+\//, "") // a pasted link: keep the path
    .split(/[^a-z]+/)
    .filter(Boolean);
  return words.length === 3 ? words.join("-") : null;
}

/**
 * The start page for a phone that isn't set up: scan the QR code (with the camera app, or the
 * scanner here), or type the three words under it.
 */
function Welcome() {
  usePageTitle("Welcome");
  const [search] = useSearchParams();
  const [scanning, setScanning] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(() =>
    search.get("link") === "unknown" ? "Those words don’t open a Session or a Poll. Check them on the board and try again." : null,
  );

  function go(e: FormEvent) {
    e.preventDefault();
    const words = wordLinkFrom(typed);
    if (!words) return setError("Type the three words under the QR code, such as amber otter lamp.");
    // A full page load: the server sends the words on to their Check-in or Poll.
    window.location.assign(`/${words}`);
  }

  return (
    <main className="flow">
      <p className="eyebrow">Class Connect</p>
      <h1>Scan the QR code on the board</h1>
      <p>
        Scan your Lecturer’s QR code with your phone camera. The first time, you’ll enter your student
        ID; after that, one scan checks you in.
      </p>
      <button type="button" className="btn primary big" onClick={() => setScanning(true)}>
        <QrIcon /> Scan QR code
      </button>
      <QrScanner open={scanning} onClose={() => setScanning(false)} />
      <form noValidate onSubmit={go} className="word-form">
        <label className="lbl" htmlFor="word-link">
          Or type the three words under the QR code
        </label>
        <div className="word-row">
          <input
            id="word-link"
            className="word-input"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="amber otter lamp"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setError(null);
            }}
            aria-invalid={!!error}
            aria-describedby={error ? "word-err" : undefined}
          />
          <button className="btn big" type="submit">
            Go
          </button>
        </div>
        {error && (
          <p className="err" id="word-err" role="alert">
            {error}
          </p>
        )}
      </form>
      <span className="grow" />
      {/* A full page load: the Lecturer app is its own route tree. */}
      <a className="lecturer-link" href="/lecturer">
        Lecturer sign-in <NextIcon />
      </a>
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
