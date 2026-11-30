import { defineConfig } from "@playwright/test";
import { A11Y_PORT } from "./e2e/env";

/*
 * The browser suite (#81): every Lecturer, Student and projector route at 1440px and 390px,
 * checked with axe (WCAG 2.2 A/AA), for horizontal overflow and for the page frame; and the
 * shared components' keyboard behaviour. Runs against the built app: `npm run build` first.
 */
export default defineConfig({
  testDir: "e2e",
  testMatch: "*.spec.ts",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${A11Y_PORT}`,
    locale: "en-GB",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "1440", use: { browserName: "chromium", viewport: { width: 1440, height: 900 } } },
    { name: "390", use: { browserName: "chromium", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: {
    command: "node --import tsx e2e/server.ts",
    url: `http://127.0.0.1:${A11Y_PORT}/healthz`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    stdout: "ignore",
  },
});
