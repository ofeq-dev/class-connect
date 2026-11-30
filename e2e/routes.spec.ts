import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { demo, settle, signIn, usePhone, type Demo } from "./fixtures";

type Who = "lecturer" | "student" | "visitor";

interface Route {
  name: string;
  who: Who;
  path: (d: Demo) => string;
  /**
   * A known failure on a screen not yet redesigned: its axe violations and overflow are reported
   * (as annotations) but don't fail the run, until the issue named here fixes the screen and
   * removes it from this list. The page frame (main, h1, title) is checked on every screen
   * regardless. Every other screen must pass now; the redesigns (#82–#88) keep them passing.
   */
  knownIssue?: `#${number}`;
}

const course = (d: Demo) => `/lecturer/courses/${d.courseId}`;

const ROUTES: Route[] = [
  { name: "Lecturer sign-in", who: "visitor", path: () => "/lecturer" },
  { name: "Your Courses", who: "lecturer", path: () => "/lecturer" },
  { name: "Course page", who: "lecturer", path: course },
  { name: "Roster", who: "lecturer", path: (d) => `${course(d)}/roster` },
  { name: "Course settings", who: "lecturer", path: (d) => `${course(d)}/settings` },
  { name: "All comments", who: "lecturer", path: (d) => `${course(d)}/comments` },
  { name: "Topics", who: "lecturer", path: (d) => `${course(d)}/topics` },
  { name: "Live Session", who: "lecturer", path: (d) => `${course(d)}/sessions/${d.todaySessionId}/live` },
  { name: "Session summary", who: "lecturer", path: (d) => `${course(d)}/sessions/${d.summarySessionId}/summary` },
  { name: "Course not found", who: "lecturer", path: () => "/lecturer/courses/999999/roster" },
  { name: "Session not found", who: "lecturer", path: (d) => `${course(d)}/sessions/999999/summary` },
  { name: "New Assignment", who: "lecturer", path: (d) => `${course(d)}/assignments/new` },
  { name: "Assignment", who: "lecturer", path: (d) => `${course(d)}/assignments/${d.assignmentId}` },
  { name: "Lecturer not found", who: "lecturer", path: () => "/lecturer/no-such-page" },
  { name: "Projector", who: "visitor", path: (d) => `/p/${d.projectorSecret}` },
  { name: "Student welcome", who: "visitor", path: () => "/" },
  { name: "Student claim", who: "visitor", path: (d) => `/s/${d.qrCode}` },
  { name: "Student Today", who: "student", path: () => "/" },
  { name: "Student Polls", who: "student", path: () => "/polls" },
  { name: "Student Comment", who: "student", path: () => "/comment" },
  { name: "Student My comments", who: "student", path: () => "/mine" },
  { name: "Student Assignment", who: "student", path: (d) => `/assignments/${d.assignmentId}` },
  { name: "Student summary", who: "student", path: (d) => `/summaries/${d.summarySessionId}` },
  { name: "Student not found", who: "student", path: () => "/no-such-page" },
];

async function open(page: Page, route: Route) {
  const d = await demo();
  if (route.who === "lecturer") await signIn(page);
  if (route.who === "student") await usePhone(page);
  await page.goto(route.path(d));
  await settle(page);
}

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function overflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

for (const route of ROUTES) {
  test.describe(route.name, () => {
    test("has the page frame: one <main>, one <h1> and its own title", async ({ page }) => {
      await open(page, route);
      await expect(page.locator("main")).toHaveCount(1);
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.locator("h1")).not.toHaveText(/^\s*$/);
      const title = await page.title();
      expect(title).toMatch(/^.+ · Class Connect$/);
    });

    test("passes axe (WCAG 2.2 A/AA) with no horizontal overflow", async ({ page }, info) => {
      await open(page, route);
      const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
      const violations = results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} × ${v.help} — ${v.nodes[0]?.target.join(" ")}`);
      const over = await overflow(page);
      const problems = [...violations, ...(over > 0 ? [`horizontal overflow: ${over}px`] : [])];
      if (route.knownIssue) {
        // Reported, not failed, until the issue that redesigns the screen removes it from the list.
        for (const p of problems) info.annotations.push({ type: `known (${route.knownIssue})`, description: p });
        return;
      }
      expect(problems).toEqual([]);
    });
  });
}

test.describe("right to left", () => {
  // Setting dir="rtl" on <html> mirrors the layout: nothing spills sideways.
  for (const route of ROUTES.filter((r) => ["Your Courses", "Course page", "Lecturer not found", "Student Today"].includes(r.name))) {
    test(`${route.name} mirrors without overflow`, async ({ page }) => {
      await open(page, route);
      await page.evaluate(() => document.documentElement.setAttribute("dir", "rtl"));
      await page.waitForTimeout(100);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      // The heading's text now sits against the right-hand edge.
      const right = await page.locator("h1").first().evaluate((h) => {
        const range = document.createRange();
        range.selectNodeContents(h);
        return range.getBoundingClientRect().right;
      });
      expect(right).toBeGreaterThan(page.viewportSize()!.width * 0.6);
    });
  }
});
