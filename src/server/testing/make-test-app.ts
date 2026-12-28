import path from "node:path";
import { createAccountsModule } from "../accounts";
import { createAttendanceModule } from "../attendance";
import { DEFAULT_TIME_ZONE } from "../clock";
import { createCourseModule } from "../course";
import { openDatabase } from "../db";
import { createApp } from "../http";
import { createFeedbackModule } from "../feedback";
import { createJobs, createNextEventTimer, type NextEventTimer } from "../jobs";
import { createScriptedGateway } from "../llm";
import { createHomeworkModule } from "../homework";
import { createSummariesModule } from "../summaries";
import { createWordLinksModule } from "../word-links";
import { createProjectorModule } from "../projector";
import { hashPassword } from "../lecturer-auth";
import { FakeClock } from "./fake-clock";
import { FakeTimers } from "./fake-timers";
import { MemoryFileStore } from "./memory-file-store";
import { RecordingEvents } from "./recording-events";

export const TEST_PASSWORD = "correct horse battery staple";
export const TEST_ID_NUMBER = "100000001";
export const TEST_COOKIE_SECRET = "test-cookie-secret-test-cookie-secret";
const passwordHash = hashPassword(TEST_PASSWORD);

export interface TestAppOptions {
  sseHeartbeatMs?: number;
}

/**
 * The whole module graph over a fresh in-memory database with the real migrations and the
 * fakes for the injected seams. One helper for module tests and end-to-end tests.
 */
export function makeTestApp(options: TestAppOptions = {}) {
  const database = openDatabase(":memory:", path.resolve(process.cwd(), "drizzle"));
  const clock = new FakeClock();
  const events = new RecordingEvents();
  const timers = new FakeTimers(clock);
  // Modules report schedule changes to the timer, which is made once they exist.
  let timer: NextEventTimer | null = null;
  const scheduleChanged = () => timer?.recompute();
  const course = createCourseModule({ db: database.db, clock, events, timeZone: DEFAULT_TIME_ZONE });
  const lecturer = course.setLecturerIdNumber(course.ensureLecturer("Test Lecturer").id, TEST_ID_NUMBER);
  const accounts = createAccountsModule({ db: database.db, clock, course });
  accounts.ensureAdmin(lecturer.id, passwordHash);
  const attendance = createAttendanceModule({
    db: database.db,
    clock,
    events,
    course,
    timeZone: DEFAULT_TIME_ZONE,
    scheduleChanged,
  });
  const feedback = createFeedbackModule({
    db: database.db,
    clock,
    events,
    course,
    attendance,
    timeZone: DEFAULT_TIME_ZONE,
    scheduleChanged,
  });
  // The real next-event timer on fake timers: not started unless a test starts it.
  timer = createNextEventTimer({ clock, sources: [attendance, feedback], setTimer: timers.setTimer });
  // The real SQLite-backed worker, with no timer: tests call runDue() after moving the Clock.
  const jobs = createJobs({ db: database.db, clock });
  const llm = createScriptedGateway({ db: database.db, clock });
  const files = new MemoryFileStore();
  const summaries = createSummariesModule({ db: database.db, clock, course, llm, jobs, files, events });
  const homework = createHomeworkModule({ db: database.db, clock, course, llm, files, events, jobs });
  const wordLinks = createWordLinksModule({ db: database.db, course });
  const projector = createProjectorModule({ db: database.db, clock, events, course, attendance, feedback, wordLinks, timeZone: DEFAULT_TIME_ZONE });

  const app = createApp({
    course,
    attendance,
    feedback,
    summaries,
    homework,
    wordLinks,
    projector,
    llm,
    events,
    accounts,
    cookieSecret: TEST_COOKIE_SECRET,
    sseHeartbeatMs: options.sseHeartbeatMs ?? 25_000,
    health: () => ({ sha: "test-sha", migration: database.migrationVersion() }),
  });

  return {
    app,
    modules: { accounts, course, attendance, feedback, summaries, homework, wordLinks, projector },
    fakes: { clock, events, llm, files, timers },
    jobs,
    timer,
    lecturer,
    database,
    close: () => database.close(),
  };
}

export type TestApp = ReturnType<typeof makeTestApp>;
