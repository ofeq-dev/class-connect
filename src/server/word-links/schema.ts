import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/**
 * Easy-to-type links (cc.ofeq.dev/amber-otter-lamp) to a Session's Check-in or a Poll. Course and
 * Feedback own those, so there is no cross-module foreign key; one table keeps every link unique.
 */
export const wordLink = sqliteTable(
  "word_link",
  {
    /** Three words from the word list, hyphenated: "amber-otter-lamp". */
    words: text("words").primaryKey(),
    kind: text("kind", { enum: ["session", "poll"] }).notNull(),
    targetId: integer("target_id").notNull(),
  },
  (t) => [uniqueIndex("word_link_target").on(t.kind, t.targetId)],
);
