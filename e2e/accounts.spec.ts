import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { settle, signIn } from "./fixtures";

/*
 * Lecturer accounts (#136): the Admin adds a Lecturer, who sets a password from the link and is
 * told the Admin can Step in; the Admin steps in and helps; the Lecturer sees what was changed.
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const PASSWORD = "four small green frogs";

async function look(page: Page) {
  await settle(page);
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test("a new Lecturer, from the Admin's link to the list of what the Admin changed", async ({ page: admin, browser, baseURL }, info) => {
  test.slow();
  const width = info.project.name;
  const name = `Maya Katz ${width}`;
  const idNumber = `70${width}`;
  await signIn(admin);
  await admin.goto("/lecturer");
  await admin.getByRole("button", { name: "Dr Maya Feld" }).click();
  await admin.getByRole("link", { name: "Lecturers" }).click();
  await admin.getByRole("button", { name: "Add Lecturer" }).click();
  await admin.getByRole("button", { name: "Add and get their link" }).click();
  await expect(admin.getByText("Enter the Lecturer’s name.")).toBeVisible();
  await admin.getByLabel("Name").fill(name);
  await admin.getByLabel("Lecturer ID").fill(idNumber);
  await admin.getByRole("button", { name: "Add and get their link" }).click();
  const link = await admin.getByLabel("One-time link").inputValue();
  expect(link).toMatch(/\/lecturer\/set-password#[\w-]{40,}$/);
  await look(admin);
  await admin.getByRole("button", { name: "Done" }).click();
  const card = admin.locator(".lecturer-card", { hasText: name });
  await expect(card.getByText("No password yet")).toBeVisible();
  await look(admin);

  // The Lecturer opens it on their own computer.
  const theirs = await browser.newContext({ baseURL, viewport: admin.viewportSize()!, locale: "en-GB" });
  const maya = await theirs.newPage();
  await maya.goto(link);
  await expect(maya.getByText(`Welcome, ${name}.`)).toBeVisible();
  await look(maya);
  await maya.getByLabel("New password").fill("short");
  await maya.getByLabel("The same password again").fill("short");
  await maya.getByRole("button", { name: "Save and sign in" }).click();
  await expect(maya.getByText("Use at least 10 characters.")).toBeVisible();
  await maya.getByLabel("New password").fill(PASSWORD);
  await maya.getByLabel("The same password again").fill(PASSWORD);
  await maya.getByRole("button", { name: "Save and sign in" }).click();
  await expect(maya.getByRole("heading", { name: "Your Courses" })).toBeVisible();
  await expect(maya.getByText("The admin who runs Class Connect can open your Courses to help you.")).toBeVisible();
  await expect(maya.getByText("No Courses yet.")).toBeVisible();
  await look(maya);
  await maya.getByRole("button", { name: "Got it" }).click();
  await expect(maya.getByText("The admin who runs Class Connect")).toHaveCount(0);
  await maya.getByRole("button", { name: "+ New Course" }).click();
  await maya.getByLabel("Course name").fill("Biology 9A");
  await maya.getByRole("button", { name: "Create Course" }).click();
  await expect(maya.getByRole("heading", { level: 1 })).toHaveText("Biology 9A");

  // The link is used up, and the Admin's page isn't there for them.
  const stranger = await browser.newPage();
  await stranger.goto(link);
  await expect(stranger.getByText("This link has been used or is too old. Ask for a new one.")).toBeVisible();
  await stranger.close();
  await maya.goto("/lecturer/lecturers");
  await expect(maya.getByRole("heading", { level: 1 })).toHaveText("Not found");

  // The Admin steps in, and the bar stays while they work.
  await admin.reload();
  await expect(card.getByText("Biology 9A, 0 Students")).toBeVisible();
  await admin.screenshot({ path: info.outputPath("lecturers.png"), fullPage: true });
  await card.getByRole("button", { name: /^Step in/ }).click();
  const bar = admin.getByRole("region", { name: "Stepped in" });
  await expect(bar).toContainText(`You’re in ${name}’s Courses until`);
  await expect(admin.locator(".course-card")).toHaveCount(1);
  await admin.getByRole("link", { name: /Biology 9A/ }).click();
  await expect(bar).toBeVisible();
  await admin.getByRole("button", { name: "New Session" }).waitFor();
  await look(admin);
  await admin.screenshot({ path: info.outputPath("stepped-in.png") });
  await admin.goto(`${new URL(admin.url()).pathname}/roster`);
  await admin.getByRole("button", { name: "Add Student" }).click();
  await admin.getByLabel("Student ID").fill("1001");
  await admin.getByLabel("Name", { exact: true }).fill("Dana Levi");
  await admin.getByRole("dialog").getByRole("button", { name: "Add Student" }).click();
  await expect(admin.getByRole("cell", { name: "Dana Levi", exact: true })).toBeVisible();
  await bar.getByRole("button", { name: "Step out" }).click();
  await expect(admin.getByRole("heading", { level: 1 })).toHaveText("Lecturers");
  await expect(bar).toHaveCount(0);
  await expect(card.getByText("Biology 9A, 1 Student")).toBeVisible();
  // Out again, the Admin has their own Courses.
  await admin.goto("/lecturer");
  await expect(admin.getByRole("link", { name: /Software Engineering \(demo\)/ })).toBeVisible();
  await expect(admin.getByRole("link", { name: /Biology 9A/ })).toHaveCount(0);

  // The Lecturer sees it, and changes their password.
  await maya.goto("/lecturer/account");
  const list = maya.getByRole("region", { name: "When the admin stepped in" });
  await expect(list.getByText("Added a Student")).toBeVisible();
  await expect(list).toContainText("Biology 9A");
  await look(maya);
  await maya.screenshot({ path: info.outputPath("account.png"), fullPage: true });
  await maya.getByLabel("Password now").fill(PASSWORD);
  await maya.getByLabel("New password", { exact: true }).fill(`${PASSWORD} again`);
  await maya.getByLabel("The new password again").fill(`${PASSWORD} again`);
  await maya.getByRole("button", { name: "Change password" }).click();
  await expect(maya.getByText("Password changed.")).toBeVisible();

  // Paused, their next click asks them to sign in, and says why they can't.
  await admin.goto("/lecturer/lecturers");
  await card.getByRole("button", { name: `Pause ${name}` }).click();
  await admin.getByRole("alertdialog").getByRole("button", { name: "Pause Lecturer" }).click();
  await expect(card.getByText("Paused")).toBeVisible();
  await maya.goto("/lecturer");
  await maya.getByLabel("Lecturer ID").fill(idNumber);
  await maya.getByLabel("Password").fill(`${PASSWORD} again`);
  await maya.getByRole("button", { name: "Sign in" }).click();
  await expect(maya.getByText("Your account is paused. Ask the admin.")).toBeVisible();
  await look(maya);

  await card.getByRole("button", { name: `Delete ${name}` }).click();
  await expect(admin.getByRole("alertdialog")).toContainText("This deletes 1 Course with 1 Student");
  await admin.getByRole("alertdialog").getByRole("button", { name: "Delete everything" }).click();
  await expect(card).toHaveCount(0);
  await theirs.close();
});
