import { parseCsv, type CsvRow } from "./roster-csv";

const ID = /^\d[\d-]*$/;
const HEADER = /^((full |first |last |student'?s? ?)?name|students?|student id|id|שם( מלא| פרטי| משפחה| התלמידי?ם?ה?)?|ת"?ז|מספר.*)$/i;

/**
 * Reads the names pasted into a Homework only Course, one Student a line: a column copied from a
 * spreadsheet, a list with numbers ("1. Dana Levi"), or first and last names in two columns. A cell
 * that is a number is the student ID, which is optional here ("" when there is none). A first line
 * of headings is skipped.
 */
export function readRosterNames(text: string): CsvRow[] {
  const rows = parseCsv(text)
    .map((cells, i) => ({ line: i + 1, cells: cells.map((c) => c.replace(/\s+/g, " ").trim()).filter(Boolean) }))
    .filter((r) => r.cells.length > 0);
  if (rows[0]?.cells.every((c) => HEADER.test(c))) rows.shift();
  return rows.map(({ line, cells }) => {
    const raw = cells.join(", ");
    const studentId = cells.find((c) => ID.test(c)) ?? "";
    const names = cells.filter((c) => !ID.test(c));
    const name = names.join(" ").replace(/^\d+[.)]\s*/, "");
    if (!name) return { line, ok: false, reason: "No name.", raw };
    if (names.length > 2) return { line, ok: false, reason: "Put each Student on their own line.", raw };
    if (studentId.length > 32) return { line, ok: false, reason: "Student ID is too long.", raw };
    return { line, ok: true, studentId, name };
  });
}
