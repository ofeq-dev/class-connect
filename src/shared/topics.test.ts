import { describe, expect, it } from "vitest";
import { defaultTopic, groupTopics, orderTopics, TOPIC_GROUPS } from "./topics";

const session = (id: number, sessionDate: string, sessionStart = "09:00") =>
  ({ id, kind: "session", sessionDate, sessionStart }) as const;
const general = { id: 100, kind: "general", sessionDate: null, sessionStart: null } as const;
const named = (id: number) => ({ id, kind: "named", sessionDate: null, sessionStart: null }) as const;

const TODAY = "2026-11-29";

describe("groupTopics", () => {
  it("puts Sessions in their own group and General with the named Topics in the other", () => {
    const g = groupTopics([named(7), session(1, TODAY), general], TODAY);
    expect(g.today.map((x) => x.id)).toEqual([1]);
    expect(g.other.map((x) => x.id)).toEqual([100, 7]);
  });

  it("orders Sessions today first, then upcoming soonest first, then earlier newest first", () => {
    const g = groupTopics(
      [
        session(1, "2026-11-20"),
        session(2, "2026-12-10"),
        session(3, TODAY, "16:00"),
        session(4, "2026-11-27"),
        session(5, "2026-12-01"),
        session(6, "2026-12-01", "08:00"),
      ],
      TODAY,
    );
    expect(g.today.map((x) => x.id)).toEqual([3]);
    expect(g.upcoming.map((x) => x.id)).toEqual([6, 5, 2]);
    expect(g.earlier.map((x) => x.id)).toEqual([4, 1]);
  });

  it("keeps today's Sessions in the order given (the server puts the one in progress first)", () => {
    const g = groupTopics([session(2, TODAY, "12:00"), session(1, TODAY, "10:00")], TODAY);
    expect(g.today.map((x) => x.id)).toEqual([2, 1]);
  });

  it("keeps future Sessions available", () => {
    expect(groupTopics([session(1, "2027-02-01")], TODAY).upcoming).toHaveLength(1);
  });
});

describe("orderTopics", () => {
  it("lists the Sessions group (today, upcoming, earlier) before General and the named Topics", () => {
    const ordered = orderTopics(
      [named(7), general, session(1, "2026-11-20"), session(2, "2026-12-10"), session(3, TODAY)],
      TODAY,
    );
    expect(ordered.map((x) => x.id)).toEqual([3, 2, 1, 100, 7]);
  });
});

describe("defaultTopic", () => {
  it("is today's Session, else General", () => {
    expect(defaultTopic([general, session(1, TODAY)], TODAY)?.id).toBe(1);
    expect(defaultTopic([session(2, "2026-12-10"), general], TODAY)?.id).toBe(100);
    expect(defaultTopic([named(7)], TODAY)?.id).toBe(7);
    expect(defaultTopic([], TODAY)).toBeUndefined();
  });
});

describe("TOPIC_GROUPS", () => {
  it("labels the two groups", () => {
    expect(TOPIC_GROUPS).toEqual({ sessions: "Sessions", other: "Course & other Topics", earlier: "Earlier" });
  });
});
