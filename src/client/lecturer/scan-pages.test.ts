import { describe, expect, it } from "vitest";
import { isBlank, tilt } from "./scan-pages";

const W = 400;
const H = 560;
/** Slightly uneven grey paper, as a scanner sees it. */
const paper = (shade = 245) => Uint8Array.from({ length: W * H }, (_, i) => shade - (i % 7));
const mark = (page: Uint8Array, x: number, y: number, w: number, h: number, shade: number) => {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) page[j * W + i] = shade;
  return page;
};

describe("A blank back", () => {
  it("is blank, on white or grey paper, even with a dark scanner edge", () => {
    expect(isBlank(paper(), W, H)).toBe(true);
    expect(isBlank(paper(190), W, H)).toBe(true);
    expect(isBlank(mark(paper(), 0, 0, 10, H, 20), W, H)).toBe(true);
  });

  it("isn't blank with one short word on it, even in pencil", () => {
    expect(isBlank(mark(paper(), 100, 100, 30, 2, 60), W, H)).toBe(false);
    expect(isBlank(mark(paper(), 100, 100, 30, 3, 180), W, H)).toBe(false);
  });
});

it("knows which way a page is turned", () => {
  const degrees = (a: [number, number], b: [number, number]) => Math.round((tilt({ x: a[0], y: a[1] }, { x: b[0], y: b[1] }) * 180) / Math.PI);
  expect(degrees([0, 0], [10, 0])).toBe(0);
  expect(degrees([10, 0], [0, 0])).toBe(180);
  expect(degrees([0, 0], [0, 10])).toBe(90);
  expect(degrees([0, 10], [0, 0])).toBe(-90);
});
