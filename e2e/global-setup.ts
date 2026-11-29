import { mkdirSync } from "node:fs";
import path from "node:path";
import { request } from "@playwright/test";
import { A11Y_PORT, LECTURER } from "./env";
import { PHONE_STATE } from "./fixtures";

/** Claims one phone for an unclaimed Student and saves its cookie, for the Student screens. */
export default async function globalSetup() {
  const api = await request.newContext({ baseURL: `http://127.0.0.1:${A11Y_PORT}` });
  await api.post("/api/lecturer/session", { data: { idNumber: LECTURER.idNumber, password: LECTURER.password } });
  const courses = (await (await api.get("/api/lecturer/courses")).json()) as { id: number; name: string }[];
  const course = courses.find((c) => c.name === "Software Engineering (demo)") ?? courses[0]!;
  const base = `/api/lecturer/courses/${course.id}`;
  const { today, sessions } = (await (await api.get(`${base}/sessions`)).json()) as { today: string; sessions: { id: number; date: string }[] };
  const session = (await (await api.get(`${base}/sessions/${sessions.find((s) => s.date === today)!.id}`)).json()) as { qrCode: string };
  const roster = (await (await api.get(`${base}/roster`)).json()) as { studentId: string; claimed: boolean }[];

  const phone = await request.newContext({ baseURL: `http://127.0.0.1:${A11Y_PORT}` });
  // With a server reused from an earlier run, some Students are already claimed: take the first free one.
  for (const entry of roster.filter((e) => !e.claimed).reverse()) {
    const res = await phone.post(`/api/student/s/${session.qrCode}/claim`, { data: { studentId: entry.studentId } });
    if (res.ok()) {
      mkdirSync(path.dirname(PHONE_STATE), { recursive: true });
      await phone.storageState({ path: PHONE_STATE });
      await Promise.all([api.dispose(), phone.dispose()]);
      return;
    }
  }
  throw new Error("No unclaimed Student left to claim a phone for");
}
