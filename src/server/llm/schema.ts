import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** LLM requests sent per day (UTC, as OpenRouter's free limit resets), against the 1000/day limit. */
export const llmUsage = sqliteTable("llm_usage", {
  day: text("day").primaryKey(),
  requests: integer("requests").notNull().default(0),
});

/** The same requests by the Lecturer whose Course they were for. The limit is on the total above. */
export const llmUsageByLecturer = sqliteTable(
  "llm_usage_by_lecturer",
  {
    day: text("day").notNull(),
    lecturerId: integer("lecturer_id").notNull(),
    requests: integer("requests").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.lecturerId] })],
);
