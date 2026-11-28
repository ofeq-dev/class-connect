import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type OpenedDatabase } from "../db";
import { createWordLinks, isWordLink, WORDS } from ".";

let database: OpenedDatabase;
beforeEach(() => {
  database = openDatabase(":memory:", path.resolve(process.cwd(), "drizzle"));
});
afterEach(() => database.close());

/** A random source that plays back fixed values, then repeats the last. */
const playback = (values: number[]) => {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)]!;
};

describe("Word links", () => {
  it("gives a Session three lowercase words, hyphenated, and the same ones every time", () => {
    const links = createWordLinks({ db: database.db });
    const words = links.forSession(7);
    expect(words).toMatch(/^[a-z]+-[a-z]+-[a-z]+$/);
    expect(isWordLink(words)).toBe(true);
    expect(links.forSession(7)).toBe(words);
    expect(createWordLinks({ db: database.db }).forSession(7)).toBe(words);
  });

  it("resolves a word link back to its Session or Poll, and an unknown one to nothing", () => {
    const links = createWordLinks({ db: database.db });
    const session = links.forSession(7);
    const poll = links.forPoll(7);
    expect(poll).not.toBe(session);
    expect(links.resolve(session)).toEqual({ kind: "session", sessionId: 7 });
    expect(links.resolve(poll)).toEqual({ kind: "poll", pollId: 7 });
    expect(links.resolve("no-such-link")).toBeNull();
  });

  it("never uses one word twice in a link, nor gives two targets the same link", () => {
    // The first draw repeats a word, the second gives the Session's words again: both are redrawn.
    const links = createWordLinks({ db: database.db, random: playback([0, 0, 0.5, 0, 0.01, 0.02, 0, 0.01, 0.02, 0.9, 0.8, 0.7]) });
    const first = links.forSession(1);
    expect(new Set(first.split("-")).size).toBe(3);
    const second = links.forSession(2);
    expect(second).not.toBe(first);
    expect(new Set(second.split("-")).size).toBe(3);
  });

  it("only takes word-shaped paths for word links", () => {
    expect(isWordLink("polls")).toBe(false);
    expect(isWordLink("Amber-Otter-Lamp")).toBe(false);
    expect(isWordLink("amber-otter")).toBe(false);
    expect(isWordLink("amber-otter-lamp-x")).toBe(false);
  });
});

describe("The word list", () => {
  it("is short, plain, lowercase words with no repeats", () => {
    expect(WORDS.length).toBeGreaterThanOrEqual(150);
    expect(new Set(WORDS).size).toBe(WORDS.length);
    for (const word of WORDS) expect(word).toMatch(/^[a-z]{3,7}$/);
  });

  it("leaves out words that sound like another word, so a link read aloud is typed one way", () => {
    const homophones = [
      "blue", "red", "sun", "sea", "bee", "bear", "hare", "deer", "rose", "pear", "plum", "flower",
      "flour", "night", "knight", "sail", "tail", "road", "plane", "steel", "rain", "beach", "bread",
      "berry", "coral", "carrot", "horse", "whale", "flute", "wise", "sunny", "merry", "jam", "hay",
      "wood", "cedar", "poll", "pole", "tea", "toe", "nose", "maze", "peak", "board",
    ];
    expect(WORDS.filter((w) => homophones.includes(w))).toEqual([]);
  });
});
