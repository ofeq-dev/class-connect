import { expect, test } from "@playwright/test";
import { demo, settle, signIn } from "./fixtures";

/*
 * The shared components' keyboard and focus behaviour (#81), on real screens: the confirm dialog,
 * the New Session dialog's date picker, time fields and on-submit validation, the disclosure menu, and
 * Esc everywhere.
 */

test.beforeEach(async ({ page }) => {
  await signIn(page);
  const d = await demo();
  await page.goto(`/lecturer/courses/${d.courseId}`);
  await settle(page);
});

test.describe("confirm dialog", () => {
  test("names the action, starts on Cancel, cancels on Esc and gives focus back", async ({ page }) => {
    const trigger = page.getByRole("button", { name: /^Delete \w{3} \d+ \w{3} \d\d:\d\d$/ }).first();
    await trigger.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading")).toHaveText(/^Delete .+\?$/);
    await expect(dialog.getByRole("button", { name: "Delete Session" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    // Cancel sits just before the destructive button, which is last.
    await expect(dialog.locator(".actions button").last()).toHaveText("Delete Session");

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("keeps Tab inside while open", async ({ page }) => {
    await page.getByRole("button", { name: /^Delete \w{3} \d+ \w{3} \d\d:\d\d$/ }).first().click();
    const dialog = page.getByRole("alertdialog");
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press("Tab");
      expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press("Shift+Tab");
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  });

  test("cancels on a click on the backdrop", async ({ page }) => {
    await page.getByRole("button", { name: /^Delete \w{3} \d+ \w{3} \d\d:\d\d$/ }).first().click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(dialog).toBeHidden();
  });
});

test.describe("Session form", () => {
  test.beforeEach(async ({ page }) => {
    await page.getByRole("button", { name: "New Session" }).click();
  });

  test("shows the colon while you type and steps 5 minutes with the arrow keys", async ({ page }) => {
    const starts = page.getByLabel("Starts");
    await starts.pressSequentially("1200");
    await expect(starts).toHaveValue("12:00");
    await starts.press("ArrowUp");
    await expect(starts).toHaveValue("12:05");
    await starts.press("ArrowDown");
    await starts.press("ArrowDown");
    await expect(starts).toHaveValue("11:55");
  });

  test("shows errors under the fields on submit and focuses the first bad one", async ({ page }) => {
    await page.getByLabel("Starts").fill("");
    await page.getByLabel("Ends").pressSequentially("9:");
    await page.getByRole("button", { name: "Add Session" }).click();
    const starts = page.getByLabel("Starts");
    await expect(starts).toBeFocused();
    await expect(starts).toHaveAttribute("aria-invalid", "true");
    const describedBy = await starts.getAttribute("aria-describedby");
    await expect(page.locator(`[id="${describedBy}"]`)).toHaveText("Enter the time the Session starts.");
    await expect(page.locator(".errmsg", { hasText: "Enter a time from 00:00 to 23:59" })).toBeVisible();
  });

  test("opens the month grid with Today marked; Esc closes the grid, then the dialog", async ({ page }) => {
    const date = page.getByRole("button", { name: /^Date/ });
    await date.click();
    const grid = page.getByRole("group", { name: "Choose a date" });
    await expect(grid).toBeVisible();
    await expect(grid.locator(".rdp-today")).toHaveCount(1);
    // The grid sits in the flow, above the form's buttons, never over them.
    const gridBox = (await grid.boundingBox())!;
    const addBox = (await page.getByRole("button", { name: "Add Session" }).boundingBox())!;
    expect(addBox.y).toBeGreaterThanOrEqual(gridBox.y + gridBox.height);

    await page.keyboard.press("Escape");
    await expect(grid).toBeHidden();
    await expect(date).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Add Session" })).toBeHidden();
  });

  test("picks a date from the grid", async ({ page }) => {
    const date = page.getByRole("button", { name: /^Date/ });
    await date.click();
    await page.getByRole("group", { name: "Choose a date" }).locator(".rdp-day:not(.rdp-outside) button").nth(14).click();
    await expect(date).toHaveAccessibleName(/^Date \w{3} 15 \w{3} \d{4}$/);
  });
});

test.describe("menu", () => {
  test("opens a list of links, closes on Esc and returns focus", async ({ page }) => {
    const button = page.getByRole("button", { name: "Course", exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator("[role=menu]")).toHaveCount(0);
    const roster = page.getByRole("link", { name: "Roster" }).first();
    await expect(roster).toBeVisible();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Escape");
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(button).toBeFocused();
  });
});
