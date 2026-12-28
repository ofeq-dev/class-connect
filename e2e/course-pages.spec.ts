import { expect, test, type Page } from "@playwright/test";
import { LECTURER } from "./env";
import { demo, settle, signIn } from "./fixtures";

/*
 * The Lecturer's way in, the Courses page and the Course page (#82): one sign-in link, the
 * sign-in form, the account menu on every Lecturer screen, Course cards, and the Course page's
 * Sessions, dialogs and Roster line, with the projector link in Course settings.
 */

async function go(page: Page, path: string) {
  await page.goto(path);
  await settle(page);
}

test.describe("way in", () => {
  test("the welcome page has one Lecturer sign-in link", async ({ page }) => {
    await go(page, "/");
    await expect(page.locator('a[href="/lecturer"]')).toHaveCount(1);
    await expect(page.getByRole("link", { name: /Lecturer sign-in/ })).toBeVisible();
  });

  test("sign-in keeps the button enabled and shows errors under the fields on submit", async ({ page }) => {
    await go(page, "/lecturer");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Lecturer sign-in");
    const signInButton = page.getByRole("button", { name: "Sign in" });
    await expect(signInButton).toBeEnabled();
    await signInButton.click();
    const id = page.getByLabel("Lecturer ID");
    await expect(id).toBeFocused();
    await expect(id).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator(".errmsg", { hasText: "Enter your Lecturer ID." })).toBeVisible();
    await expect(page.locator(".errmsg", { hasText: "Enter your password." })).toBeVisible();

    const back = page.getByRole("link", { name: "Back" });
    const box = (await back.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
  });

  test("a wrong password is reported under the form, and the right one signs in", async ({ page }) => {
    await go(page, "/lecturer");
    await page.getByLabel("Lecturer ID").fill(LECTURER.idNumber);
    await page.getByLabel("Password").fill("not-it");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toContainText("isn't right");
    await page.getByLabel("Password").fill(LECTURER.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your Courses");
  });
});

test.describe("signed in", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test("every Lecturer screen has the account menu, named by the Lecturer, and never shows the Lecturer ID", async ({ page }) => {
    const d = await demo();
    const course = `/lecturer/courses/${d.courseId}`;
    for (const path of ["/lecturer", course, `${course}/roster`, `${course}/settings`, `${course}/comments`, `${course}/topics`,
      `${course}/sessions/${d.todaySessionId}/live`, `${course}/sessions/${d.summarySessionId}/summary`, `${course}/assignments/${d.assignmentId}`]) {
      await go(page, path);
      const account = page.getByRole("button", { name: LECTURER.name, exact: true });
      await expect(account, path).toBeVisible();
      await expect(page.locator("body"), path).not.toContainText(LECTURER.idNumber);
    }
    const account = page.getByRole("button", { name: LECTURER.name, exact: true });
    await account.click();
    // Their own, then everyone's against the limit they share.
    await expect(page.getByText(/AI requests today: \d+/)).toBeVisible();
    await expect(page.getByText(/Everyone: \d+ of 1,000/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Your account" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Lecturers" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Diagnostics/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    await expect(page.locator("body")).not.toContainText("LLM requests");
  });

  test("the Course menu holds only Course things", async ({ page }) => {
    const d = await demo();
    await go(page, `/lecturer/courses/${d.courseId}`);
    await page.getByRole("button", { name: "Course", exact: true }).click();
    const items = page.locator(".menu:not([hidden]) > *");
    await expect(items).toHaveText(["Roster", "Topics", "All comments", "Download attendance sheet", "Course settings"]);
  });

  test("each Course card is one link with its facts, and New Course opens a dialog", async ({ page }) => {
    const d = await demo();
    await go(page, "/lecturer");
    const card = page.getByRole("link", { name: new RegExp(`^${d.courseName.replace(/[()]/g, "\\$&")}`) });
    await expect(card).toContainText(/Next Session (today|\w{3} \d+ \w{3}) \d\d:\d\d/);
    await expect(card).toContainText(/\d+ Students?/);
    await expect(card).toContainText(/open Comments?/);
    await expect(page.locator("body")).not.toContainText("Open the Course desk");

    await page.getByRole("button", { name: "+ New Course" }).click();
    const dialog = page.getByRole("dialog", { name: "New Course" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Create Course" }).click();
    await expect(dialog.getByLabel("Course name")).toBeFocused();
    await expect(dialog.locator(".errmsg")).toHaveText("Enter the Course’s name.");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("the Course page: the Roster line, Start Session and Prepare, and no Projector section", async ({ page }) => {
    const d = await demo();
    await go(page, `/lecturer/courses/${d.courseId}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(d.courseName);
    await expect(page.locator("body")).not.toContainText("Course desk");
    const rosterLine = page.getByRole("link", { name: /^\d+ Students?\s*,\s*\d+ phones? claimed$/ });
    await expect(rosterLine).toHaveAttribute("href", `/lecturer/courses/${d.courseId}/roster`);

    const live = `/lecturer/courses/${d.courseId}/sessions/${d.todaySessionId}/live`;
    const today = page.locator(".today").filter({ has: page.locator(`a[href^="${live}"]`) });
    const start = today.getByRole("link", { name: /^(Start Session|Return to Session)$/ });
    if ((await start.textContent()) === "Start Session") {
      await expect(start).toHaveAttribute("href", `${live}?start=1`);
      await expect(today.getByRole("link", { name: "Prepare" })).toHaveAttribute("href", `${live}?prepare=1`);
    } else {
      await expect(start).toHaveAttribute("href", live);
    }
    await expect(page.getByRole("heading", { name: "Projector window" })).toHaveCount(0);
    await expect(page.locator("select")).toHaveCount(0);

    // Two columns at desktop width: Sessions beside Comments.
    const sessions = (await page.getByRole("heading", { name: "Sessions", exact: true }).boundingBox())!;
    const comments = (await page.getByRole("heading", { name: "Comments", exact: true }).boundingBox())!;
    if (page.viewportSize()!.width >= 1000) expect(comments.x).toBeGreaterThan(sessions.x + sessions.width);
    else expect(comments.y).toBeGreaterThan(sessions.y);
  });

  test("Edit Session opens a dialog with the Session's own times", async ({ page }) => {
    const d = await demo();
    await go(page, `/lecturer/courses/${d.courseId}`);
    await page.getByRole("button", { name: /^Edit \w{3} \d+ \w{3} \d\d:\d\d$/ }).first().click();
    const dialog = page.getByRole("dialog", { name: /^Edit / });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Starts")).toHaveValue(/^\d\d:\d\d$/);
    await expect(dialog.getByRole("button", { name: "Save Session" })).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  });

  test("Course settings copies the projector link and asks before making a new one", async ({ page, context }) => {
    const d = await demo();
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await go(page, `/lecturer/courses/${d.courseId}/settings`);
    await expect(page.getByRole("heading", { name: "Projector" })).toBeVisible();
    await expect(page.getByLabel("Projector link")).toHaveValue(new RegExp(`/p/${d.projectorSecret}$`));
    await page.getByRole("button", { name: "Copy link" }).click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    await page.getByRole("button", { name: "New link" }).click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm).toContainText("The old one stops working");
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByLabel("Projector link")).toHaveValue(new RegExp(`/p/${d.projectorSecret}$`));
  });
});
