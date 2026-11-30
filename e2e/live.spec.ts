import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { settle, signIn } from "./fixtures";

/*
 * The live Session screen and the projector (#83): Prepare leaves Check-in closed; Start Session
 * opens Check-in and the projector window; the projector follows Check-in and the Polls, with Take
 * off screen; and whether a projector is connected comes from the server, so a projector in another
 * browser counts. Each viewport drives its own demo Course, so the two runs don't race.
 */

// Both tests drive the same Course: one after the other.
test.describe.configure({ mode: "serial" });

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const COURSE: Record<string, string> = { "1440": "Data Structures (demo)", "390": "Human–Computer Interaction (demo)" };

async function setUp(page: Page, courseName: string) {
  await signIn(page);
  const courses = (await (await page.request.get("/api/lecturer/courses")).json()) as { id: number; name: string }[];
  const course = courses.find((c) => c.name === courseName)!;
  const base = `/api/lecturer/courses/${course.id}`;
  const { today, sessions } = (await (await page.request.get(`${base}/sessions`)).json()) as {
    today: string;
    sessions: { id: number; date: string }[];
  };
  const session = sessions.find((s) => s.date === today)!;
  const { secret } = (await (await page.request.get(`${base}/projector`)).json()) as { secret: string };
  // Start from a closed Check-in window and nothing on the projector.
  await page.request.post(`${base}/sessions/${session.id}/attendance/window/close`);
  await page.request.post(`${base}/projector/take-off-screen`);
  return { base, live: `/lecturer/courses/${course.id}/sessions/${session.id}/live`, secret };
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} — ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

test("Prepare, Start Session and a projector that follows what's happening", async ({ page, browser }, info) => {
  test.setTimeout(60_000);
  const { base, live, secret } = await setUp(page, COURSE[info.project.name]!);
  const header = page.locator("header.departures");
  const status = page.locator("[data-s='att'] .status");

  // Prepare: the live screen with Check-in still closed.
  await page.goto(`${live}?prepare=1`);
  await settle(page);
  await expect(page).not.toHaveURL(/prepare/);
  // Not opened yet on a fresh server; closed when the suite runs again on the same one.
  await expect(status).toHaveText(/^Check-in (not opened yet|closed)$/);
  await expect(page.getByRole("button", { name: /^(Open|Reopen) check-in$/ })).toBeVisible();
  await expect(page.getByRole("switch")).toHaveCount(0); // no Show QR switch
  await expect(page.getByRole("button", { name: /Copy link|New link/ })).toHaveCount(0);

  // Start Session: Check-in opens and so does the projector window.
  const popup = page.waitForEvent("popup");
  await page.goto(`${live}?start=1`);
  const projectorWindow = await popup;
  await expect(status).toHaveText("Check-in open · QR on the projector");
  await expect(page).not.toHaveURL(/start/);
  await expect(page.getByRole("button", { name: "Close check-in" })).toBeVisible();
  await expect(projectorWindow.getByRole("heading", { name: "Scan to check in" })).toBeVisible({ timeout: 15_000 });
  await projectorWindow.close();
  await expect(header).toContainText("No projector connected");

  // A projector in another browser, as on a classroom PC.
  const classroom = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  // Closed even if a step fails, or the next run would still see a projector connected.
  try {
  const projector = await classroom.newPage();
  await projector.goto(`/p/${secret}`);
  await expect(projector.getByRole("heading", { name: "Scan to check in" })).toBeVisible();
  await expect(header).toContainText("Projector connected");
  await expect(header).toContainText("On screen: QR code and count");
  await expect(page.getByRole("button", { name: "Take off screen" })).toBeDisabled();
  await axe(page);
  await axe(projector);

  // A Poll goes up as soon as it opens, with the QR in the corner.
  const topics = (await (await page.request.get(`${base}/topics`)).json()) as { id: number; kind: string }[];
  const question = `Ready for the exercise? (${info.project.name})`;
  const poll = (await (
    await page.request.post(`${base}/polls`, {
      data: { topicId: topics.find((t) => t.kind === "general")!.id, question, options: ["Yes", "Not yet"], opensAt: "now" },
    })
  ).json()) as { id: number };
  await expect(projector.getByRole("heading", { name: question })).toBeVisible();
  await expect(projector.getByRole("img", { name: "QR code to check in" })).toBeVisible();
  await expect(header).toContainText(`On screen: Poll: “${question}”`);
  await axe(projector);

  // Closed, then its results shared: the results go up.
  await page.request.post(`${base}/polls/${poll.id}/close`);
  await page.request.post(`${base}/polls/${poll.id}/share`);
  await expect(projector.getByText("Results", { exact: true })).toBeVisible();
  await expect(header).toContainText(`On screen: Results: “${question}”`);
  await axe(projector);

  // Take off screen clears the results but not the QR while Check-in is open.
  await page.getByRole("button", { name: "Take off screen" }).click();
  await expect(projector.getByRole("heading", { name: "Scan to check in" })).toBeVisible();
  await expect(header).toContainText("On screen: QR code and count");

  // Closing Check-in takes the QR down: the idle screen.
  await page.getByRole("button", { name: "Close check-in" }).click();
  await expect(status).toHaveText("Check-in closed");
  await expect(page.getByRole("button", { name: "Reopen check-in" })).toBeVisible();
  await expect(projector.getByText("Waiting for the Lecturer")).toBeVisible();
  await expect(header).toContainText("On screen: Nothing");
  await axe(projector);

  } finally {
    await classroom.close();
  }
  await expect(header).toContainText("No projector connected");
});

test("Who's here filters as you type", async ({ page }, info) => {
  const { live } = await setUp(page, COURSE[info.project.name]!);
  await page.goto(live);
  await settle(page);
  await page.getByRole("button", { name: /Who’s here/ }).click();
  const list = page.locator("#who-list");
  const before = await list.locator("li").count();
  expect(before).toBeGreaterThan(1);
  const first = (await list.locator(".who-name").first().textContent())!;
  await page.getByRole("searchbox", { name: "Filter Who’s here" }).fill(first.slice(0, 4));
  await expect(list.locator(".who-name").first()).toHaveText(first);
  expect(await list.locator("li").count()).toBeLessThan(before);
  await axe(page);
});
