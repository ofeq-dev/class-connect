import { describe, expect, it } from "vitest";
import { fillEnv } from "./setup-env-fill";

const gen = { SECRET: () => "s3$cret", HASH: () => "h" };

describe("fillEnv", () => {
  it("fills blank variables, quoted", () => {
    expect(fillEnv("A=1\nSECRET=\nHASH=''\n", gen)).toEqual({ text: "A=1\nSECRET='s3$cret'\nHASH='h'\n", filled: ["SECRET", "HASH"] });
  });

  it("leaves set, commented and unknown variables alone", () => {
    const text = "SECRET=abc\n# HASH=\nOTHER=\n";
    expect(fillEnv(text, gen)).toEqual({ text, filled: [] });
  });
});
