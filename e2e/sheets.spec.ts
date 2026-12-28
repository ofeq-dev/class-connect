import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readSheetPayload } from "../src/shared/sheet";
import { settle, signIn } from "./fixtures";

/*
 * Printed homework (#132): a class set from typed questions and from the Lecturer's own PDF. The
 * printed PDF is turned back into pictures, spoiled as a scan would be, and every QR code read.
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const NAMES = ["Dana Levi", "Omar Haddad", "נועה כהן"];

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

async function homeworkCourse(page: Page, name: string) {
  await signIn(page);
  const course = (await (await page.request.post("/api/lecturer/courses", { data: { name, homeworkOnly: true } })).json()) as { id: number };
  await page.request.post(`/api/lecturer/courses/${course.id}/roster/import`, { data: { csv: NAMES.join("\n") } });
  return `/lecturer/courses/${course.id}`;
}

const codesOf = async (page: Page, assignment: string) =>
  (await (await page.request.post(`/api${assignment}/sheet-codes`)).json()) as { name: string; code: string }[];

/** The QR code on each page picture on screen, read three ways: tilted with pen over it, faded, and upside down. */
async function scan(page: Page): Promise<(string | null)[][]> {
  await page.addScriptTag({ path: "node_modules/jsqr/dist/jsQR.js" });
  return page.evaluate(() => {
    const read = (window as unknown as { jsQR: { default?: unknown } }).jsQR;
    const jsQR = (typeof read === "function" ? read : read.default) as (d: Uint8ClampedArray, w: number, h: number) => { data: string } | null;
    return [...document.querySelectorAll<HTMLImageElement>(".sheet-set:first-child img.sheet-pdf")].map((img) =>
      ["tilted", "faded", "upside down"].map((how) => {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
        const c = canvas.getContext("2d")!;
        c.fillStyle = "#fff";
        c.fillRect(0, 0, w, h);
        c.translate(w / 2, h / 2);
        c.rotate(how === "tilted" ? 0.05 : how === "faded" ? -0.02 : Math.PI);
        c.globalAlpha = how === "faded" ? 0.45 : 1;
        c.drawImage(img, -w / 2, -h / 2);
        c.globalAlpha = 1;
        // Handwriting all over the page, and one stroke across the QR code's corner.
        c.strokeStyle = "#1a3fb0";
        c.lineWidth = 5;
        for (let y = -h / 4; y < h / 2 - 50; y += 60) {
          c.beginPath();
          for (let x = -w / 2 + 100; x < w / 2 - 100; x += 14) c.lineTo(x, y + Math.sin(x / 9) * 14);
          c.stroke();
        }
        if (how === "tilted") {
          c.beginPath();
          c.moveTo(w / 2 - 190, -h / 2 + 235);
          c.lineTo(w / 2 - 150, -h / 2 + 195);
          c.stroke();
        }
        const { data } = c.getImageData(0, 0, w, h);
        return jsQR(data, w, h)?.data ?? null;
      }),
    );
  });
}

/** Puts a PDF through the app as a blank sheet, which draws each of its pages as a picture. */
async function asPictures(page: Page, course: string, pdf: Buffer, title: string) {
  const res = await page.request.post(`/api${course}/assignments`, {
    data: { title, instructions: "x", dueAt: new Date().toISOString(), criteria: ["A", "B", "C"], sheet: { pdfBase64: pdf.toString("base64"), fileName: "scan.pdf" } },
  });
  expect(res.ok(), await res.text()).toBe(true);
  await page.goto(`${course}/assignments/${((await res.json()) as { id: number }).id}/sheets`);
  await expect(page.locator(".sheet-set:first-child img.sheet-pdf").first()).toBeVisible();
}

const pageCount = (pdf: Buffer) => pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)?.length;

/** Every page's code is read in all three states, and says the right Student and page, in order. */
async function expectReadable(page: Page, codes: { name: string; code: string }[], pages: number) {
  const seen = await scan(page);
  const expected = codes.flatMap((s) => Array.from({ length: pages }, (_, i) => ({ code: s.code, page: i + 1 })));
  expect(seen.map((ways) => ways.map((text) => readSheetPayload(text ?? "")))).toEqual(expected.map((e) => [e, e, e]));
}

