import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { settle, signIn } from "./fixtures";

/*
 * A Homework only Course (#122) from nothing to printed Reviews: name it, paste names, set a
 * graded Assignment, add the work, review, check, print. No screen on the way may mention phones.
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
// "QR" is allowed: the printed homework has one. A QR code for phones would say Check-in or phone.
const PHONE_WORDS = /\bphones?\b|check-?in|\bClaim|projector|\bPolls?\b|\bSessions?\b|\bComments?\b|Share reviews|Help match/i;

/** axe, no sideways overflow, and no phone words in what's on screen, the title or a label. */
async function look(page: Page, { setting = false } = {}) {
  await settle(page);
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const words = await page.evaluate(() =>
    [
      document.title,
      document.body.innerText,
      ...[...document.querySelectorAll("[aria-label], [placeholder], [title]")].flatMap((e) =>
        ["aria-label", "placeholder", "title"].map((a) => e.getAttribute(a) ?? ""),
      ),
    ].join("\n"),
  );
  // The setting itself says it's for teaching without phones.
  const text = setting ? words.replace("For teaching without phones.", "") : words;
  expect(text.match(PHONE_WORDS)?.[0]).toBeUndefined();
}

test("a Homework only Course, from its name to printed Reviews", async ({ page }, info) => {
  test.slow();
  await signIn(page);
  await page.goto("/lecturer");
  await page.getByRole("button", { name: "+ New Course" }).click();
  const name = `English 7B ${info.project.name}`;
  await page.getByLabel("Course name").fill(name);
  await page.getByLabel("Homework only").check();
  await page.getByRole("button", { name: "Create Course" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  await look(page);
  const base = new URL(page.url()).pathname;

  // The Course menu has only what's left.
  await page.getByRole("button", { name: "Course", exact: true }).click();
  await expect(page.getByRole("link", { name: "Course settings" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Topics|All comments/ })).toHaveCount(0);
  await look(page);
  await page.keyboard.press("Escape");

  // Names alone are enough.
  await page.getByRole("link", { name: "No Students yet: add their names" }).click();
  await page.getByLabel("Names, one on each line").fill("Dana Levi\nOmar Haddad\nנועה כהן");
  await page.getByRole("button", { name: "Add names" }).click();
  await expect(page.getByText("Added 3.")).toBeVisible();
  await expect(page.getByRole("cell", { name: "נועה כהן", exact: true })).toBeVisible();
  await look(page);
  await page.screenshot({ path: info.outputPath("ho-roster.png"), fullPage: true });

  // Graded and due today without being asked.
  await page.goto(`${base}/assignments/new`);
  await settle(page);
  await expect(page.getByLabel("Grade out of 100")).toBeChecked();
  await page.getByLabel("Title").fill("My day");
  await page.getByLabel("Questions", { exact: true }).fill("Write three sentences about your day.");
  await page.getByRole("button", { name: "Draft with AI" }).click();
  await expect(page.getByText("100 of 100 points")).toBeVisible();
  await look(page);
  await page.getByRole("button", { name: "Create Assignment" }).click();
  await expect(page.getByText("type in each Student’s work beside them, then start the review run.")).toBeVisible();
  await look(page);

  // The work, one Student after another without closing the form.
  await page.getByRole("button", { name: "Add a Submission" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a Submission" });
  await expect(dialog.getByText("3 still to add.")).toBeVisible();
  await dialog.getByRole("button", { name: "Add Submission" }).click();
  await expect(dialog.getByText("Choose the Student.")).toBeVisible();
  await look(page);
  for (const [student, work, left] of [
    ["Dana Levi", "He go to school. She like football.", 2],
    ["Omar Haddad", "I woke up late and I missed the bus.", 1],
  ] as const) {
    await dialog.getByLabel("Student", { exact: true }).selectOption({ label: student });
    await dialog.getByLabel("Their work", { exact: true }).fill(work);
    await dialog.getByRole("button", { name: "Add Submission" }).click();
    await expect(dialog.getByText(`Added ${student}. ${left} still to add.`)).toBeVisible();
  }
  await dialog.getByRole("button", { name: "Done" }).click();

  // Reviewed at once, though it's due tonight.
  await page.getByRole("button", { name: "Start review run" }).click();
  const rows = page.locator(".hw-subs tbody tr:not(.hw-editor-row)");
  await expect(rows.getByText("Draft", { exact: true })).toHaveCount(2);
  await expect(rows.getByText("Late")).toHaveCount(0);
  await expect(page.getByText("Nothing to print yet: check a Review first.")).toBeVisible();
  const dana = rows.filter({ hasText: "Dana Levi" });
  await dana.getByRole("button", { name: /^Check / }).click();
  await page.getByRole("button", { name: "Looks right" }).click();
  await expect(dana.getByText("Checked", { exact: true })).toBeVisible();
  await expect(page.locator(".top .tag")).toHaveText("1 of 2 checked");
  await look(page);
  await page.screenshot({ path: info.outputPath("ho-assignment.png"), fullPage: true });

  // Only the checked one prints.
  await page.getByRole("link", { name: "Print Reviews" }).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Dana Levi"]);
  await expect(page.getByText("1 not checked, so left out.")).toBeVisible();
  await look(page);
  await page.goBack();
  const omar = rows.filter({ hasText: "Omar Haddad" });
  await omar.getByRole("button", { name: /^Check / }).click();
  await page.getByRole("button", { name: "Looks right" }).click();
  await expect(page.locator(".top .tag")).toHaveText("All checked");
  await page.getByRole("link", { name: "Print Reviews" }).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Dana Levi", "Omar Haddad"]);
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("button", { name: "Print", exact: true })).toBeHidden();
  const pdf = (await page.pdf({ preferCSSPageSize: true, path: info.outputPath("reviews.pdf") })).toString("latin1");
  expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(2);
  await page.screenshot({ path: info.outputPath("ho-print.png"), fullPage: true });
  await page.emulateMedia({ media: "screen" });

  // A Submission added by mistake can be taken back.
  await page.goBack();
  await omar.getByRole("button", { name: "Remove Omar Haddad’s Submission" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove Submission" }).click();
  await expect(rows).toHaveCount(1);

  // Pages about Sessions and Comments lead back to the Course; the settings bring them back.
  await page.goto(`${base}/comments`);
  await expect(page.getByRole("heading", { name: "Assignments" })).toBeVisible();
  await look(page);
  await page.screenshot({ path: info.outputPath("ho-course.png"), fullPage: true });
  await page.goto(`${base}/settings`);
  await look(page, { setting: true });
  await page.getByLabel("Homework only").uncheck();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.goto(base);
  await expect(page.getByRole("heading", { name: "Sessions", exact: true })).toBeVisible();
  await page.goto(`${base}/roster`);
  await expect(page.getByText("Needs a student ID")).toHaveCount(3);
});
