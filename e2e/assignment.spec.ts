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

test("a graded Assignment: points add up to 100, a surprising grade comes first, the Student sees the grade", async ({ page: lecturer, browser, baseURL }, info) => {
  test.slow();
  await signIn(lecturer);
  const { courseId } = await demo();
  const base = `/api/lecturer/courses/${courseId}/assignments`;
  const phoneContext = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  const phone = await phoneContext.newPage();
  await usePhone(phone);
  const handIn = async (id: number) =>
    expect((await phone.request.post(`/api/student/assignments/${id}/submission`, { data: { text: "He go to school every day." } })).ok()).toBe(true);
  /** Hands in and saves a Review with these points for the two Criteria. */
  const review = async (id: number, points: [number, number]) => {
    await handIn(id);
    const a = (await (await lecturer.request.get(`${base}/${id}`)).json()) as { criteria: { id: number }[]; submissions: { id: number }[] };
    const levels = a.criteria.map((c, i) => ({ criterionId: c.id, points: points[i], evidence: "", feedback: "Good." }));
    expect((await lecturer.request.put(`${base}/${id}/submissions/${a.submissions[0]!.id}/review`, { data: { levels } })).ok()).toBe(true);
  };
  // Two earlier Checked grades of 90. Each viewport has its own days, so neither sees the other's.
  const offset = info.project.name === "390" ? 40 : 60;
  const daysAgo = (n: number) => new Date(Date.now() - (offset - n) * 24 * 60 * 60 * 1000).toISOString();
  for (const n of [1, 2]) {
    const res = await lecturer.request.post(base, {
      data: { title: `Unit ${n} ${info.project.name}`, instructions: "Write.", dueAt: daysAgo(n), graded: true,
        criteria: [{ label: "Reading", points: 60 }, { label: "Writing", points: 40 }] },
    });
    await review(((await res.json()) as { id: number }).id, [60, 30]);
  }

  // The form says what the points add up to.
  await lecturer.goto(`/lecturer/courses/${courseId}/assignments/new`);
  await settle(lecturer);
  const title = `Unit 3 ${info.project.name}`;
  await lecturer.getByLabel("Grade out of 100").check();
  await lecturer.getByLabel("Title").fill(title);
  await lecturer.getByLabel("Instructions").fill("Write five sentences about your day.");
  await lecturer.getByLabel("Answer key (optional)").fill("Ignore spelling.");
  await lecturer.getByLabel("Criterion 1", { exact: true }).fill("Verbs");
  await lecturer.getByLabel("Points for Criterion 1", { exact: true }).fill("60");
  await lecturer.getByLabel("What earns the points for Criterion 1").fill("10 off for each wrong verb.");
  await lecturer.getByLabel("Criterion 2", { exact: true }).fill("Full sentences");
  await lecturer.getByLabel("Points for Criterion 2", { exact: true }).fill("30");
  await lecturer.getByRole("button", { name: "Create Assignment" }).click();
  await expect(lecturer.getByText("The points must add up to 100. They add up to 90 now.")).toBeVisible();
  await axe(lecturer);
  await lecturer.screenshot({ path: info.outputPath("graded-form.png"), fullPage: true });
  await lecturer.getByLabel("Points for Criterion 2", { exact: true }).fill("40");
  await expect(lecturer.getByText("100 of 100 points")).toBeVisible();

  // Saved through the API with a due date in the past, so it can be reviewed now.
  const res = await lecturer.request.post(base, {
    data: { title, instructions: "Write.", dueAt: daysAgo(3), graded: true, gradingNotes: "Ignore spelling.",
      criteria: [{ label: "Verbs", points: 60, guidance: "10 off for each wrong verb." }, { label: "Full sentences", points: 40 }] },
  });
  const { id } = (await res.json()) as { id: number };
  await handIn(id);
  await lecturer.goto(`/lecturer/courses/${courseId}/assignments/${id}`);
  await settle(lecturer);
  await lecturer.getByRole("button", { name: "Start review run" }).click();
  const row = lecturer.locator(".hw-subs tbody tr").first();
  await expect(row.getByText("Draft", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: /^Check / }).click();
  const editor = lecturer.locator(".hw-editor");
  await editor.getByLabel("Points of 60").fill("61");
  await editor.getByRole("button", { name: "Save Review" }).click();
  await expect(editor.getByText("Give 0 to 60 points, in whole or half points.")).toBeVisible();
  await editor.getByLabel("Points of 60").fill("22.5");
  await editor.getByLabel("Points of 40").fill("20");
  await expect(editor.getByText("42.5 of 100")).toBeVisible();
  await axe(lecturer);
  await lecturer.screenshot({ path: info.outputPath("graded-editor.png"), fullPage: true });
  await editor.getByRole("button", { name: "Save Review" }).click();
  await expect(row).toContainText("42.5 of 100");
  await expect(row).toContainText("Lower than usual");
  await expect(row).toContainText("usually about 90");
  await expect(lecturer.getByText("1 surprising grade is listed first.")).toBeVisible();
  await axe(lecturer);
  await lecturer.screenshot({ path: info.outputPath("graded-list.png"), fullPage: true });

  expect((await lecturer.request.post(`${base}/${id}/release`, { data: {} })).ok()).toBe(true);
  await phone.goto(`/assignments/${id}`);
  await settle(phone);
  const mine = phone.getByRole("region", { name: "Your Review" });
  await expect(mine).toContainText("42.5 of 100");
  await expect(mine).toContainText("22.5 of 60");
  await expect(phone.getByText(/Ignore spelling|10 off|than usual/)).toHaveCount(0);
  await axe(phone);
  await phone.screenshot({ path: info.outputPath("graded-student.png"), fullPage: true });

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
