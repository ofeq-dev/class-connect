/**
 * A Review's level on one Criterion, as stored. `secure` is the stored key for Got it (the label
 * changed; the stored value didn't).
 */
export const LEVELS = ["not-yet", "partly", "secure"] as const;
export type Level = (typeof LEVELS)[number];

export const LEVEL_LABEL: Record<Level, string> = { "not-yet": "Not yet", partly: "Partly", secure: "Got it" };

export const isLevel = (v: unknown): v is Level => (LEVELS as readonly unknown[]).includes(v);

/** Every graded Assignment's points add up to this. */
export const FULL_GRADE = 100;

/** How many Criteria an Assignment has: a graded one can have a Criterion per question. */
export const CRITERIA_LIMITS = { levels: { min: 3, max: 5 }, graded: { min: 1, max: 10 } } as const;

/** Points are given in halves. */
export const isPoints = (v: unknown, max: number): v is number =>
  typeof v === "number" && v >= 0 && v <= max && Number.isInteger(v * 2);

/** The level that a Criterion's points stand for, so counts and Help work the same on a graded Assignment. */
export const levelOfPoints = (points: number, max: number): Level =>
  points >= max ? "secure" : points <= 0 ? "not-yet" : "partly";

/** The grade: always this sum, never a number the LLM gave. */
export const sumPoints = (levels: readonly { points: number | null }[]) =>
  levels.reduce((sum, l) => sum + (l.points ?? 0), 0);

/** A Student's usual grade needs at least this many earlier Checked ones. */
export const MIN_USUAL_GRADES = 2;
/** A grade this far from the Student's usual one, either way, is surprising. */
export const SURPRISING_GAP = 20;

/** The Student's usual grade: the median of the earlier ones, so one bad day barely moves it. */
export function usualGrade(earlier: readonly number[]): number | null {
  if (earlier.length < MIN_USUAL_GRADES) return null;
  const sorted = [...earlier].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export type Surprise = "higher" | "lower";

export function surpriseOf(grade: number, usual: number | null): Surprise | null {
  if (usual === null || Math.abs(grade - usual) < SURPRISING_GAP) return null;
  return grade > usual ? "higher" : "lower";
}
