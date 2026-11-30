import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Session } from "../course";
import { aCourse, aSession, listen, makeTestApp, type TestApp } from "../testing";

let t: TestApp;
let server: Awaited<ReturnType<typeof listen>>;
let courseId: number;
let session: Session;

beforeEach(async () => {
  t = makeTestApp();
  courseId = aCourse(t).id;
  session = aSession(t, courseId);
  server = await listen(t);
});
afterEach(async () => {
  await server.close();
  t.close();
});

/** Where a path sends the phone, without following it. */
const redirectOf = async (path: string) => {
  const res = await fetch(`${server.url}${path}`, { redirect: "manual" });
  return { status: res.status, location: res.headers.get("location") };
};

describe("Word links", () => {
  it("sends a Session's word link to its Check-in page, /s/<code>", async () => {
    const words = t.modules.wordLinks.forSession(session.id);
    expect(await redirectOf(`/${words}`)).toEqual({ status: 302, location: `/s/${session.qrCode}` });
  });

  it("sends a Poll's word link to the Polls tab", async () => {
    const topicId = t.modules.feedback.listTopics(courseId).find((x) => x.kind === "session")!.id;
    const poll = t.modules.feedback.createPoll(courseId, { topicId, question: "Ready?", options: ["Yes", "No"] });
    const words = t.modules.wordLinks.forPoll(poll.id);
    expect(await redirectOf(`/${words}`)).toEqual({ status: 302, location: "/polls" });
  });

  it("sends an unknown word link to the app's start, which says so, not an error", async () => {
    expect(await redirectOf("/amber-otter-lamp")).toEqual({ status: 302, location: "/?link=unknown" });
  });

  it("keeps the old code link working", async () => {
    t.modules.wordLinks.forSession(session.id);
    const res = await fetch(`${server.url}/api/student/s/${session.qrCode}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ session: { id: session.id }, me: null });
  });
});
