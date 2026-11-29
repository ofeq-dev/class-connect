import { Hono } from "hono";
import type { WindowState } from "../attendance";
import type { Course } from "../course";
import { NotFoundError } from "../errors";
import type { ProjectorPoll } from "../feedback";
import { streamLiveEvents } from "../live-events";
import type { AppDeps } from "./app";

/**
 * What the Projector window shows, and everything it may know: the Course name; in QR mode the
 * Session's times, its QR code and the checked-in count; and any Poll on top of either mode, with its
 * question, options and vote count, and its totals once shared. Never a name, a Pending Check-in, a
 * Comment or a voter. `wordLink` is the Session's or the Poll's easy-to-type link (amber-otter-lamp),
 * shown under its QR code.
 */
export type ProjectedPoll = ProjectorPoll & { wordLink: string };

export type ProjectorView =
  | { courseName: string; mode: "blank"; sessionId: number | null; poll: ProjectedPoll | null }
  | {
      courseName: string;
      mode: "qr";
      sessionId: number;
      session: { date: string; start: string; end: string; qrCode: string };
      wordLink: string;
      window: WindowState;
      checkedIn: number;
      poll: ProjectedPoll | null;
    };

export function projectorView(deps: Pick<AppDeps, "course" | "attendance" | "feedback" | "wordLinks">, course: Course): ProjectorView {
  const projection = deps.course.projection(course.id);
  const poll =
    projection.pollId === null
      ? null
      : { ...deps.feedback.results(course.id, projection.pollId, "projector"), wordLink: deps.wordLinks.forPoll(projection.pollId) };
  if (projection.mode === "blank" || projection.session === null) {
    return { courseName: course.name, mode: "blank", sessionId: projection.session?.id ?? null, poll };
  }
  const { id, date, start, end, qrCode } = projection.session;
  const attendance = deps.attendance.forLecturer(id);
  return {
    courseName: course.name,
    mode: "qr",
    sessionId: id,
    session: { date, start, end, qrCode },
    wordLink: deps.wordLinks.forSession(id),
    window: attendance.window.state,
    checkedIn: attendance.present,
    poll,
  };
}

/** The public Projector window, /p/<secret>: no sign-in; the unguessable link is the access (FR-LC-7). */
export function projectorRoutes(deps: AppDeps) {
  const linkedCourse = (secret: string | undefined) => {
    const course = deps.course.projectorCourse(secret ?? "");
    if (!course) throw new NotFoundError("Projector link");
    return course;
  };

  return new Hono()
    .get("/:secret", (c) => c.json(projectorView(deps, linkedCourse(c.req.param("secret")))))
    .get("/:secret/events", (c) => {
      const course = linkedCourse(c.req.param("secret"));
      return streamLiveEvents(c, deps.events, { courseId: course.id, role: "projector" }, deps.sseHeartbeatMs);
    });
}
