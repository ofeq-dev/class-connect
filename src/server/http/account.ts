import { Hono, type Context } from "hono";
import { validator } from "hono/validator";
import { NotFoundError } from "../errors";
import { DAILY_LIMIT } from "../llm";
import type { AppDeps } from "./app";
import { clearVisit, createAuth, setSession, setVisit, type AuthEnv } from "./auth";
import { clientIp } from "./client-ip";

type Body = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const json = <T>(shape: (b: Body) => T) =>
  validator("json", (value) => shape(value && typeof value === "object" ? (value as Body) : {}));

/** A Lecturer's own account, the one-time link, and the admin's page of Lecturers (#136). */
export function accountRoutes(deps: AppDeps) {
  const { accounts, course } = deps;
  const { requireAccount, requireAdmin } = createAuth(deps);
  const lecturerParam = (c: Context) => {
    const id = Number(c.req.param("lecturerId"));
    if (!Number.isInteger(id) || id <= 0) throw new NotFoundError("Lecturer");
    return id;
  };

  const lecturers = () => ({
    lecturers: accounts.list().map((a) => ({
      ...a,
      aiToday: deps.llm.usageToday(a.lecturerId),
      courses: course.listCourses(a.lecturerId).map((x) => ({ id: x.id, name: x.name, students: course.listRoster(x.id).length })),
    })),
    aiToday: deps.llm.usageToday(),
    aiLimit: DAILY_LIMIT,
  });

  return new Hono<AuthEnv>()
    // The one-time link. The token comes in the body, never in an address that a server logs.
    .post("/link", json((b) => ({ token: str(b.token) })), (c) => c.json(accounts.readLink(c.req.valid("json").token)))
    .post("/link/password", json((b) => ({ token: str(b.token), password: str(b.password) })), async (c) => {
      const { token, password } = c.req.valid("json");
      const session = accounts.setPassword(token, password);
      await setSession(c, deps, session);
      clearVisit(c);
      return c.json({ ok: true });
    })

    // Their own account
    .get("/visits", requireAccount, (c) => c.json(accounts.visits(c.var.accountId)))
    .post("/told", requireAccount, (c) => {
      accounts.told(c.var.accountId);
      return c.json({ ok: true });
    })
    .post("/password", requireAccount, json((b) => ({ current: str(b.current), next: str(b.next) })), async (c) => {
      const { current, next } = c.req.valid("json");
      await setSession(c, deps, accounts.changePassword(c.var.accountId, current, next, clientIp(c)));
      return c.json({ ok: true });
    })
    .post("/sign-out-everywhere", requireAccount, async (c) => {
      await setSession(c, deps, accounts.signOutEverywhere(c.var.accountId));
      return c.json({ ok: true });
    })

    // The admin's
    .get("/lecturers", requireAdmin, (c) => c.json(lecturers()))
    .post("/lecturers", requireAdmin, json((b) => ({ name: str(b.name), idNumber: str(b.idNumber) })), (c) => {
      const { name, idNumber } = c.req.valid("json");
      return c.json(accounts.addLecturer(name, idNumber), 201);
    })
    .post("/lecturers/:lecturerId/link", requireAdmin, (c) => c.json({ token: accounts.newLink(lecturerParam(c)) }))
    .post("/lecturers/:lecturerId/pause", requireAdmin, (c) => {
      accounts.pause(lecturerParam(c));
      return c.json(lecturers());
    })
    .post("/lecturers/:lecturerId/resume", requireAdmin, (c) => {
      accounts.resume(lecturerParam(c));
      return c.json(lecturers());
    })
    // Everything they have goes: each module's data for each Course, the Courses, then the account.
    .delete("/lecturers/:lecturerId", requireAdmin, async (c) => {
      const id = lecturerParam(c);
      // Refused for the admin or a stranger before anything is deleted; signed out while it runs.
      accounts.pause(id);
      for (const { id: courseId } of course.listCourses(id)) {
        deps.attendance.deleteCourseData(courseId);
        deps.feedback.deleteCourseData(courseId);
        await deps.summaries.deleteCourseData(courseId);
        await deps.homework.deleteCourseData(courseId);
        course.deleteCourse(courseId);
      }
      accounts.deleteAccount(id);
      return c.json(lecturers());
    })
    .post("/lecturers/:lecturerId/step-in", requireAdmin, async (c) => {
      const visit = accounts.stepIn(c.var.accountId, lecturerParam(c));
      await setVisit(c, deps, visit);
      return c.json({ ok: true });
    })
    .post("/step-out", requireAdmin, (c) => {
      if (c.var.visit) accounts.stepOut(c.var.visit.id, c.var.accountId);
      clearVisit(c);
      return c.json({ ok: true });
    });
}
