/**
 * The server the Playwright suite runs against: a throwaway database in a temp directory, seeded
 * with the demo Courses (today's demo Session runs from 02:00 to the end of the day), then the built server
 * (`npm run build` first). Started by playwright.config.ts.
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DEFAULT_TIME_ZONE } from "../src/server/clock";
import { hashPassword } from "../src/server/lecturer-auth";
import { A11Y_PORT, LECTURER } from "./env";

const dir = mkdtempSync(path.join(tmpdir(), "cc-e2e-"));
const timeZone = process.env.APP_TIME_ZONE ?? DEFAULT_TIME_ZONE;
const env = {
  ...process.env,
  PORT: String(A11Y_PORT),
  DATABASE_PATH: path.join(dir, "app.db"),
  FILES_DIR: path.join(dir, "files"),
  APP_TIME_ZONE: timeZone,
  LECTURER_NAME: LECTURER.name,
  LECTURER_ID_NUMBER: LECTURER.idNumber,
  LECTURER_PASSWORD_HASH: hashPassword(LECTURER.password),
  COOKIE_SECRET: "playwright-only-cookie-secret-not-for-production",
  LLM_ADAPTER: "fake",
  FAKE_LLM_DELAY_MS: "0",
  GIT_SHA: "e2e",
};

const today = new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
execFileSync(process.execPath, ["--import", "tsx", "scripts/seed-demo.ts", "--date", today, "--start", "02:00", "--end", "23:59"], {
  env,
  stdio: ["ignore", "ignore", "inherit"],
});

const server = spawn(process.execPath, ["dist/server/main.js"], { env, stdio: "inherit" });
const stop = () => {
  server.kill();
  rmSync(dir, { recursive: true, force: true });
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
server.on("exit", (code) => {
  rmSync(dir, { recursive: true, force: true });
  process.exit(code ?? 0);
});
