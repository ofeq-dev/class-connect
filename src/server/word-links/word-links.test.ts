import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Session } from "../course";
import { aCourse, aSession, makeTestApp, type TestApp } from "../testing";
import { createWordLinksModule, WORDS } from ".";

let t: TestApp;
let courseId: number;
let session: Session;
beforeEach(() => {
  t = makeTestApp();
  courseId = aCourse(t).id;
  session = aSession(t, courseId);
});
afterEach(() => t.close());

const links = () => t.modules.wordLinks;
const aPoll = () => {
  const topicId = t.modules.feedback.listTopics(courseId).find((x) => x.kind === "session")!.id;
  return t.modules.feedback.createPoll(courseId, { topicId, question: "Ready?", options: ["Yes", "No"] });
};

/** A random source that plays back fixed values, then repeats the last. */
const playback = (values: number[]) => {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)]!;
};

describe("Word links", () => {
  it("gives a Session three lowercase words, hyphenated, and the same ones every time", () => {
    const words = links().forSession(session.id);
    expect(words).toMatch(/^[a-z]+-[a-z]+-[a-z]+$/);
    expect(links().forSession(session.id)).toBe(words);
    expect(createWordLinksModule({ db: t.database.db, course: t.modules.course }).forSession(session.id)).toBe(words);
  });

  it("opens a Session's Check-in page, and a Poll's Polls tab", () => {
    const poll = aPoll();
    expect(links().destination(links().forSession(session.id))).toBe(`/s/${session.qrCode}`);
    expect(links().destination(links().forPoll(poll.id))).toBe("/polls");
    expect(links().forPoll(poll.id)).not.toBe(links().forSession(session.id));
  });

  it("opens the app's start for an unknown link, a malformed one, or a deleted Session's", () => {
    const words = links().forSession(session.id);
    expect(links().destination("amber-otter-lamp")).toBe("/");
    expect(links().destination("Amber-Otter-Lamp")).toBe("/");
    expect(links().destination("polls")).toBe("/");
    t.modules.course.deleteSession(session.id);
    expect(links().destination(words)).toBe("/");
  });

  it("never uses one word twice in a link, nor gives two Sessions the same link", () => {
    // The first draw repeats a word, and the second Session's first draw is the first one's link: both are redrawn.
    const random = playback([0, 0, 0.5, 0, 0.01, 0.02, 0, 0.01, 0.02, 0.9, 0.8, 0.7]);
    const module = createWordLinksModule({ db: t.database.db, course: t.modules.course, random });
    const first = module.forSession(1);
    expect(new Set(first.split("-")).size).toBe(3);
    const second = module.forSession(2);
    expect(second).not.toBe(first);
    expect(new Set(second.split("-")).size).toBe(3);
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
      "wood", "cedar", "poll", "pole", "tea", "toe", "nose", "maze", "peak", "board", "gate",
    ];
    expect(WORDS.filter((w) => homophones.includes(w))).toEqual([]);
  });

  it("has no two words a letter apart, which read alike (cherry, cheery)", () => {
    const close = (a: string, b: string) => {
      if (Math.abs(a.length - b.length) > 1) return false;
      const [s, l] = a.length <= b.length ? [a, b] : [b, a];
      for (let i = 0; i < l.length; i++) {
        if (s === l.slice(0, i) + l.slice(i + 1)) return true; // one letter added
        if (s.length === l.length && s.slice(0, i) + s.slice(i + 1) === l.slice(0, i) + l.slice(i + 1)) return true;
      }
      return false;
    };
    const pairs = WORDS.flatMap((a, i) => WORDS.slice(i + 1).filter((b) => close(a, b)).map((b) => `${a}/${b}`));
    expect(pairs).toEqual([]);
  });
});
