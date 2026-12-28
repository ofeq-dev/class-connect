import { execSync } from "node:child_process";
import path from "node:path";
import { serve } from "@hono/node-server";
import { createAccountsModule } from "./accounts";
import { createAttendanceModule } from "./attendance";
import { systemClock } from "./clock";
import { loadConfig } from "./config";
import { createCourseModule } from "./course";
import { openDatabase } from "./db";
import { createApp } from "./http";
import { createDiskFileStore } from "./files";
import { createJobs, createNextEventTimer, type NextEventTimer } from "./jobs";
import { createLiveEvents } from "./live-events";
import { createOpenRouterGateway } from "./llm";
import { createRehearsalGateway, loadRehearsalFixtures } from "./demo";
import { createFeedbackModule } from "./feedback";
import { createHomeworkModule } from "./homework";
import { createSummariesModule } from "./summaries";
import { createWordLinksModule } from "./word-links";
import { createProjectorModule } from "./projector";

const config = loadConfig();

function commitSha(): string {
  if (config.commitSha !== "unknown") return config.commitSha;
  try {
    return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "unknown";
  }
}

// Migrations run before the server listens (#19).
const database = openDatabase(config.databasePath, config.migrationsDir);
const events = createLiveEvents();
// Modules report schedule changes to the next-event timer, which is made once they exist.
let timer: NextEventTimer | null = null;
const scheduleChanged = () => timer?.recompute();
const course = createCourseModule({
  db: database.db,
  clock: systemClock,
  events,
  timeZone: config.timeZone,
});
const lecturer = course.ensureLecturer(config.lecturerName);
course.setLecturerIdNumber(lecturer.id, config.lecturerIdNumber);
const accounts = createAccountsModule({ db: database.db, clock: systemClock, course });
accounts.ensureAdmin(lecturer.id, config.lecturerPasswordHash);
const attendance = createAttendanceModule({
  db: database.db,
  clock: systemClock,
  events,
  course,
  timeZone: config.timeZone,
  scheduleChanged,
});
const feedback = createFeedbackModule({
  db: database.db,
  clock: systemClock,
  events,
  course,
  attendance,
  timeZone: config.timeZone,
  scheduleChanged,
});
timer = createNextEventTimer({ clock: systemClock, sources: [attendance, feedback] });
const jobs = createJobs({
  db: database.db,
  clock: systemClock,
  onError: (error, job) => console.error(`Job ${job.id} (${job.kind}) failed:`, error),
});
const llm =
  config.llm.adapter === "fake"
    ? // Canned replies from the checked-in fixtures, so the demo can be rehearsed without spending requests.
      createRehearsalGateway({
        db: database.db,
        clock: systemClock,
        delayMs: config.llm.fakeDelayMs,
        fixtures: await loadRehearsalFixtures(),
      })
    : createOpenRouterGateway({
        db: database.db,
        clock: systemClock,
        apiKey: config.llm.openRouterApiKey,
        models: config.llm.models,
        reviewModel: config.llm.reviewModel,
        embeddingModel: config.llm.embeddingModel,
      });
const files = createDiskFileStore(config.filesDir);
const summaries = createSummariesModule({ db: database.db, clock: systemClock, course, llm, jobs, files, events });
const homework = createHomeworkModule({ db: database.db, clock: systemClock, course, llm, files, events, jobs });
const wordLinks = createWordLinksModule({ db: database.db, course });
const projector = createProjectorModule({ db: database.db, clock: systemClock, events, course, attendance, feedback, wordLinks, timeZone: config.timeZone });
const sha = commitSha();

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
  cookieSecret: config.cookieSecret,
  sseHeartbeatMs: config.sseHeartbeatMs,
  health: () => ({ sha, migration: database.migrationVersion() }),
  clientDir: path.resolve(process.cwd(), "dist/client"),
});

// Jobs left running by the last process go back to the queue; then the worker starts (#18).
jobs.recover();
jobs.start();
// Scheduled Poll opens and closes and midnight window closes reach every screen on time.
timer.start();

// Bound to loopback only: the Cloudflare Tunnel is the only way in (ADR 0003).
serve({ fetch: app.fetch, port: config.port, hostname: "127.0.0.1" }, (info) => {
  console.log(`Class Connect listening on http://127.0.0.1:${info.port}`);
});
