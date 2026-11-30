import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { demo, settle, signIn } from "./fixtures";

/*
 * Roster, Topics, Course settings and the Session summary (#87): filtering, dialogs in place of
 * inline forms, the settings' check rows, and the summary editor's toolbar and preview. Nothing
 * here saves, so the shared demo data stays as the other specs expect it.
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function go(page: Page, path: (courseBase: string, d: Awaited<ReturnType<typeof demo>>) => string) {
  const d = await demo();
  await page.goto(path(`/lecturer/courses/${d.courseId}`, d));
  await settle(page);
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test.describe("Roster", () => {
  test("filters by name or student ID, and by Claim", async ({ page }) => {
    await go(page, (c) => `${c}/roster`);
    const rows = page.locator("table.roster tbody tr");
    const total = await rows.count();
    expect(total).toBeGreaterThan(5);

    await page.getByLabel("Find a Student").fill("1001");
    await expect(rows).toHaveCount(1);
    await expect(page.getByText(`1 of ${total} Students shown`)).toBeVisible();

    await page.getByLabel("Find a Student").fill("no such student");
    await expect(page.getByText("No Students match.")).toBeVisible();
    await page.getByLabel("Find a Student").fill("");

    await page.getByRole("button", { name: "Claimed", exact: true }).click();
    const claimed = await rows.count();
    expect(claimed).toBeLessThan(total);
    await expect(rows.getByRole("button", { name: /Claim$/ })).toHaveCount(claimed);

    await page.getByRole("button", { name: "Not claimed", exact: true }).click();
    await expect(rows).toHaveCount(total - claimed);
    // Claim reset is left out on unclaimed rows, not greyed out.
    await expect(rows.getByRole("button", { name: /Claim$/ })).toHaveCount(0);
  });

  test("Add Student opens a dialog that checks its fields and closes on Esc", async ({ page }) => {
    await go(page, (c) => `${c}/roster`);
    await page.getByRole("button", { name: "Add Student" }).click();
    const dialog = page.getByRole("dialog", { name: "Add Student" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Add Student" }).click();
    await expect(dialog.getByLabel("Student ID")).toBeFocused();
    await expect(dialog.getByText("Enter the Student’s student ID.")).toBeVisible();
    await axe(page);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("Edit opens the Student in a dialog", async ({ page }) => {
    await go(page, (c) => `${c}/roster`);
    await page.locator("table.roster tbody tr").first().getByRole("button", { name: /^Edit / }).click();
    const dialog = page.getByRole("dialog", { name: /^Edit / });
    await expect(dialog.getByLabel("Student ID")).not.toHaveValue("");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  });

  test("Import is a drop zone with a Choose CSV… button and a sample row", async ({ page }) => {
    await go(page, (c) => `${c}/roster`);
    await expect(page.getByText("Choose CSV…")).toBeVisible();
    await expect(page.getByText("1001,Dana Levi")).toBeVisible();
    await expect(page.getByLabel("Roster CSV file")).toHaveAttribute("type", "file");
  });
});

test.describe("Topics", () => {
  test("New Topic and Rename open in a dialog", async ({ page }) => {
    await go(page, (c) => `${c}/topics`);
    await expect(page.getByRole("heading", { name: "Sessions", level: 2 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Course & other Topics", level: 2 })).toBeVisible();
    await page.getByRole("button", { name: "New Topic" }).click();
    const dialog = page.getByRole("dialog", { name: "New Topic" });
    await dialog.getByRole("button", { name: "Add Topic" }).click();
    await expect(dialog.getByText("Enter the Topic’s name.")).toBeVisible();
    await axe(page);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  });
});

test.describe("Course settings", () => {
  test("each language is a full row with a 24px checkbox", async ({ page }) => {
    await go(page, (c) => `${c}/settings`);
    const row = page.locator(".check-row").first();
    const box = (await row.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    const check = (await row.locator("input[type=checkbox]").boundingBox())!;
    expect(check.width).toBeGreaterThanOrEqual(24);
    await expect(page.getByRole("heading", { name: "Projector" })).toBeVisible();
  });
});

test.describe("Session summary", () => {
  test("the toolbar formats the Markdown, the preview follows and takes focus, and discarding asks first", async ({ page }) => {
    await go(page, (c, d) => `${c}/sessions/${d.summarySessionId}/summary`);
    const markdown = page.getByRole("textbox", { name: "Markdown", exact: true });
    await markdown.fill("Plain");
    await markdown.selectText();
    await page.getByRole("toolbar", { name: "Formatting", exact: true }).getByRole("button", { name: "Bold" }).click();
    await expect(markdown).toHaveValue("**Plain**");
    const preview = page.getByRole("region", { name: "Preview", exact: true });
    await expect(preview.locator("strong")).toHaveText("Plain");
    await preview.focus();
    await expect(preview).toBeFocused();

    await page.getByRole("button", { name: "Discard edit" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Discard your edit?" });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Discard edit" }).click();
    await expect(markdown).not.toHaveValue("**Plain**");
  });

  test("Versions show times in the shared format", async ({ page }) => {
    await go(page, (c, d) => `${c}/sessions/${d.summarySessionId}/summary`);
    const versions = page.getByRole("list", { name: "Versions" });
    await expect(versions.locator("time").first()).toHaveText(/^[A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2}, \d\d:\d\d$/);
  });
});
