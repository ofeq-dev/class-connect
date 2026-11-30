import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { demo, settle, signIn, usePhone } from "./fixtures";

/*
 * The Assignment screens through the review flow (#85): Checked with Looks right, the Criteria
 * lock and Edit Criteria discarding the Reviews, Share reviews asking first about unchecked
 * drafts, and the Student seeing their Submission and then their Review. axe runs at each step.
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

/** A fresh Assignment of the demo Course, due yesterday, with the claimed phone's (Late) Submission. */
async function assignmentWithSubmission(page: Page, title: string) {
  const d = await demo();
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const res = await page.request.post(`/api/lecturer/courses/${d.courseId}/assignments`, {
    data: { title, instructions: "Write three use cases for a library.", dueAt: yesterday, criteria: ["Actors", "Goals", "Main flow"] },
  });
  expect(res.ok()).toBe(true);
  const { id } = (await res.json()) as { id: number };
  return { courseId: d.courseId, id };
}

test("the review flow: Looks right, Edit Criteria, Share reviews and the Student's view", async ({ page: lecturer, browser, baseURL }, info) => {
  test.slow();
  const title = `Use cases ${info.project.name}`;
  await signIn(lecturer);
  const { courseId, id } = await assignmentWithSubmission(lecturer, title);

  // The Student hands in (Late) and can open what they handed in; no Review yet.
  const phoneContext = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  const phone = await phoneContext.newPage();
  await usePhone(phone);
  await phone.goto(`/assignments/${id}`);
  await settle(phone);
  await phone.getByLabel("Your work").fill("The librarian lends a book to a member. The member returns it.");
  await phone.getByRole("button", { name: "Hand in" }).click();
  await expect(phone.getByText("Your Review will appear here when your Lecturer shares it.")).toBeVisible();
  await phone.getByText("See what you handed in").click();
  await expect(phone.getByText("The librarian lends a book to a member.")).toBeVisible();
  await axe(phone);

  await lecturer.goto(`/lecturer/courses/${courseId}/assignments/${id}`);
  await settle(lecturer);
  await expect(lecturer.getByRole("heading", { level: 1 })).toHaveText(title);
  await expect(lecturer.getByText("Starting the review run locks the Criteria.")).toBeVisible();
  await axe(lecturer);

  // The review run drafts the Review; the Criteria lock.
  await lecturer.getByRole("button", { name: "Start review run" }).click();
  const row = lecturer.locator(".hw-subs tbody tr").first();
  await expect(row.getByText("Draft", { exact: true })).toBeVisible();
  await expect(lecturer.getByText("0 of 1 checked").first()).toBeVisible();
  await expect(lecturer.getByText("Locked while there are Reviews. Edit Criteria discards them.")).toBeVisible();
  await expect(lecturer.getByRole("button", { name: /Review \d+ more|Start review run/ })).toHaveCount(0);

  // Check opens the editor beside the Submission; Looks right checks it as drafted.
  await row.getByRole("button", { name: /^Check / }).click();
  const editor = lecturer.locator(".hw-editor");
  await expect(editor.getByRole("region", { name: /Submission/ })).toContainText("The librarian lends a book");
  await expect(editor.getByRole("group")).toHaveCount(3);
  await axe(lecturer);
  await editor.getByRole("button", { name: "Looks right" }).click();
  await expect(row.getByText("Checked", { exact: true })).toBeVisible();
  await expect(lecturer.getByText("1 of 1 checked").first()).toBeVisible();

  // Edit Criteria discards the Reviews after a confirm, then the Criteria are editable again.
  await lecturer.getByRole("button", { name: "Edit Criteria" }).click();
  const discard = lecturer.getByRole("alertdialog");
  await expect(discard.getByRole("heading")).toHaveText("Discard 1 Review?");
  await discard.getByRole("button", { name: "Discard Reviews" }).click();
  const edit = lecturer.getByRole("dialog", { name: "Edit Assignment" });
  await expect(edit.getByLabel("Criterion 1", { exact: true })).toHaveValue("Actors");
  await axe(lecturer);
  await edit.getByLabel("Criterion 3", { exact: true }).fill("Main and alternative flows");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toBeHidden();
  await expect(lecturer.getByText("Main and alternative flows")).toBeVisible();
  await expect(row.getByText("Not reviewed")).toBeVisible();

  // Run again and share with the draft unchecked: the confirm says so.
  await lecturer.getByRole("button", { name: "Start review run" }).click();
  await expect(row.getByText("Draft", { exact: true })).toBeVisible();
  await expect(lecturer.locator(".top .tag")).toHaveText("Ready to share");
  await lecturer.getByRole("button", { name: "Share reviews with Students" }).click();
  const ask = lecturer.getByRole("dialog");
  await expect(ask.getByRole("heading")).toHaveText("1 Review is an unchecked automatic draft. Share anyway?");
  await ask.getByRole("button", { name: "Share anyway" }).click();
  await expect(lecturer.locator(".top .stamp")).toHaveText("Reviews shared");
  await expect(row.getByText("Shared", { exact: true })).toBeVisible();
  await expect(lecturer.getByRole("button", { name: "Edit Criteria" })).toHaveCount(0);
  await expect(lecturer.getByText("Locked for good: the Reviews are shared.")).toBeVisible();
  await axe(lecturer);

  // The Student sees their Review, by Criterion name, with no "Q1".
  await phone.reload();
  await settle(phone);
  const review = phone.getByRole("region", { name: "Your Review" });
  await expect(review).toContainText("Main and alternative flows");
  await expect(review).toContainText(/Not yet|Partly|Got it/);
  await expect(phone.getByText(/\bQ\d\b/)).toHaveCount(0);
  await axe(phone);

  await phoneContext.close();
});

test("New Assignment: one column, the reason Draft with AI is off, Create Assignment", async ({ page }) => {
  await signIn(page);
  const d = await demo();
  await page.goto(`/lecturer/courses/${d.courseId}/assignments/new`);
  await settle(page);
  await expect(page.getByRole("button", { name: "Draft with AI" })).toBeDisabled();
  await expect(page.getByText("Write the instructions first, then Draft with AI.")).toBeVisible();
  await page.getByRole("button", { name: "Create Assignment" }).click();
  await expect(page.getByText("Enter a title for the Assignment.")).toBeVisible();
  await expect(page.getByText("Choose the date and time it is due.")).toBeVisible();
  await axe(page);
});
