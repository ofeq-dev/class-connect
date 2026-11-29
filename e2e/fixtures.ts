import { readFileSync } from "node:fs";
import path from "node:path";
import { request, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import { A11Y_PORT, LECTURER } from "./env";

const baseURL = `http://127.0.0.1:${A11Y_PORT}`;

/** Signs the page's browser context in as the Lecturer (the cookie lands in the context). */
export async function signIn(page: Page) {
  const res = await page.request.post("/api/lecturer/session", { data: { idNumber: LECTURER.idNumber, password: LECTURER.password } });
  if (!res.ok()) throw new Error(`Sign-in failed: ${res.status()} ${await res.text()}`);
}

async function json<T>(api: APIRequestContext, url: string): Promise<T> {
  const res = await api.get(url);
  if (!res.ok()) throw new Error(`${url}: ${res.status()}`);
  return (await res.json()) as T;
}

export interface Demo {
  courseId: number;
  courseName: string;
  todaySessionId: number;
  qrCode: string;
  summarySessionId: number;
  assignmentId: number;
  projectorSecret: string;
}

let cached: Promise<Demo> | null = null;

/** The seeded demo Course's ids, read once per worker through the Lecturer API. */
export function demo(): Promise<Demo> {
  cached ??= (async () => {
    const api = await request.newContext({ baseURL });
    await api.post("/api/lecturer/session", { data: { idNumber: LECTURER.idNumber, password: LECTURER.password } });
    const courses = await json<{ id: number; name: string }[]>(api, "/api/lecturer/courses");
    const course = courses.find((c) => c.name === "Software Engineering (demo)") ?? courses[0]!;
    const base = `/api/lecturer/courses/${course.id}`;
    const { today, sessions } = await json<{ today: string; sessions: { id: number; date: string }[] }>(api, `${base}/sessions`);
    const todays = sessions.find((s) => s.date === today)!;
    const session = await json<{ qrCode: string }>(api, `${base}/sessions/${todays.id}`);
    const summaries = await json<{ sessionId: number; state: string }[]>(api, `${base}/summaries`);
    const withSummary = summaries.find((s) => s.state === "published") ?? summaries[0]!;
    const assignments = await json<{ id: number }[]>(api, `${base}/assignments`);
    const projector = await json<{ secret: string }>(api, `${base}/projector`);
    await api.dispose();
    return {
      courseId: course.id,
      courseName: course.name,
      todaySessionId: todays.id,
      qrCode: session.qrCode,
      summarySessionId: withSummary.sessionId,
      assignmentId: assignments[0]!.id,
      projectorSecret: projector.secret,
    };
  })();
  return cached;
}

/** Where the global setup keeps the claimed phone's cookie. */
export const PHONE_STATE = path.resolve(import.meta.dirname, ".state/phone.json");

/** Opens the Student app as the phone the global setup claimed (a Claim is for good, so it's made once). */
export async function usePhone(page: Page) {
  const state = JSON.parse(readFileSync(PHONE_STATE, "utf8")) as { cookies: Parameters<BrowserContext["addCookies"]>[0] };
  await page.context().addCookies(state.cookies);
}

/** Waits for a screen to settle: its heading is up and the first data has loaded. */
export async function settle(page: Page) {
  await page.locator("h1").first().waitFor();
  await page.waitForFunction(() => !document.querySelector("[aria-busy='true']"));
  await page.waitForTimeout(400);
}
