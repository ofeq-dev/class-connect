/** A field's error message, or a falsy value when it is fine. */
export type Rule = string | null | false | undefined;

/**
 * The messages for the fields that failed, and the first failing field in the order the rules
 * were given (put them in the order the fields appear, so focus goes to the topmost one).
 */
export function collectErrors<K extends string>(rules: Record<K, Rule>): { errors: Partial<Record<K, string>>; first: K | undefined } {
  const errors: Partial<Record<K, string>> = {};
  let first: K | undefined;
  for (const key of Object.keys(rules) as K[]) {
    const message = rules[key];
    if (typeof message === "string" && message) {
      errors[key] = message;
      first ??= key;
    }
  }
  return { errors, first };
}
