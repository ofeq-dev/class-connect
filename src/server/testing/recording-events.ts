import type { Notice } from "../../shared/notices";
import { createLiveEvents, type Audience, type LiveEvents, type Listener, type Scope, type Target } from "../live-events";

export interface RecordedNotice {
  /** Null for a notice to one Lecturer, above any Course. */
  courseId: number | null;
  lecturerId?: number;
  audience: Audience;
  notice: Notice;
}

/**
 * Records every notice with its scope, and still delivers to subscribers through the real
 * in-process bus, so the same fake serves module tests and end-to-end SSE tests.
 */
export class RecordingEvents implements LiveEvents {
  readonly published: RecordedNotice[] = [];
  private readonly bus = createLiveEvents();

  publish(target: Target, audience: Audience, notice: Notice): void {
    this.published.push(
      typeof target === "number" ? { courseId: target, audience, notice } : { courseId: null, lecturerId: target.lecturerId, audience, notice },
    );
    this.bus.publish(target, audience, notice);
  }
  subscribe(scope: Scope, listener: Listener): () => void {
    return this.bus.subscribe(scope, listener);
  }
  clear(): void {
    this.published.length = 0;
  }
}
