import { describe, expect, it } from "vitest";
import { scannedPath } from "./QrScanner";
import { wordLinkFrom } from "./StudentShell";

describe("Typing the words under the QR code", () => {
  it("takes them however they were typed", () => {
    expect(wordLinkFrom("amber-otter-lamp")).toBe("amber-otter-lamp");
    expect(wordLinkFrom("  Amber Otter Lamp ")).toBe("amber-otter-lamp");
    expect(wordLinkFrom("amber, otter. lamp")).toBe("amber-otter-lamp");
    expect(wordLinkFrom("cc.ofeq.dev/amber-otter-lamp")).toBe("amber-otter-lamp");
    expect(wordLinkFrom("https://cc.ofeq.dev/amber-otter-lamp")).toBe("amber-otter-lamp");
  });

  it("refuses anything that isn't three words", () => {
    expect(wordLinkFrom("")).toBeNull();
    expect(wordLinkFrom("amber otter")).toBeNull();
    expect(wordLinkFrom("amber otter lamp fox")).toBeNull();
  });
});

describe("A scanned QR code", () => {
  const origin = "https://cc.ofeq.dev";
  it("opens a Check-in code or a Word link on this site", () => {
    expect(scannedPath("https://cc.ofeq.dev/s/AbC123", origin)).toBe("/s/AbC123");
    expect(scannedPath("https://cc.ofeq.dev/amber-otter-lamp", origin)).toBe("/amber-otter-lamp");
  });

  it("refuses other sites and other pages", () => {
    expect(scannedPath("https://example.com/s/AbC123", origin)).toBeNull();
    expect(scannedPath("https://cc.ofeq.dev/lecturer", origin)).toBeNull();
    expect(scannedPath("hello", origin)).toBeNull();
  });
});
