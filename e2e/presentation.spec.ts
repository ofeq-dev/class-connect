import { expect, test } from "@playwright/test";

/** The deck (src/client/public/presentation) has no build step or type check, so it is played through here. */
test("the presentation plays through every slide as a simulation", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/presentation/");
  await expect(page.locator("#mode")).toContainText("Simulation");

  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".here")).not.toHaveText(/^0/);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#tap-cap")).toContainText("Your turn");
  const lost = page.locator("#counts [data-v=lost]");
  await expect(lost).not.toHaveText("0");

  // Every later slide and step, to the last.
  for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/#10$/);
  await expect(page.locator("#sum")).toContainText("31 phones");
  expect(errors).toEqual([]);
});
