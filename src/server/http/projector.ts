import { Hono } from "hono";
import { NotFoundError } from "../errors";
import { streamLiveEvents } from "../live-events";
import type { AppDeps } from "./app";

export type { ProjectorView } from "../projector";

/**
 * The public projector page, /p/<secret>: no sign-in; the unguessable link is the access (FR-LC-7).
 * Its live connection is also how the Lecturer knows a projector is connected, wherever it runs.
 */
export function projectorRoutes(deps: AppDeps) {
  const linkedCourse = (secret: string | undefined) => {
    const course = deps.course.projectorCourse(secret ?? "");
    if (!course) throw new NotFoundError("Projector link");
    return course;
  };

  return new Hono()
    .get("/:secret", (c) => c.json(deps.projector.view(linkedCourse(c.req.param("secret")).id)))
    .get("/:secret/events", (c) => {
      const course = linkedCourse(c.req.param("secret"));
      return streamLiveEvents(c, deps.events, { courseId: course.id, role: "projector" }, deps.sseHeartbeatMs, () =>
        deps.projector.connect(course.id),
      );
    });
}