test("typed questions print a set for the class, and every QR code reads back", async ({ page }, info) => {
  test.slow();
  const course = await homeworkCourse(page, `Sheets ${info.project.name}`);
  await page.goto(`${course}/assignments/new`);
  await settle(page);
  await page.getByLabel("Title").fill("Unit 3");
  const questions = ["Read and answer.", ...Array.from({ length: 9 }, (_, i) => `${i + 1}. What do you do on day ${i + 1}?`), "10. בחרו:", "א. חתול", "ב. כלב"];
  await page.getByLabel("Questions", { exact: true }).fill(questions.join("\n"));
  await page.getByRole("button", { name: "Draft with AI" }).click();
  await expect(page.getByText("100 of 100 points")).toBeVisible();
  await axe(page);
  await page.getByRole("button", { name: "Create Assignment" }).click();
  await page.getByRole("link", { name: "Print homework" }).click();
  await expect(page.getByText("3 Students, 2 pages each.")).toBeVisible();
  await settle(page);
  await axe(page);
  // Every question is on exactly one page, whole.
  await expect(page.locator(".sheet-set:first-child .sheet-block")).toHaveCount(11);
  for (const body of await page.locator(".sheet-set:first-child .sheet-body").all()) {
    expect(await body.evaluate((b) => b.scrollHeight - b.clientHeight)).toBeLessThanOrEqual(1);
  }
  await page.locator(".sheet-page").first().screenshot({ path: info.outputPath("typed.png") });

  const assignment = new URL(page.url()).pathname.replace(/\/sheets$/, "");
  const codes = await codesOf(page, assignment);
  const pdf = await page.pdf({ preferCSSPageSize: true, path: info.outputPath("typed.pdf") });
  expect(pageCount(pdf)).toBe(6);

  // Fewer lines fit on one page; one Student's copy can be printed alone, with the same code.
  await page.getByLabel("Lines after each question").selectOption("1");
  await expect(page.getByText("3 Students, 1 page each.")).toBeVisible();
  await page.getByLabel("Print for").selectOption({ label: "Omar Haddad" });
  await expect(page.getByText("1 Student, 1 page each.")).toBeVisible();
  expect(await codesOf(page, assignment)).toEqual(codes);

  await asPictures(page, course, pdf, "Scanned");
  await expectReadable(page, codes, 2);
});

test("the Lecturer's own PDF keeps its layout under the name and QR code", async ({ page, browser }, info) => {
  test.slow();
  const course = await homeworkCourse(page, `Own PDF ${info.project.name}`);
  const maker = await browser.newPage();
  await maker.setContent(`<h1>Unit 4: Animals</h1><p>1. Name three animals.</p><p dir="rtl">2. כתבו שלושה משפטים.</p>
    <div style="break-before:page">3. Draw your favourite.</div>`);
  const blank = await maker.pdf({ format: "A4", margin: { top: "2cm", left: "2cm" } });
  await maker.close();

  await page.goto(`${course}/assignments/new`);
  await settle(page);
  await page.getByLabel("Title").fill("Animals");
  await page.getByLabel("The blank sheet as a PDF").setInputFiles({ name: "notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf") });
  await expect(page.getByText("That file isn't a PDF we can read. In Word, use Save as PDF.")).toBeVisible();
  await page.getByLabel("The blank sheet as a PDF").setInputFiles({ name: "animals.pdf", mimeType: "application/pdf", buffer: blank });
  await expect(page.getByText("Check the questions above.")).toBeVisible();
  await expect(page.getByLabel("Questions", { exact: true })).toHaveValue(/Name three animals[\s\S]*Draw your favourite/);
  await axe(page);
  await page.screenshot({ path: info.outputPath("form.png"), fullPage: true });
  await page.getByRole("button", { name: "Draft with AI" }).click();
  await expect(page.getByText("100 of 100 points")).toBeVisible();
  await page.getByRole("button", { name: "Create Assignment" }).click();
  await expect(page.getByText("animals.pdf")).toBeVisible();
  await axe(page);
  await page.screenshot({ path: info.outputPath("assignment.png"), fullPage: true });
  await page.getByRole("link", { name: "Print homework" }).click();
  await expect(page.getByText("3 Students, 2 pages each.")).toBeVisible();
  await settle(page);
  await axe(page);
  await page.locator(".sheet-page").first().screenshot({ path: info.outputPath("own.png") });

  const codes = await codesOf(page, new URL(page.url()).pathname.replace(/\/sheets$/, ""));
  const pdf = await page.pdf({ preferCSSPageSize: true, path: info.outputPath("own.pdf") });
  expect(pageCount(pdf)).toBe(6);
  expect(pdf.length).toBeLessThan(5 * 1024 * 1024);
  await asPictures(page, course, pdf, "Scanned");
  await expectReadable(page, codes, 2);

  // Without the PDF, it prints the questions instead.
  await page.goto(course);
  await page.getByRole("link", { name: "Animals" }).click();
  await page.getByRole("button", { name: "Remove PDF" }).click();
  await expect(page.getByText("animals.pdf")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Print homework" })).toBeVisible();
});
