import { FULL_GRADE } from "../../shared/homework";

/** 100 shared out evenly in whole points, the first Criteria taking what's left over. */
export function splitEvenly(count: number): number[] {
  const each = Math.floor(FULL_GRADE / count);
  return Array.from({ length: count }, (_, i) => each + (i < FULL_GRADE % count ? 1 : 0));
}

/** Whether a new Assignment starts graded: as the Course's newest one is, so it's chosen once per Course; `first` for the Course's first. */
export function startsGraded(assignments: readonly { id: number; graded: boolean }[], first = false): boolean {
  return assignments.reduce((newest, a) => (a.id > newest.id ? a : newest), { id: 0, graded: first }).graded;
}
