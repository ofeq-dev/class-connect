import { integer, sqliteTable } from "drizzle-orm/sqlite-core";

/**
 * A Course's projector: when the Lecturer last pressed Take off screen. Everything else it shows is
 * worked out from Check-in and the Polls. Course owns the Course, so there is no foreign key.
 */
export const projectorScreen = sqliteTable("projector_screen", {
  courseId: integer("course_id").primaryKey(),
  /** A Poll or results that went up before this stay off the screen. */
  clearedAt: integer("cleared_at", { mode: "timestamp_ms" }).notNull(),
});
