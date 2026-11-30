import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Session } from "../course";
import { aClaimedStudent, aCourse, aRoster, aSession, listen, makeTestApp, openSse, signInLecturer, type TestApp } from "../testing";

let t: TestApp;
let server: Awaited<ReturnType<typeof listen>>;
let courseId: number;
let session: Session;
let lecturer: string;

const CLASSROOM = "147.235.10.20";

beforeEach(async () => {
  t = makeTestApp();
  courseId = aCourse(t).id;
  aRoster(t, courseId, 3); // 1001 Dana Levi, 1002 Omar Haddad, 1003 Irina Petrova
  session = aSession(t, courseId);
  server = await listen(t);
  lecturer = await signInLecturer(server.url);
});
afterEach(async () => {
  await server.close();
  t.close();
});

const send = (method: string, path: string, body: unknown, cookie = "") =>
  fetch(`${server.url}${path}`, {
    method,
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(body),
  });
const get = (path: string, cookie = "") => fetch(`${server.url}${path}`, { headers: { cookie } });

const scan = (cookie: string, ip?: string) =>
  fetch(`${server.url}/api/student/s/${session.qrCode}`, {
    headers: { cookie, ...(ip ? { "cf-connecting-ip": ip } : {}) },
  });
const claimed = (studentId: string) => `cc_device=${aClaimedStudent(t, courseId, studentId).deviceToken}`;

const coursePath = () => `/api/lecturer/courses/${courseId}`;
const sessionPath = () => `${coursePath()}/sessions/${session.id}`;
const openCheckIn = () => send("POST", `${sessionPath()}/attendance/window/open`, { ipv4: CLASSROOM, ipv6: null }, lecturer);
type Console = { secret: string; connected: boolean; view: { checkIn: unknown; poll: { id: number } | null } };
const lecturerView = async () => (await (await get(`${coursePath()}/projector`, lecturer)).json()) as Console;
const secret = async () => (await lecturerView()).secret;
const shown = async () => (await get(`/api/projector/${await secret()}`)).json();

