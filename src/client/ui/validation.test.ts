import { describe, expect, it } from "vitest";
import { collectErrors } from "./validation";

describe("checking a form on submit", () => {
  it("keeps only the fields with a message, and names the first bad one in field order", () => {
    const result = collectErrors({ name: null, studentId: "Enter the Student ID.", email: "Enter an email." });
    expect(result.errors).toEqual({ studentId: "Enter the Student ID.", email: "Enter an email." });
    expect(result.first).toBe("studentId");
  });

  it("passes a form with no messages", () => {
    const result = collectErrors({ name: null, date: false, start: undefined, end: "" });
    expect(result.errors).toEqual({});
    expect(result.first).toBeUndefined();
  });
});
