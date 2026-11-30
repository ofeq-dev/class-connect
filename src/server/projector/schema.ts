import { integer, sqliteTable } from "drizzle-orm/sqlite-core";

/**
 * A Course's projector: when the Lecturer last pressed Clear screen, and the Poll they last put
 * back up with Show on screen. Everything else it shows is worked out from Check-in and the Polls.
 * Course owns the Course and Feedback the Poll, so there are no foreign keys.
 */
export const projectorScreen = sqliteTable("projector_screen", {
  courseId: integer("course_id").primaryKey(),
  /** A Poll or results that went up before this stay off the screen. */
  clearedAt: integer("cleared_at", { mode: "timestamp_ms" }).notNull(),
  /** The Poll put back up by hand (Show on screen), and when. */
  shownPollId: integer("shown_poll_id"),
  shownAt: integer("shown_at", { mode: "timestamp_ms" }),
});
