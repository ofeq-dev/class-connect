import type { Context } from "hono";
import { deleteCookie, getCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { matchedRoutes } from "hono/route";
import { VISIT_MS, type Visit } from "../accounts";
import type { AppDeps } from "./app";
import { CHANGES } from "./changes";

export const LECTURER_COOKIE = "cc_lecturer";
/** The admin's visit to another Lecturer's Courses, in this browser. */
export const VISIT_COOKIE = "cc_visit";
const THIRTY_DAYS = 60 * 60 * 24 * 30;

export interface AuthVars {
  /** Whose Courses the request is about: the signed-in Lecturer, or the one the admin stepped in to. */
  lecturerId: number;
  /** Who is really signed in. */
  accountId: number;
  admin: boolean;
  untold: boolean;
  visit: Visit | null;
}
export type AuthEnv = { Variables: AuthVars };

const options = { httpOnly: true, secure: true, sameSite: "Lax", path: "/" } as const;

export const setSession = (c: Context, deps: AppDeps, session: string) =>
  setSignedCookie(c, LECTURER_COOKIE, session, deps.cookieSecret, { ...options, maxAge: THIRTY_DAYS });

export function clearSession(c: Context) {
  deleteCookie(c, LECTURER_COOKIE, { path: "/", secure: true });
  clearVisit(c);
}

export const setVisit = (c: Context, deps: AppDeps, visit: Visit) =>
  setSignedCookie(c, VISIT_COOKIE, String(visit.id), deps.cookieSecret, {
    ...options,
    // The visit itself says when it ends; the cookie just doesn't outlive it by much.
    maxAge: VISIT_MS / 1000,
  });

export function clearVisit(c: Context) {
  if (getCookie(c, VISIT_COOKIE)) deleteCookie(c, VISIT_COOKIE, { path: "/", secure: true });
}

/** Resolves who is asking. Every Lecturer route goes through `requireLecturer` or one of the others. */
export function createAuth(deps: AppDeps) {
  async function identify(c: Context<AuthEnv>): Promise<boolean> {
    const me = deps.accounts.whoIs(await getSignedCookie(c, deps.cookieSecret, LECTURER_COOKIE) || null);
    if (!me) return false;
    const visitId = me.admin ? Number(await getSignedCookie(c, deps.cookieSecret, VISIT_COOKIE)) : 0;
    const visit = visitId ? deps.accounts.visit(visitId, me.lecturerId) : null;
    c.set("accountId", me.lecturerId);
    c.set("admin", me.admin);
    c.set("untold", me.untold);
    c.set("visit", visit);
    c.set("lecturerId", visit?.lecturerId ?? me.lecturerId);
    return true;
  }
  const signInFirst = (c: Context) => c.json({ error: "unauthenticated", message: "Sign in first." }, 401);

  /** What the admin just changed in someone's Courses goes on that Lecturer's list. */
  function record(c: Context<AuthEnv>, visit: Visit) {
    if (c.req.method === "GET" || !c.res.ok) return;
    // The last match under /api/lecturer: in production the front end's catch-all matches after it.
    const route = matchedRoutes(c).filter((r) => r.path.startsWith("/api/lecturer/")).at(-1)?.path.replace("/api/lecturer", "");
    const what = CHANGES[`${c.req.method} ${route}`];
    if (what === null) return;
    const courseId = Number(c.req.param("courseId"));
    const course = courseId ? deps.course.courseSummary(courseId).name : null;
    deps.accounts.recordChange(visit.id, { course, what: what ?? "Changed something" });
  }

  return {
    /** A Lecturer working in their own Courses, or the admin in the Courses they stepped in to. */
    requireLecturer: createMiddleware<AuthEnv>(async (c, next) => {
      if (!(await identify(c))) return signInFirst(c);
      await next();
      if (c.var.visit) record(c, c.var.visit);
    }),
    /** Anyone signed in, as themselves: `accountId`, whatever they stepped in to. */
    requireAccount: createMiddleware<AuthEnv>(async (c, next) => {
      if (!(await identify(c))) return signInFirst(c);
      await next();
    }),
    /** To anyone else the admin's pages don't exist. */
    requireAdmin: createMiddleware<AuthEnv>(async (c, next) => {
      if (!(await identify(c))) return signInFirst(c);
      if (!c.var.admin) return c.json({ error: "not-found", message: "Not found." }, 404);
      await next();
    }),
  };
}
