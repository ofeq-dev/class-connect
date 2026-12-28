import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CHANGES } from "../http";
import { aClaimedStudent, aCourse, anAssignmentWithCriteria, aSession, cookieHeader, listen, makeTestApp, openSse, signInLecturer, type TestApp } from "../testing";

let t: TestApp;
let server: Awaited<ReturnType<typeof listen>>;
let admin: string;
let maya: string;
let mayaId: number;
const PASSWORD = "a long new password";

beforeEach(async () => {
  t = makeTestApp();
  server = await listen(t);
  admin = await signInLecturer(server.url);
  const { lecturerId, token } = t.modules.accounts.addLecturer("Maya Katz", "2002");
  mayaId = lecturerId;
  t.modules.accounts.setPassword(token, PASSWORD);
  maya = await signInLecturer(server.url, { idNumber: "2002", password: PASSWORD });
});
afterEach(async () => {
  await server.close();
  t.close();
});

const call = (cookie: string, method: string, path: string, body?: object) =>
  fetch(`${server.url}${path}`, {
    method,
    headers: { cookie, "content-type": "application/json" },
    body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
  });
const lecturer = (cookie: string, method: string, path: string, body?: object) => call(cookie, method, `/api/lecturer${path}`, body);

/** Every route under a Course, as "METHOD /path". */
const courseRoutes = () => [
  ...new Set(
    t.app.routes
      .filter((r) => r.path.startsWith("/api/lecturer/courses/:courseId") && r.method !== "ALL")
      .map((r) => `${r.method} ${r.path.replace("/api/lecturer", "")}`),
  ),
];

describe("One Lecturer can't reach another's", () => {
  /** A Course with one of everything, and the ids that go in the routes. */
  async function everything(courseId: number) {
    const session = aSession(t, courseId);
    const { rosterEntry } = aClaimedStudent(t, courseId);
    const topicId = t.modules.feedback.listTopics(courseId).find((x) => x.kind === "session")!.id;
    const pollId = t.modules.feedback.createPoll(courseId, { topicId, question: "Ready?", options: ["Yes", "No"] }).id;
    const assignmentId = anAssignmentWithCriteria(t, courseId).id;
    await t.modules.homework.submit(assignmentId, rosterEntry.id, { text: "Work." });
    const submissionId = t.modules.homework.lecturerView(assignmentId).submissions[0]!.id;
    return {
      courseId, sessionId: session.id, entryId: rosterEntry.id, rosterEntryId: rosterEntry.id, topicId, pollId, assignmentId, submissionId,
      versionId: 1, language: "he", key: "x",
    } as Record<string, string | number>;
  }
  const fill = (path: string, ids: Record<string, string | number>) => path.replace(/:(\w+)/g, (_, name: string) => String(ids[name] ?? 1));

  it("every route under a Course is not found for another Lecturer, admin included, and changes nothing", async () => {
    const mine = await everything(aCourse(t).id);
    const hers = await everything(t.modules.course.createCourse(mayaId, "Biology").id);
    const routes = courseRoutes();
    expect(routes.length).toBeGreaterThan(60);
    const before = Buffer.from(t.database.sqlite.serialize());
    for (const [cookie, ids] of [[maya, mine], [admin, hers]] as const) {
      const wrong: string[] = [];
      for (const route of routes) {
        const [method, path] = route.split(" ") as [string, string];
        // A body that would be right for the one route that reads it before it looks for the Course.
        const res = await lecturer(cookie, method, fill(path, ids), { ids: [1], status: "pinned" });
        if (res.status !== 404) wrong.push(`${route}: ${res.status}`);
      }
      expect(wrong).toEqual([]);
    }
    expect(Buffer.from(t.database.sqlite.serialize()).equals(before)).toBe(true);
  });

  it("nor through her own Course with another's Session, Student, Poll or Assignment", async () => {
    const mine = await everything(aCourse(t).id);
    const courseId = t.modules.course.createCourse(mayaId, "Biology").id;
    const wrong: string[] = [];
    for (const route of courseRoutes()) {
      const [method, path] = route.split(" ") as [string, string];
      if (!/:(sessionId|entryId|topicId|pollId|assignmentId)/.test(path)) continue;
      const res = await lecturer(maya, method, fill(path, { ...mine, courseId }));
      if (res.ok) wrong.push(`${route}: ${res.status}`);
    }
    expect(wrong).toEqual([]);
  });

  it("lists only her own Courses, and live events tell her only about them", async () => {
    aCourse(t);
    await lecturer(maya, "POST", "/courses", { name: "Biology" });
    expect(((await (await lecturer(maya, "GET", "/courses")).json()) as { name: string }[]).map((c) => c.name)).toEqual(["Biology"]);
    expect(((await (await lecturer(admin, "GET", "/courses")).json()) as { name: string }[]).map((c) => c.name)).toEqual(["Software Engineering"]);
    const stream = await openSse(`${server.url}/api/lecturer/events`, maya);
    const other = aCourse(t, "Secret");
    const own = t.modules.course.createCourse(mayaId, "Chemistry");
    // The first thing she hears is about hers: nothing came for the other.
    expect(await stream.nextMessage()).toEqual({ type: "course.changed", id: own.id });
    expect(other.id).not.toBe(own.id);
    stream.close();
  });

  it("the admin's routes don't exist for her", async () => {
    const routes = t.app.routes.filter((r) => /^\/api\/account\/(lecturers|step-out)/.test(r.path) && r.method !== "ALL");
    expect(routes.length).toBeGreaterThan(6);
    for (const r of routes) {
      expect((await call(maya, r.method, r.path.replace(":lecturerId", String(t.lecturer.id)))).status).toBe(404);
      expect((await call("", r.method, r.path.replace(":lecturerId", String(mayaId)))).status).toBe(401);
    }
  });
});

