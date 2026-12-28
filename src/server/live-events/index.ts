import type { Notice } from "../../shared/notices";

export { streamLiveEvents } from "./sse";

export type Role = "lecturer" | "student" | "projector";

/** Who a notice is for. "all" means the Lecturer and the Students of the Course. */
export type Audience = Role | "all";

/**
 * A subscriber's scope: one Course (or none, for Lecturer pages above any Course) and one role.
 * Every stream of a Lecturer's also gets the notices for that Lecturer.
 */
export interface Scope {
  courseId: number | null;
  role: Role;
  /** On a Lecturer's stream: whose it is. */
  lecturerId?: number;
}

/** Where a notice goes: a Course, or everything one Lecturer has open (their list of Courses). */
export type Target = number | { lecturerId: number };

export type Listener = (notice: Notice) => void;

export interface LiveEvents {
  publish(target: Target, audience: Audience, notice: Notice): void;
  subscribe(scope: Scope, listener: Listener): () => void;
}

export function reaches(scope: Scope, target: Target, audience: Audience): boolean {
  const roleMatches =
    audience === scope.role || (audience === "all" && scope.role !== "projector");
  if (!roleMatches) return false;
  if (typeof target === "number") return scope.courseId === target;
  return scope.role === "lecturer" && scope.lecturerId === target.lecturerId;
}

/** The in-process event bus. */
export function createLiveEvents(): LiveEvents {
  const subscribers = new Set<{ scope: Scope; listener: Listener }>();
  return {
    publish(target, audience, notice) {
      for (const s of subscribers) {
        if (reaches(s.scope, target, audience)) s.listener(notice);
      }
    },
    subscribe(scope, listener) {
      const entry = { scope, listener };
      subscribers.add(entry);
      return () => subscribers.delete(entry);
    },
  };
}
