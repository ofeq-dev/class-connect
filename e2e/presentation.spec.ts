import { expect, test } from "@playwright/test";

/** The deck (src/client/public/presentation) has no build step or type check, so it is played through here. */
test("the presentation plays through every slide as a simulation", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/presentation/");
  await expect(page.locator("#mode")).toContainText("Simulation");

  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".here")).not.toHaveText(/^0/);
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  await expect(page.locator("#tap-cap")).toContainText("Your turn");
  const lost = page.locator("#counts [data-v=lost]");
  await expect(lost).not.toHaveText("0", { timeout: 15_000 }); // a dot takes a few seconds to cross

  // Every later slide and step, to the last.
  for (let i = 0; i < 25; i++) await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/#11$/);
  await expect(page.locator("#sum")).toContainText("31 phones");
  expect(errors).toEqual([]);
});
