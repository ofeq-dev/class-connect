import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { settle, signIn } from "./fixtures";

/*
 * Scanning homework back in (#128): a printed class set comes back as one untidy PDF, and is
 * matched to its Students by QR code. The odd pages are sorted by hand, then it's confirmed, and
 * the scan shows beside the text as it's typed in.
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function look(page: Page) {
  await settle(page);
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

async function assignment(page: Page, course: string, title: string, sheet?: Buffer) {
  const res = await page.request.post(`/api${course}/assignments`, {
    data: {
      title, dueAt: new Date().toISOString(), criteria: ["A", "B", "C"],
      instructions: Array.from({ length: 9 }, (_, i) => `${i + 1}. What do you do on day ${i + 1}?`).join("\n"),
      sheet: sheet && { pdfBase64: sheet.toString("base64"), fileName: "x.pdf" },
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return `${course}/assignments/${((await res.json()) as { id: number }).id}`;
}

async function printed(page: Page, at: string) {
  await page.goto(`${at}/sheets`);
  await expect(page.getByText("3 Students, 2 pages each.")).toBeVisible();
  return page.pdf({ preferCSSPageSize: true });
}

/** Each page of a PDF as a picture, drawn by the app as if it were a blank sheet. */
async function pictures(page: Page, course: string, pdf: Buffer) {
  const at = await assignment(page, course, "Pictures", pdf);
  await page.goto(`${at}/sheets`);
  const images = page.locator(".sheet-set:first-child img.sheet-pdf");
  await expect(images).toHaveCount(6);
  return images.evaluateAll((all) => all.map((i) => (i as HTMLImageElement).src));
}

/** One PDF page a scan: grey paper, handwriting, and the page turned as given. */
async function pile(browser: Browser, scans: { src?: string; turn?: number; text?: string }[]) {
  const maker = await browser.newPage();
  const sides = scans.map(({ src, turn = 0, text = "" }) => {
    const sideways = Math.abs(turn) === 90;
    return `<section class="${sideways ? "wide" : ""}">
      ${src ? `<img src="${src}" style="transform: translate(-50%, -50%) rotate(${turn}deg)">` : ""}
      <p>${text}</p></section>`;
  });
  await maker.setContent(`<style>
    @page { size: A4; margin: 0 } @page wide { size: A4 landscape; margin: 0 }
    body { margin: 0 } section { position: relative; width: 210mm; height: 296.5mm; overflow: hidden; background: #f1f0ec; break-after: page; print-color-adjust: exact }
    section.wide { page: wide; width: 297mm; height: 209.5mm }
    img { position: absolute; left: 50%; top: 50%; width: 210mm; mix-blend-mode: multiply }
    p { position: absolute; left: 30mm; top: 90mm; font: italic 9mm cursive; color: #24408e }
  </style>${sides.join("")}`);
  await maker.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
  const pdf = await maker.pdf({ preferCSSPageSize: true, printBackground: true });
  await maker.close();
  return pdf;
}

