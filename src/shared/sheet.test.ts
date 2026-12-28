import { describe, expect, it } from "vitest";
import { readSheetPayload, sheetPayload } from "./sheet";

describe("A sheet's QR code", () => {
  it("reads back the code and page", () => {
    expect(readSheetPayload(sheetPayload("0123456789AB", 10))).toEqual({ code: "0123456789AB", page: 10 });
  });

  it("isn't mistaken for a Check-in link or anything else", () => {
    for (const text of ["https://cc.ofeq.dev/s/abc", "CC-0123456789AB-0", "CC-0123456789A-1", "CC-0123456789AU-1", "XCC-0123456789AB-1", ""]) {
      expect(readSheetPayload(text)).toBeNull();
    }
  });
});
