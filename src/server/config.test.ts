import { describe, expect, it } from "vitest";
import { loadConfig } from "./config";

const env = { LECTURER_PASSWORD_HASH: "hash", LECTURER_ID_NUMBER: "123456789", COOKIE_SECRET: "secret" };

describe("Config", () => {
  it("pins the structured-output Review model apart from the fallback list, overridable by LLM_REVIEW_MODEL", () => {
    const config = loadConfig(env);
    expect(config.llm.reviewModel).toBe("nvidia/nemotron-3.5-super-vl:free");
    expect(config.llm.models).not.toContain("nvidia/nemotron-3.5-super-vl:free");
    expect(loadConfig({ ...env, LLM_REVIEW_MODEL: "other/model:free" }).llm.reviewModel).toBe("other/model:free");
  });

  it("requires the Lecturer ID, from LECTURER_ID_NUMBER", () => {
    expect(loadConfig({ ...env, LECTURER_ID_NUMBER: " 123456789 " }).lecturerIdNumber).toBe("123456789");
    expect(() => loadConfig({ ...env, LECTURER_ID_NUMBER: undefined })).toThrow(/LECTURER_ID_NUMBER/);
    expect(() => loadConfig({ ...env, LECTURER_ID_NUMBER: "  " })).toThrow(/LECTURER_ID_NUMBER/);
  });
});