test("a pile of scans is sorted by QR code, checked, and typed in beside the page", async ({ page, browser }, info) => {
  test.slow();
  await signIn(page);
  const { id } = (await (await page.request.post("/api/lecturer/courses", { data: { name: `Scans ${info.project.name}`, homeworkOnly: true } })).json()) as { id: number };
  const course = `/lecturer/courses/${id}`;
  await page.request.post(`/api${course}/roster/import`, { data: { csv: "Dana Levi\nOmar Haddad\nנועה כהן\nYusuf Nasser" } });
  // Yusuf joins after the sheets were printed for three.
  const roster = (await (await page.request.get(`/api${course}/roster`)).json()) as { id: number; name: string }[];
  await page.request.delete(`/api${course}/roster/${roster.find((r) => r.name === "Yusuf Nasser")!.id}`);
  const unit3 = await assignment(page, course, "Unit 3");
  const unit2 = await assignment(page, course, "Unit 2");
  // In the order printed: by name, Dana, Omar, then נועה.
  const [dana1, dana2, omar1, omar2, noa1] = await pictures(page, course, await printed(page, unit3));
  const [old] = await pictures(page, course, await printed(page, unit2));
  await page.request.post(`/api${course}/roster`, { data: { studentId: "", name: "Yusuf Nasser" } });

  const scans = await pile(browser, [
    { src: omar2, text: "On day 8 I sleeped" },
    { src: dana1, turn: 180, text: "He go to school" },
    { src: noa1, turn: 90 },
    { text: "" },
    { src: omar1, turn: 3 },
    { text: "and then we eated all the cake" },
    { src: dana2, turn: -2 },
    { src: old },
    { src: dana1, text: "He go to school" },
  ]);

  await page.goto(unit3);
  await page.getByRole("link", { name: "Scanned pages" }).click();
  await look(page);
  await page.getByLabel("Scanned homework").setInputFiles({ name: "pile.pdf", mimeType: "application/pdf", buffer: scans });
  await expect(page.getByText("8 pages added.")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("1 blank page left out.")).toBeVisible();

  // The odd ones: the page with no code, the other homework's, and both copies of Dana's page 1.
  const sort = page.getByRole("region", { name: "Whose are these?" });
  await expect(sort.getByText("4 pages to sort")).toBeVisible();
  await expect(sort.getByText("This page is here twice.")).toHaveCount(2);
  await expect(sort.getByText("Unit 2")).toBeVisible();
  const sorted = page.getByRole("region", { name: "Sorted" });
  await expect(sorted.getByText("Nothing from 1:")).toBeVisible();
  await expect(sorted.getByText("Yusuf Nasser")).toBeVisible();
  await expect(sorted.getByRole("listitem").filter({ hasText: "נועה כהן" }).getByText("Page 2 missing")).toBeVisible();
  await expect(page.getByRole("button", { name: "These are right" })).toBeDisabled();
  // Every sheet read is upright: taller than wide, with its QR code at the top right again.
  await look(page);
  await page.screenshot({ path: info.outputPath("sort.png"), fullPage: true });

  const noCode = sort.getByRole("listitem").filter({ hasText: "No QR code was found on this page." });
  await expect(noCode.getByLabel("Student").locator("option:checked")).toHaveText("Omar Haddad");
  await noCode.getByLabel("Student").selectOption({ label: "Yusuf Nasser" });
  await noCode.getByLabel("Page").selectOption("1");
  await noCode.getByRole("button", { name: "Save" }).click();
  await expect(sort.getByText("3 pages to sort")).toBeVisible();
  for (const text of ["It’s from another Assignment, Unit 2.", "This page is here twice."]) {
    await sort.getByRole("listitem").filter({ hasText: text }).first().getByRole("button", { name: "Delete page" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete page" }).click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
  }
  await expect(sort).toHaveCount(0);

  // A page opens large, and can be moved from there.
  await sorted.getByRole("button", { name: "Dana Levi, Page 2" }).click();
  const dialog = page.getByRole("dialog", { name: "Scanned page" });
  const shape = await dialog.getByAltText("The scanned page").evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalHeight / i.naturalWidth));
  expect(shape).toBeGreaterThan(1.3);
  await look(page);
  await page.keyboard.press("Escape");
  for (const img of await sorted.locator(".scan-thumb img").all()) {
    expect(await img.evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalHeight > i.naturalWidth))).toBe(true);
  }
  await page.getByRole("button", { name: "These are right" }).click();
  await expect(sorted.getByText("Confirmed")).toBeVisible();
  await look(page);
  await page.screenshot({ path: info.outputPath("sorted.png"), fullPage: true });

  // Typed in beside the scan, and there again in the Review.
  await page.getByRole("link", { name: "Back to the Assignment" }).click();
  await page.getByRole("button", { name: "Add a Submission" }).click();
  const hand = page.getByRole("dialog", { name: "Add a Submission" });
  await hand.getByLabel("Student", { exact: true }).selectOption({ label: "Dana Levi (scanned)" });
  await expect(hand.getByRole("region", { name: "Scanned pages" }).getByRole("img")).toHaveCount(2);
  await hand.getByLabel("Their work", { exact: true }).fill("He go to school");
  await look(page);
  await page.screenshot({ path: info.outputPath("typing.png") });
  await hand.getByRole("button", { name: "Add Submission" }).click();
  await hand.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Start review run" }).click();
  await page.getByRole("button", { name: "Check Dana Levi" }).click();
  await expect(page.locator(".hw-editor").getByRole("img")).toHaveCount(2);
  await look(page);
});
