/**
 * A Review's level on one Criterion, as stored. `secure` is the stored key for Got it (the label
 * changed; the stored value didn't).
 */
export const LEVELS = ["not-yet", "partly", "secure"] as const;
export type Level = (typeof LEVELS)[number];

export const LEVEL_LABEL: Record<Level, string> = { "not-yet": "Not yet", partly: "Partly", secure: "Got it" };

export const isLevel = (v: unknown): v is Level => (LEVELS as readonly unknown[]).includes(v);
