import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// lecturer_id refers to Course's lecturer table, so there is no cross-module foreign key.

/** How a Lecturer signs in. Course owns their name, Lecturer ID and Courses. */
export const account = sqliteTable("account", {
  lecturerId: integer("lecturer_id").primaryKey(),
  /** The first Lecturer, set in the server's config: manages the others and can step in. */
  admin: integer("admin", { mode: "boolean" }).notNull().default(false),
  /** Null until they set one from their one-time link. */
  passwordHash: text("password_hash"),
  /** The config's password hash last taken over, so a new one there replaces a forgotten password. */
  configHash: text("config_hash"),
  /** In every session cookie; raising it signs out everywhere. */
  sessionVersion: integer("session_version").notNull().default(0),
  pausedAt: integer("paused_at", { mode: "timestamp_ms" }),
  lastSignInAt: integer("last_sign_in_at", { mode: "timestamp_ms" }),
  /** When they were told that the admin can step in. */
  toldAt: integer("told_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

/** The one-time link to set a password: at most one per Lecturer. Only the token's hash is stored. */
export const passwordLink = sqliteTable("password_link", {
  lecturerId: integer("lecturer_id").primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});

/** Each time the admin stepped in to a Lecturer's Courses. */
export const visit = sqliteTable(
  "admin_visit",
  {
    id: integer("id").primaryKey(),
    adminId: integer("admin_id").notNull(),
    lecturerId: integer("lecturer_id").notNull(),
    startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
    /** An hour after it started, or when the admin stepped out. */
    endsAt: integer("ends_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("admin_visit_lecturer").on(t.lecturerId, t.startedAt)],
);

/** What the admin changed while stepped in, for the Lecturer to see. */
export const visitChange = sqliteTable(
  "admin_visit_change",
  {
    id: integer("id").primaryKey(),
    visitId: integer("visit_id")
      .notNull()
      .references(() => visit.id, { onDelete: "cascade" }),
    at: integer("at", { mode: "timestamp_ms" }).notNull(),
    /** The Course's name at the time; null for a change above any Course. */
    course: text("course"),
    what: text("what").notNull(),
  },
  (t) => [index("admin_visit_change_visit").on(t.visitId)],
);