describe("The projector link", () => {
  it("opens /p/<secret> with no sign-in, showing only the Course name until something happens", async () => {
    const res = await get(`/api/projector/${await secret()}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ courseName: "Software Engineering", checkIn: null, poll: null });
  });

  it("shows the QR code and the checked-in count while Check-in is open, and nothing else", async () => {
    await openCheckIn();
    await scan(""); // an unclaimed phone: not counted
    await scan(claimed("1001"), CLASSROOM); // Dana, Present
    await scan(claimed("1002"), "2.54.1.1"); // Omar, Pending: not counted

    const view = await shown();
    expect(view).toEqual({
      courseName: "Software Engineering",
      checkIn: {
        sessionId: session.id,
        date: session.date,
        start: session.start,
        end: session.end,
        qrCode: session.qrCode,
        wordLink: t.modules.wordLinks.forSession(session.id),
        checkedIn: 1,
        total: 3,
      },
      poll: null,
    });
    expect(JSON.stringify(view)).not.toMatch(/Dana|Omar|1001|1002|pending/i);

    await send("POST", `${sessionPath()}/attendance/window/close`, {}, lecturer);
    expect(await shown()).toMatchObject({ checkIn: null });
  });

  it("puts a Poll up when it opens, its results when shared, and Clear screen clears them but not the QR", async () => {
    await openCheckIn();
    const topicId = t.modules.feedback.listTopics(courseId)[0]!.id;
    const poll = (await (
      await send("POST", `${coursePath()}/polls`, { topicId, question: "Ready?", options: ["Yes", "No"], opensAt: "now" }, lecturer)
    ).json()) as { id: number; options: { id: number }[] };
    await send("POST", `/api/student/polls/${poll.id}/vote`, { optionId: poll.options[0]!.id }, claimed("1001"));

    expect(await shown()).toMatchObject({
      checkIn: { sessionId: session.id },
      poll: {
        id: poll.id,
        question: "Ready?",
        status: "open",
        shared: false,
        votes: 1,
        options: [
          { id: poll.options[0]!.id, label: "Yes", votes: null },
          { id: poll.options[1]!.id, label: "No", votes: null },
        ],
        wordLink: t.modules.wordLinks.forPoll(poll.id),
      },
    });
    type Shown = { poll: { options: { votes: number | null }[] } | null };
    await send("POST", `${coursePath()}/polls/${poll.id}/close`, {}, lecturer);
    expect(((await shown()) as Shown).poll!.options.map((o) => o.votes)).toEqual([null, null]);
    t.fakes.clock.advance(1000);
    await send("POST", `${coursePath()}/polls/${poll.id}/share`, {}, lecturer);
    const shared = (await shown()) as Shown;
    expect(shared.poll!.options.map((o) => o.votes)).toEqual([1, 0]);
    expect(JSON.stringify(shared)).not.toMatch(/Dana|1001/);

    t.fakes.clock.advance(1000);
    const res = await send("POST", `${coursePath()}/projector/clear-screen`, {}, lecturer);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ view: { checkIn: { sessionId: session.id }, poll: null } });
    expect(await shown()).toMatchObject({ checkIn: { sessionId: session.id }, poll: null });
  });

  it("puts a cleared Poll back up with Show on screen", async () => {
    const topicId = t.modules.feedback.listTopics(courseId)[0]!.id;
    const poll = (await (
      await send("POST", `${coursePath()}/polls`, { topicId, question: "Ready?", options: ["Yes", "No"], opensAt: "now" }, lecturer)
    ).json()) as { id: number };
    t.fakes.clock.advance(1000);
    await send("POST", `${coursePath()}/projector/clear-screen`, {}, lecturer);
    expect(await shown()).toMatchObject({ poll: null });

    t.fakes.clock.advance(1000);
    const res = await send("POST", `${coursePath()}/projector/show-poll/${poll.id}`, {}, lecturer);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ view: { poll: { id: poll.id } } });
    expect(await shown()).toMatchObject({ poll: { id: poll.id, question: "Ready?" } });
    expect((await send("POST", `${coursePath()}/projector/show-poll/${poll.id}`, {})).status).toBe(401);
  });

  it("clears everything when the Lecturer ends the Session: Check-in, the open Poll and the screen", async () => {
    await openCheckIn();
    const topicId = t.modules.feedback.listTopics(courseId)[0]!.id;
    const poll = (await (
      await send("POST", `${coursePath()}/polls`, { topicId, question: "Ready?", options: ["Yes", "No"], opensAt: "now" }, lecturer)
    ).json()) as { id: number };
    expect(await shown()).toMatchObject({ checkIn: { sessionId: session.id }, poll: { id: poll.id } });

    t.fakes.clock.advance(1000);
    const res = await send("POST", `${sessionPath()}/end`, {}, lecturer);
    expect(res.status).toBe(200);
    expect(await shown()).toMatchObject({ checkIn: null, poll: null });
    expect(t.modules.attendance.forLecturer(session.id).window.state).toBe("closed");
    expect(t.modules.feedback.sessionPolls(session.id).find((p) => p.id === poll.id)!.status).toBe("closed");
    expect((await send("POST", `${sessionPath()}/end`, {})).status).toBe(401);
  });

  it("refuses an old secret once the Lecturer makes a new link", async () => {
    const old = await secret();
    const res = await send("POST", `${coursePath()}/projector/new-link`, {}, lecturer);
    const { secret: fresh } = (await res.json()) as { secret: string };
    expect(fresh).not.toBe(old);
    expect((await get(`/api/projector/${old}`)).status).toBe(404);
    expect((await get(`/api/projector/${old}/events`)).status).toBe(404);
    expect((await get(`/api/projector/${fresh}`)).status).toBe(200);
    expect((await get(`/api/projector/nonsense`)).status).toBe(404);
  });

  it("keeps the link and the controls to the Lecturer", async () => {
    expect((await get(`${coursePath()}/projector`)).status).toBe(401);
    expect((await send("POST", `${coursePath()}/projector/new-link`, {})).status).toBe(401);
    expect((await send("POST", `${coursePath()}/projector/clear-screen`, {})).status).toBe(401);
  });
});

describe("Whether a projector is connected", () => {
  it("comes from the projector's live connection, so it is right wherever the projector runs", async () => {
    expect(await lecturerView()).toMatchObject({ connected: false });
    const classroomPc = await openSse(`${server.url}/api/projector/${await secret()}/events`, "");
    await classroomPc.next(); // ": connected"
    expect(await lecturerView()).toMatchObject({ connected: true });

    const live = await openSse(`${server.url}/api/lecturer/events?course=${courseId}`, lecturer);
    await live.next();
    classroomPc.close();
    expect(await live.nextMessage()).toEqual({ type: "projector.changed", id: courseId });
    expect(await lecturerView()).toMatchObject({ connected: false });
    live.close();
  });
});

describe("The projector's stream", () => {
  it("receives only projector.changed, Poll and count notices", async () => {
    const projector = await openSse(`${server.url}/api/projector/${await secret()}/events`, "");
    expect(projector.status).toBe(200);
    await projector.next(); // ": connected"
    const dana = claimed("1001");
    const omar = claimed("1002");

    await send("POST", `${coursePath()}/roster`, { studentId: "1009", name: "Noa Cohen" }, lecturer);
    await openCheckIn();
    await scan(omar, "2.54.1.1"); // Pending
    await scan(dana, CLASSROOM); // Present
    await send("PATCH", sessionPath(), { end: "12:00" }, lecturer);
    await send("POST", `${coursePath()}/projector/clear-screen`, {}, lecturer);

    const heard = [];
    for (let i = 0; i < 3; i++) heard.push(await projector.nextMessage());
    expect(heard).toEqual([
      { type: "attendance.changed", id: session.id },
      { type: "attendance.changed", id: session.id },
      { type: "projector.changed", id: courseId },
    ]);
    await expect(projector.nextMessage(300)).rejects.toThrow(/timed out/);
    projector.close();
  });
});
