import { clockTime } from "../time";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useConfirm } from "../ui/confirm";
import { ErrorPage, Page } from "../ui/Page";
import { api, ok } from "../api";
import { AttendanceColumn } from "./AttendanceColumn";
import { CommentsColumn } from "./CommentsColumn";
import { PollColumn } from "./PollColumn";
import { AccountMenu, CourseMenu } from "./menus";
import { ProjectorControl } from "./ProjectorControl";
import { formatDate, useCourse, useCourseLive } from "./queries";

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** YYYY-MM-DD for the browser's own today. */
const localToday = (now: Date) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

/**
 * The live Session screen: the departure-board header (the time, the Course and Session, and the
 * projector), then Attendance | Comments | Poll.
 *
 * Arriving from the Course page: `?start=1` (Start Session) opens the Check-in window and the
 * projector window; `?prepare=1` (Prepare) opens neither. Either is dropped from the address once
 * handled, so a reload doesn't open Check-in again.
 */
export function LiveConsole() {
  const { courseId = "", sessionId = "" } = useParams();
  const [search, setSearch] = useSearchParams();
  const [start] = useState(() => search.get("start") === "1");
  useCourseLive(courseId);
  const course = useCourse(courseId);
  const session = useQuery({
    queryKey: ["session", Number(sessionId)],
    queryFn: async () =>
      ok(await api.api.lecturer.courses[":courseId"].sessions[":sessionId"].$get({ param: { courseId, sessionId } })),
  });
  const now = useClock();

  const arrived = useCallback(() => {
    setSearch(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("start");
        next.delete("prepare");
        return next;
      },
      { replace: true },
    );
  }, [setSearch]);
  useEffect(() => {
    if (!start && search.has("prepare")) arrived();
  }, [start, search, arrived]);

  if (session.error) return <ErrorPage error={session.error} backTo={`/lecturer/courses/${courseId}`} backLabel={course.data?.name ?? "Back to the Course"} />;
  const s = session.data;
  const today = s?.date === localToday(now);

  return (
    <Page title={[s ? `${formatDate(s.date)} ${s.start}` : "Live Session", course.data?.name]} className="wide live-page">
      <nav className="live-top" aria-label="Course">
        <Link className="crumb" to={`/lecturer/courses/${courseId}`}>← {course.data?.name ?? "Course"}</Link>
        {s && <EndSession courseId={courseId} sessionId={sessionId} name={`${formatDate(s.date)} ${s.start}`} />}
        <CourseMenu courseId={courseId} />
        <AccountMenu />
      </nav>
      <header className="departures on-ink">
        <p className="ro clock num" aria-label={`Time now ${clockTime(now)}`}>
          {clockTime(now)}
        </p>
        <div className="dep-what">
          {today && <span className="stamp live">Live</span>}
          <h1>
            <b>{course.data?.name ?? "Live Session"}</b>
            {s && (
              <span className="when num">
                <span className="nowrap">{today ? "Today" : formatDate(s.date)}</span>{" "}
                <span className="nowrap">
                  {s.start}–{s.end}
                </span>
              </span>
            )}
          </h1>
        </div>
        <ProjectorControl courseId={courseId} openOnArrival={start} />
      </header>
      <div className="split live">
        <AttendanceColumn key={sessionId} courseId={courseId} sessionId={sessionId} openOnArrival={start} onArrived={arrived} />
        <CommentsColumn courseId={courseId} sessionId={sessionId} />
        <PollColumn key={sessionId} courseId={courseId} sessionId={sessionId} />
      </div>
    </Page>
  );
}

/**
 * End Session: closes the Check-in window and the open Poll and clears the projector, then goes
 * back to the Course page. Nothing is deleted; Check-in can be reopened from the live screen.
 */
function EndSession({ courseId, sessionId, name }: { courseId: string; sessionId: string; name: string }) {
  const confirm = useConfirm();
  const navigate = useNavigate();
  const client = useQueryClient();
  const end = useMutation({
    mutationFn: async () =>
      ok(await api.api.lecturer.courses[":courseId"].sessions[":sessionId"].end.$post({ param: { courseId, sessionId } })),
    onSuccess: async () => {
      await client.invalidateQueries();
      void navigate(`/lecturer/courses/${courseId}`);
    },
  });
  return (
    <>
      <button
        type="button"
        className="btn del"
        disabled={end.isPending}
        onClick={async () => {
          const yes = await confirm({
            title: `End ${name}?`,
            body: "This closes Check-in and the open Poll and clears the projector. Nothing is deleted, and you can reopen Check-in later.",
            action: "End Session",
          });
          if (yes) end.mutate();
        }}
      >
        End Session
      </button>
      {end.error && (
        <p className="error" role="alert">
          {end.error.message}
        </p>
      )}
    </>
  );
}