describe("The admin stepping in", () => {
  /** The admin's cookies after stepping in to Maya's Courses. */
  async function stepIn() {
    const res = await call(admin, "POST", `/api/account/lecturers/${mayaId}/step-in`);
    expect(res.status).toBe(200);
    return `${admin}; ${cookieHeader(res)}`;
  }

  it("works in her Courses, says whose they are, and each change is on her list", async () => {
    const { id } = t.modules.course.createCourse(mayaId, "Biology");
    const inside = await stepIn();
    expect(await (await lecturer(inside, "GET", "/me")).json()).toMatchObject({ name: "Test Lecturer", admin: true, visiting: { name: "Maya Katz" } });
    expect((await lecturer(inside, "GET", `/courses/${id}/roster`)).status).toBe(200);
    expect((await lecturer(inside, "POST", `/courses/${id}/roster`, { studentId: "1001", name: "Dana Levi" })).status).toBe(201);
    expect((await lecturer(inside, "POST", `/courses/${id}/roster`, { studentId: "1001", name: "Again" })).status).toBe(400);
    expect((await lecturer(inside, "POST", "/courses", { name: "Chemistry" })).status).toBe(201);
    expect(t.modules.course.listCourses(mayaId).map((c) => c.name)).toEqual(["Biology", "Chemistry"]);

    const [visit] = (await (await call(maya, "GET", "/api/account/visits")).json()) as { changes: { course: string; what: string }[] }[];
    expect(visit!.changes.map((c) => [c.course, c.what])).toEqual([[null, "Created a Course"], ["Biology", "Added a Student"]]);
  });

  it("ends when they step out, sign out, or after an hour, and never touches her account", async () => {
    const { id } = t.modules.course.createCourse(mayaId, "Biology");
    const inside = await stepIn();
    // Their own password is the one that's asked for and changed.
    expect((await call(inside, "POST", "/api/account/password", { current: PASSWORD, next: "stolen password!!" })).status).toBe(400);
    expect((await call(inside, "POST", "/api/account/told")).status).toBe(200);
    expect(((await (await lecturer(maya, "GET", "/me")).json()) as { untold: boolean }).untold).toBe(true);
    await call(inside, "POST", "/api/account/step-out");
    // The old cookie is no use once they have stepped out.
    expect((await lecturer(inside, "GET", `/courses/${id}`)).status).toBe(404);
    const again = await stepIn();
    t.fakes.clock.set(new Date(t.fakes.clock.now().getTime() + 60 * 60_000));
    expect((await lecturer(again, "GET", `/courses/${id}`)).status).toBe(404);
    expect(await (await lecturer(again, "GET", "/me")).json()).toMatchObject({ visiting: null });
  });

  it("a visit cookie is nothing in another Lecturer's browser", async () => {
    const { id } = aCourse(t);
    const inside = await stepIn();
    const visit = inside.split("; ").find((c) => c.startsWith("cc_visit="))!;
    expect((await lecturer(`${maya}; ${visit}`, "GET", `/courses/${id}`)).status).toBe(404);
  });

  it("has words for every route that changes something", () => {
    const changing = t.app.routes
      .filter((r) => r.path.startsWith("/api/lecturer/courses") && !["ALL", "GET"].includes(r.method))
      .map((r) => `${r.method} ${r.path.replace("/api/lecturer", "")}`);
    expect([...new Set(changing)].sort()).toEqual(Object.keys(CHANGES).sort());
  });
});

describe("The admin's page", () => {
  it("adds a Lecturer, who sets a password from the link and signs in", async () => {
    const added = (await (await call(admin, "POST", "/api/account/lecturers", { name: "Omar Haddad", idNumber: "3003" })).json()) as { token: string };
    expect(await (await call("", "POST", "/api/account/link", { token: added.token })).json()).toEqual({ name: "Omar Haddad", idNumber: "3003" });
    const set = await call("", "POST", "/api/account/link/password", { token: added.token, password: PASSWORD });
    expect(await (await lecturer(cookieHeader(set), "GET", "/me")).json()).toMatchObject({ name: "Omar Haddad", admin: false, untold: true, visiting: null });
    expect((await call("", "POST", "/api/account/link/password", { token: added.token, password: PASSWORD })).status).toBe(400);
  });

  it("deletes a Lecturer with everything they have, and nobody else's", async () => {
    const mine = aCourse(t);
    const hers = t.modules.course.createCourse(mayaId, "Biology");
    const { deviceToken } = aClaimedStudent(t, hers.id);
    const assignment = anAssignmentWithCriteria(t, hers.id);
    const res = await call(admin, "DELETE", `/api/account/lecturers/${mayaId}`);
    expect(((await res.json()) as { lecturers: unknown[] }).lecturers).toHaveLength(1);
    expect((await lecturer(maya, "GET", "/me")).status).toBe(401);
    expect(t.modules.course.whoIs(deviceToken)).toBeNull();
    expect(() => t.modules.homework.lecturerView(assignment.id)).toThrow();
    expect(t.modules.course.courseSummary(mine.id).name).toBe("Software Engineering");
    expect((await call(admin, "DELETE", `/api/account/lecturers/${t.lecturer.id}`)).status).toBe(400);
    expect(t.modules.course.courseSummary(mine.id).name).toBe("Software Engineering");
  });
});
