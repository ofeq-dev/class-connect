import { describe, expect, it } from "vitest";
import type { Notice } from "../../shared/notices";
import { createLiveEvents, type Scope } from "./index";

const notice: Notice = { type: "course.changed", id: 1 };

function collect(scope: Scope) {
  const bus = createLiveEvents();
  const got: Notice[] = [];
  const unsubscribe = bus.subscribe(scope, (n) => got.push(n));
  return { bus, got, unsubscribe };
}

describe("Live events", () => {
  it("reaches only subscribers in the notice's Course and role", () => {
    const bus = createLiveEvents();
    const seen: string[] = [];
    const scopes: [string, Scope][] = [
      ["lecturer@1", { courseId: 1, role: "lecturer" }],
      ["student@1", { courseId: 1, role: "student" }],
      ["student@2", { courseId: 2, role: "student" }],
      ["projector@1", { courseId: 1, role: "projector" }],
    ];
    for (const [name, scope] of scopes) bus.subscribe(scope, () => seen.push(name));

    bus.publish(1, "student", notice);
    expect(seen).toEqual(["student@1"]);

    seen.length = 0;
    bus.publish(1, "all", notice);
    expect(seen).toEqual(["lecturer@1", "student@1"]);
  });

  it("sends a Lecturer's notices to all their streams, and to no other Lecturer or Student", () => {
    const bus = createLiveEvents();
    const seen: string[] = [];
    const scopes: [string, Scope][] = [
      ["mine", { courseId: null, role: "lecturer", lecturerId: 1 }],
      ["mine@7", { courseId: 7, role: "lecturer", lecturerId: 1 }],
      ["theirs", { courseId: null, role: "lecturer", lecturerId: 2 }],
      ["theirs@8", { courseId: 8, role: "lecturer", lecturerId: 2 }],
      ["student@7", { courseId: 7, role: "student" }],
      ["nobody", { courseId: null, role: "lecturer" }],
    ];
    for (const [name, scope] of scopes) bus.subscribe(scope, () => seen.push(name));
    bus.publish({ lecturerId: 1 }, "lecturer", notice);
    bus.publish({ lecturerId: 1 }, "all", notice);
    expect(seen).toEqual(["mine", "mine@7", "mine", "mine@7"]);
  });

  it("stops delivering after a subscriber unsubscribes", () => {
    const { bus, got, unsubscribe } = collect({ courseId: 1, role: "lecturer" });
    unsubscribe();
    bus.publish(1, "lecturer", notice);
    expect(got).toEqual([]);
  });
});
