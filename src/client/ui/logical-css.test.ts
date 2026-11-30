import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/*
 * The design system uses CSS logical properties only (#81), so setting dir="rtl" mirrors the
 * layout without overrides (ar and he are planned, #89). This fails on a physical left/right
 * property in any stylesheet or inline style in the client.
 */

const root = path.resolve(import.meta.dirname, "..");

function files(dir: string, ext: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return files(p, ext);
    return p.endsWith(ext) ? [p] : [];
  });
}

/** Physical properties in CSS text, with where they are. */
export function physicalInCss(css: string): string[] {
  const found: string[] = [];
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const decls = text.matchAll(/([a-z-]+)\s*:\s*([^;{}]+)/g);
  for (const [, prop = "", value = ""] of decls) {
    if (/^(margin|padding|border)-(left|right)(-|$)/.test(prop) || /^(left|right)$/.test(prop) || /^border-(top|bottom)-(left|right)-radius$/.test(prop)) {
      found.push(`${prop}: ${value.trim()}`);
    } else if ((prop === "text-align" || prop === "float" || prop === "clear") && /\b(left|right)\b/.test(value)) {
      found.push(`${prop}: ${value.trim()}`);
    } else if (/^(margin|padding|inset|border-width|border-style|border-color)$/.test(prop)) {
      // Four values with different left and right sides don't mirror.
      const parts = value.trim().split(/\s+(?![^(]*\))/);
      if (parts.length === 4 && parts[1] !== parts[3]) found.push(`${prop}: ${value.trim()}`);
    }
  }
  return found;
}

describe("logical CSS only", () => {
  it("flags physical properties", () => {
    expect(physicalInCss(".a { margin-left: 4px; text-align: right; inset: 0 auto 0 0; padding: 1px 2px; }")).toEqual([
      "margin-left: 4px",
      "text-align: right",
      "inset: 0 auto 0 0",
    ]);
    expect(physicalInCss(".a { left: 0; border-right: 1px solid; }")).toEqual(["left: 0", "border-right: 1px solid"]);
  });

  it("lets logical properties and symmetric shorthands through", () => {
    expect(physicalInCss(".a { margin-inline-start: 4px; inset-inline: 0; text-align: start; padding: 3px 10px 1px; margin: 1px 2px 3px 2px; }")).toEqual([]);
  });

  it.each(files(root, ".css").map((f) => [path.relative(root, f), f]))("%s has no physical left/right properties", (_, file) => {
    expect(physicalInCss(readFileSync(file, "utf8"))).toEqual([]);
  });

  it("inline styles in components have no physical left/right properties", () => {
    const offenders = files(root, ".tsx").flatMap((file) => {
      const src = readFileSync(file, "utf8");
      return [...src.matchAll(/\b(margin|padding|border)(Left|Right)\b|\b(left|right)\s*:\s*[\d"'`]|textAlign\s*:\s*["'](left|right)/g)].map(
        (m) => `${path.relative(root, file)}: ${m[0]}`,
      );
    });
    expect(offenders).toEqual([]);
  });
});
