import { randomInt } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db";
import { wordLink } from "./schema";
import { WORDS } from "./words";

export { WORDS } from "./words";

/** What a word link opens. */
export type WordLinkTarget = { kind: "session"; sessionId: number } | { kind: "poll"; pollId: number };

/**
 * Easy-to-type links, cc.ofeq.dev/amber-otter-lamp, alongside the codes: one for each Session's
 * Check-in and one for each Poll. A target gets its link the first time it is asked for, and keeps it.
 */
export interface WordLinks {
  forSession(sessionId: number): string;
  forPoll(pollId: number): string;
  resolve(words: string): WordLinkTarget | null;
}

const SHAPE = /^[a-z]+-[a-z]+-[a-z]+$/;

/** Whether a path segment has a word link's shape; it may still not resolve. */
export const isWordLink = (segment: string) => SHAPE.test(segment);

/** `random` returns a value in [0, 1); tests pass a fixed sequence. */
export function createWordLinks(deps: { db: Db; random?: () => number }): WordLinks {
  const { db } = deps;
  const index = deps.random ? () => Math.floor(deps.random!() * WORDS.length) : () => randomInt(WORDS.length);

  function draw(): string {
    for (;;) {
      const picked = [index(), index(), index()];
      if (new Set(picked).size === 3) return picked.map((i) => WORDS[i]).join("-");
    }
  }

  function linkFor(kind: "session" | "poll", targetId: number): string {
    const existing = db
      .select({ words: wordLink.words })
      .from(wordLink)
      .where(and(eq(wordLink.kind, kind), eq(wordLink.targetId, targetId)))
      .get();
    if (existing) return existing.words;
    for (;;) {
      const words = draw();
      const taken = db.select({ words: wordLink.words }).from(wordLink).where(eq(wordLink.words, words)).get();
      if (taken) continue;
      db.insert(wordLink).values({ words, kind, targetId }).run();
      return words;
    }
  }

  return {
    forSession: (sessionId) => linkFor("session", sessionId),
    forPoll: (pollId) => linkFor("poll", pollId),
    resolve(words) {
      if (!isWordLink(words)) return null;
      const row = db.select().from(wordLink).where(eq(wordLink.words, words)).get();
      if (!row) return null;
      return row.kind === "session" ? { kind: "session", sessionId: row.targetId } : { kind: "poll", pollId: row.targetId };
    },
  };
}
