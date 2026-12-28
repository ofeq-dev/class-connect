import { and, eq, sql } from "drizzle-orm";
import type { Clock } from "../clock";
import type { Db } from "../db";
import { llmUsage, llmUsageByLecturer } from "./schema";

export interface Usage {
  /** Everyone's requests today, or one Lecturer's. */
  today(lecturerId?: number): number;
  count(lecturerId?: number): void;
}

/** One row per UTC day; both adapters count through it, so the fake can rehearse the counter. */
export function createUsage(db: Db, clock: Clock): Usage {
  const day = () => clock.now().toISOString().slice(0, 10);
  return {
    today(lecturerId) {
      if (lecturerId !== undefined) {
        const mine = and(eq(llmUsageByLecturer.day, day()), eq(llmUsageByLecturer.lecturerId, lecturerId));
        return db.select().from(llmUsageByLecturer).where(mine).get()?.requests ?? 0;
      }
      return db.select().from(llmUsage).where(eq(llmUsage.day, day())).get()?.requests ?? 0;
    },
    count(lecturerId) {
      if (lecturerId !== undefined) {
        db.insert(llmUsageByLecturer)
          .values({ day: day(), lecturerId, requests: 1 })
          .onConflictDoUpdate({
            target: [llmUsageByLecturer.day, llmUsageByLecturer.lecturerId],
            set: { requests: sql`${llmUsageByLecturer.requests} + 1` },
          })
          .run();
      }
      db.insert(llmUsage)
        .values({ day: day(), requests: 1 })
        .onConflictDoUpdate({ target: llmUsage.day, set: { requests: sql`${llmUsage.requests} + 1` } })
        .run();
    },
  };
}
