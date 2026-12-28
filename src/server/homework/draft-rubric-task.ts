import type { LlmTask } from "../llm";
import { CRITERIA_LIMITS, FULL_GRADE } from "../../shared/homework";

export interface DraftRubricInput {
  title: string;
  instructions: string;
  /** The Lecturer's answer key and notes; may be empty. */
  notes: string;
}

export interface RubricDraft {
  criteria: { label: string; points: number; guidance: string }[];
}

const { min, max } = CRITERIA_LIMITS.graded;

/** The `draftRubric` task (#130): Criteria with points that add up to 100, for the Lecturer to edit. */
export const draftRubric: LlmTask<DraftRubricInput, RubricDraft> = {
  name: "draftRubric",
  timeoutMs: 60_000,
  prompt: ({ title, instructions, notes }) =>
    [
      "You help a Lecturer set homework graded out of 100. From the Assignment below, propose the",
      `Criteria it will be judged on: ${min} to ${max} of them. If it has numbered questions, use one Criterion`,
      "per question or group of questions; otherwise one per skill. For each give:",
      "- label: at most about 8 words;",
      "- points: a whole number, at least 1;",
      "- guidance: one to three short sentences on what earns full points and what loses some, exact enough",
      "  that two people would give the same points.",
      `The points must add up to exactly ${FULL_GRADE}. If the Assignment states its own points, keep their proportions.`,
      "Write in the same language as the instructions.",
      "Reply with only a JSON object of this shape:",
      '{"criteria": [{"label": string, "points": number, "guidance": string}]}',
      "",
      `Assignment title: ${title}`,
      "Instructions:",
      instructions,
      ...(notes ? ["", "The Lecturer's answer key and notes:", notes] : []),
    ].join("\n"),
  parse(reply) {
    const items = reply && typeof reply === "object" ? (reply as Record<string, unknown>).criteria : undefined;
    if (!Array.isArray(items)) throw new Error("the reply must be a JSON object with a criteria array");
    if (items.length < min || items.length > max) throw new Error(`there must be ${min}–${max} criteria`);
    const criteria = items.map((item, i) => {
      const o = (item ?? {}) as Record<string, unknown>;
      if (typeof o.label !== "string" || !o.label.trim()) throw new Error(`criteria[${i}].label must be a non-empty string`);
      if (typeof o.points !== "number" || !Number.isInteger(o.points) || o.points < 1) {
        throw new Error(`criteria[${i}].points must be a whole number, at least 1`);
      }
      if (typeof o.guidance !== "string") throw new Error(`criteria[${i}].guidance must be a string`);
      return { label: o.label.trim(), points: o.points, guidance: o.guidance.trim() };
    });
    const total = criteria.reduce((sum, c) => sum + c.points, 0);
    if (total !== FULL_GRADE) throw new Error(`the points add up to ${total}, not ${FULL_GRADE}`);
    return { criteria };
  },
};
