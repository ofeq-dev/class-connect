import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { demo, settle, signIn, usePhone, type Demo } from "./fixtures";

/*
 * The Student app on the design system (#88): every Student route mirrors under a forced
 * dir="rtl" and still passes axe, every target is at least 44px, Check-in is shown with an icon
 * (never an empty box that reads as a checkbox), voting works as in the reference (choose, then
 * Send vote), and the Undo toast docks without covering Send.
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

interface StudentRoute {
  name: string;
  claimed: boolean;
  path: (d: Demo) => string;
}

const ROUTES: StudentRoute[] = [
  { name: "welcome", claimed: false, path: () => "/" },
  { name: "claim", claimed: false, path: (d) => `/s/${d.qrCode}` },
  { name: "Today", claimed: true, path: () => "/" },
  { name: "Polls", claimed: true, path: () => "/polls" },
  { name: "Comment", claimed: true, path: () => "/comment" },
  { name: "My comments", claimed: true, path: () => "/mine" },
  { name: "Assignment", claimed: true, path: (d) => `/assignments/${d.assignmentId}` },
  { name: "Session summary", claimed: true, path: (d) => `/summaries/${d.summarySessionId}` },
  { name: "not found", claimed: true, path: () => "/no-such-page" },
];

async function open(page: Page, route: StudentRoute) {
  const d = await demo();
  if (route.claimed) await usePhone(page);
  await page.goto(route.path(d));
  await settle(page);
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const route of ROUTES) {
  test.describe(`Student ${route.name}`, () => {
    test("mirrors under dir=rtl: start edge on the right, no overflow, axe still passes", async ({ page }) => {
      await open(page, route);
      await page.evaluate(() => document.documentElement.setAttribute("dir", "rtl"));
      await page.waitForTimeout(100);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      // The first thing on the screen sits against the right-hand edge of the app's column: the
      // Course plate's name in the app, the eyebrow on the welcome and claim pages.
      const column = (await page.locator(route.claimed ? ".binder" : "main").boundingBox())!;
      const first = route.claimed ? page.locator(".st-plate > b") : page.locator("main > :first-child");
      const box = (await first.boundingBox())!;
      expect(column.x + column.width - (box.x + box.width)).toBeLessThan(24);
      expect(box.x).toBeGreaterThanOrEqual(column.x);
      if (route.claimed) {
        // The tabs run right to left: Today first, on the right.
        const today = (await page.locator(".tabbar .tab").first().boundingBox())!;
        const mine = (await page.locator(".tabbar .tab").last().boundingBox())!;
        expect(today.x).toBeGreaterThan(mine.x);
      }
      await axe(page);
    });

    test("every target is at least 44px tall", async ({ page }) => {
      await open(page, route);
      const small = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("a[href], button, select, summary, label.choice, .hw-modes label, textarea, input:not([type=radio]):not([type=checkbox])")]
          .filter((el) => el.offsetParent !== null)
          .map((el) => ({ el, h: el.getBoundingClientRect().height }))
          .filter(({ h }) => h < 44)
          .map(({ el, h }) => `${el.tagName.toLowerCase()} "${el.textContent?.trim().slice(0, 30)}" ${Math.round(h)}px`),
      );
      expect(small).toEqual([]);
    });
  });
}

test("Today shows Check-in with an icon or a readout, never a checkbox lookalike", async ({ page }) => {
  await open(page, ROUTES[2]!);
  await expect(page.locator(".st-ci .st-ci-icon svg, .st-ci-ok .okro")).toHaveCount(1);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  // The Comment card has its own section, not under Assignments.
  const comment = page.getByRole("region", { name: "Comment" });
  await expect(comment.getByRole("link", { name: /Comment/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Assignments" }).getByRole("link", { name: /Comment/ })).toHaveCount(0);
});

test("a Poll: choose an answer, Send vote, then change it", async ({ page }, info) => {
  // One Poll is open at a time in the Course, so only one project opens one.
  test.skip(info.project.name !== "390", "opens a Poll in the shared demo Course");
  const d = await demo();
  await signIn(page);
  const topics = (await (await page.request.get(`/api/lecturer/courses/${d.courseId}/topics`)).json()) as { id: number }[];
  const res = await page.request.post(`/api/lecturer/courses/${d.courseId}/polls`, {
    data: { topicId: topics[0]!.id, question: "Which diagram shows who uses the system?", options: ["Use case diagram", "Class diagram"], correctOption: 0, explanation: "Actors are its users." },
  });
  expect(res.ok()).toBe(true);
  const poll = (await res.json()) as { id: number };
  expect((await page.request.post(`/api/lecturer/courses/${d.courseId}/polls/${poll.id}/open`)).ok()).toBe(true);
  await page.context().clearCookies();

  await usePhone(page);
  await page.goto("/polls");
  await settle(page);
  const card = page.locator("form.st-poll", { hasText: "Which diagram shows who uses the system?" });
  const send = card.getByRole("button", { name: "Send vote" });
  await expect(send).toBeDisabled();
  await card.getByRole("radio", { name: "Use case diagram" }).check();
  await axe(page);
  await send.click();
  await expect(card.getByText(/^Vote saved\./)).toBeVisible();
  await expect(card.getByRole("button", { name: "Change vote" })).toBeDisabled();
  await card.getByRole("radio", { name: "Class diagram" }).check();
  await card.getByRole("button", { name: "Change vote" }).click();
  await expect(card.getByRole("radio", { name: /Class diagram/ })).toBeChecked();
  await expect(card.getByRole("button", { name: "Change vote" })).toBeDisabled();
  await expect(page.getByText("Actors are its users.")).toHaveCount(0);
  await page.evaluate(() => document.documentElement.setAttribute("dir", "rtl"));
  await axe(page);

  // Closed and shared: the correct answer and why.
  await signIn(page);
  for (const verb of ["close", "share"]) {
    expect((await page.request.post(`/api/lecturer/courses/${d.courseId}/polls/${poll.id}/${verb}`)).ok()).toBe(true);
  }
  await page.context().clearCookies();
  await usePhone(page);
  await page.goto("/polls");
  await settle(page);
  const shared = page.locator("div.st-poll", { hasText: "Which diagram shows who uses the system?" });
  await expect(shared.locator(".res", { hasText: "Use case diagram" })).toContainText("Correct");
  await expect(shared.getByText("Actors are its users.")).toBeVisible();
  await axe(page);
  await page.screenshot({ path: info.outputPath("student.png") });
});

test("the Undo toast docks without covering Send", async ({ page }) => {
  await open(page, ROUTES[4]!);
  await page.getByLabel("Comment", { exact: true }).fill("Could you show the class diagram again?");
  const send = page.getByRole("button", { name: "Send to the Lecturer" });
  await send.click();
  const toast = page.locator(".toast");
  await expect(toast).toBeVisible();
  await expect(toast.getByRole("button", { name: "Undo" })).toBeVisible();
  // Typing again re-enables Send, so its box is where a tap would land.
  await page.getByLabel("Comment", { exact: true }).fill("And the sequence diagram.");
  const a = (await toast.boundingBox())!;
  const b = (await send.boundingBox())!;
  const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  expect(overlap).toBe(false);
  // The toast goes after a few seconds, so Undo first, then axe.
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(toast).toHaveCount(0);
  await axe(page);
});
