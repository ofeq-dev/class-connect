import { randomInt } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { CourseModule } from "../course";
import type { Db } from "../db";
import { NotFoundError } from "../errors";
import { wordLink } from "./schema";
import { WORDS } from "./words";

export { WORDS } from "./words";

/**
 * Word links, cc.ofeq.dev/amber-otter-lamp, alongside the codes: one for each Session's Check-in
 * and one for each Poll. A Session or Poll gets its link the first time it is asked for, and keeps it.
 */
export interface WordLinksModule {
  forSession(sessionId: number): string;
  forPoll(pollId: number): string;
  /** Where a word link opens: the Session's /s/<code>, the Polls tab, or the app's start when unknown. */
  destination(words: string): string;
}

/** Three words from the list, hyphenated. The HTTP route and the Vite dev proxy match the same shape. */
const SHAPE = /^[a-z]+-[a-z]+-[a-z]+$/;

type Target = { kind: "session" | "poll"; targetId: number };

/** `random` returns a value in [0, 1), and defaults to crypto; tests pass a fixed sequence to force redraws. */
export function createWordLinksModule(deps: {
  db: Db;
  course: Pick<CourseModule, "readSession">;
  random?: () => number;
}): WordLinksModule {
  const { db, course, random } = deps;
  const index = random ? () => Math.floor(random() * WORDS.length) : () => randomInt(WORDS.length);

  /** Three different words; drawn again if a word repeats. */
  function draw(): string {
    for (;;) {
      const picked = [index(), index(), index()];
      if (new Set(picked).size === 3) return picked.map((i) => WORDS[i]).join("-");
    }
  }

  const taken = (words: string) =>
    db.select({ words: wordLink.words }).from(wordLink).where(eq(wordLink.words, words)).get() !== undefined;

  function linkFor({ kind, targetId }: Target): string {
    const existing = db
      .select({ words: wordLink.words })
      .from(wordLink)
      .where(and(eq(wordLink.kind, kind), eq(wordLink.targetId, targetId)))
      .get();
    if (existing) return existing.words;
    let words = draw();
    while (taken(words)) words = draw();
    db.insert(wordLink).values({ words, kind, targetId }).run();
    return words;
  }

  function sessionPath(sessionId: number): string | null {
    try {
      return `/s/${encodeURIComponent(course.readSession(sessionId).qrCode)}`;
    } catch (err) {
      if (err instanceof NotFoundError) return null;
      throw err;
    }
  }

  return {
    forSession: (sessionId) => linkFor({ kind: "session", targetId: sessionId }),
    forPoll: (pollId) => linkFor({ kind: "poll", targetId: pollId }),
    destination(words) {
      const row = SHAPE.test(words) ? db.select().from(wordLink).where(eq(wordLink.words, words)).get() : undefined;
      if (row?.kind === "poll") return "/polls";
      if (row?.kind === "session") return sessionPath(row.targetId) ?? "/";
      return "/";
    },
  };
}
