import { plural } from "./course-page";

export type ClaimFilter = "all" | "claimed" | "unclaimed";

export const CLAIM_FILTERS: { value: ClaimFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "claimed", label: "Claimed" },
  { value: "unclaimed", label: "Not claimed" },
];

/** Lower case without accents, so "elodie" finds "Élodie". */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();

/** The Roster entries whose name or student ID contains the text, and whose Claim matches. */
export function filterRoster<T extends { studentId: string; name: string; claimed: boolean }>(
  entries: readonly T[],
  { text, claim }: { text: string; claim: ClaimFilter },
): T[] {
  const q = fold(text.trim());
  return entries.filter(
    (e) =>
      (claim === "all" || e.claimed === (claim === "claimed")) &&
      (!q || fold(e.name).includes(q) || e.studentId.toLocaleLowerCase().includes(q)),
  );
}

/** "31 Students · 29 claimed" (just "31 Students" when claims don't matter), or "3 of 31 Students shown" while a filter hides some. */
export function rosterCount(shown: number, total: number, claimed: number | null): string {
  if (shown === total && claimed === null) return plural(total, "Student");
  return shown === total ? `${plural(total, "Student")} · ${claimed} claimed` : `${shown} of ${plural(total, "Student")} shown`;
}
