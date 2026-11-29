import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { NOTICE_TYPES } from "../shared/notices";
import { applyNotice, applyReconnect, noticeQueryKeys } from "./live";

function clientWith(...keys: string[][]) {
  const client = new QueryClient();
  for (const key of keys) client.setQueryData(key, "cached");
  return client;
}
const stale = (client: QueryClient, key: string[]) => client.getQueryState(key)?.isInvalidated;

describe("notice → query keys", () => {
  it("has an entry for every notice type the server publishes", () => {
    for (const type of NOTICE_TYPES) expect(noticeQueryKeys[type], type).toBeTypeOf("function");
  });

  it("course.changed refetches the Course list and that Course only", () => {
    const client = clientWith(["courses"], ["course", "1"], ["course", "2"]);
    applyNotice(client, { type: "course.changed", id: 1 });
    expect(stale(client, ["courses"])).toBe(true);
    expect(client.getQueryState(["course", 1])).toBeUndefined();
  });

  it("maps each notice to the keys of the thing that changed", () => {
    const client = new QueryClient();
    for (const key of [["course", 1], ["course", 2], ["roster", 1], ["roster", 2], ["sessions", 1], ["session", 5], ["session", 6]]) {
      client.setQueryData(key, "cached");
    }
    const staleKeys = () =>
      client
        .getQueryCache()
        .getAll()
        .filter((q) => q.state.isInvalidated)
        .map((q) => q.queryKey);

    applyNotice(client, { type: "course.changed", id: 1 });
    applyNotice(client, { type: "roster.changed", id: 2 });
    applyNotice(client, { type: "session.changed", id: 5 });
    expect(staleKeys()).toEqual([["course", 1], ["roster", 2], ["sessions", 1], ["session", 5]]);
  });

  it("poll.changed refetches the console's Polls, the Student's Polls tab and the projector, not Comments", () => {
    const client = clientWith(["polls", "5"], ["student", "polls"], ["projector", "course", "1"], ["comments", "inbox", "5"]);
    applyNotice(client, { type: "poll.changed", id: 9 });
    expect(stale(client, ["polls", "5"])).toBe(true);
    expect(stale(client, ["student", "polls"])).toBe(true);
    expect(stale(client, ["projector", "course", "1"])).toBe(true);
    expect(stale(client, ["comments", "inbox", "5"])).toBe(false);
  });

  it("session.changed also refreshes the Student app's view of today", () => {
    const client = clientWith(["student", "me"], ["student", "entry", "abc"]);
    applyNotice(client, { type: "session.changed", id: 5 });
    expect(stale(client, ["student", "me"])).toBe(true);
    expect(stale(client, ["student", "entry", "abc"])).toBe(true);
  });

  it("attendance.changed refetches that Session's count and the Student's own Check-in line", () => {
    const client = clientWith(["student", "me"]);
    client.setQueryData(["attendance", 5], "cached");
    client.setQueryData(["attendance", 6], "cached");
    client.setQueryData(["sessions", 1], "cached");
    applyNotice(client, { type: "attendance.changed", id: 5 });
    expect(client.getQueryState(["attendance", 5])?.isInvalidated).toBe(true);
    expect(client.getQueryState(["sessions", 1])?.isInvalidated).toBe(true);
    expect(client.getQueryState(["attendance", 6])?.isInvalidated).toBe(false);
    expect(stale(client, ["student", "me"])).toBe(true);
  });

  it("summary.changed refreshes the phone's summary list and that summary, not others", () => {
    const client = clientWith(["student", "summaries"]);
    client.setQueryData(["student", "summary", 5], "cached");
    client.setQueryData(["student", "summary", 6], "cached");
    applyNotice(client, { type: "summary.changed", id: 5 });
    expect(stale(client, ["student", "summaries"])).toBe(true);
    expect(client.getQueryState(["student", "summary", 5])?.isInvalidated).toBe(true);
    expect(client.getQueryState(["student", "summary", 6])?.isInvalidated).toBe(false);
  });

  it("projector.changed and attendance.changed refresh what the Projector window and the console's projector control show", () => {
    const client = clientWith(["projector", "secret-a"], ["projector", "course", "1"]);
    applyNotice(client, { type: "projector.changed", id: 1 });
    expect(stale(client, ["projector", "secret-a"])).toBe(true);
    expect(stale(client, ["projector", "course", "1"])).toBe(true);

    const counted = clientWith(["projector", "secret-a"]);
    applyNotice(counted, { type: "attendance.changed", id: 5 });
    expect(stale(counted, ["projector", "secret-a"])).toBe(true);
  });

  it("a reconnect makes every query stale", () => {
    const client = clientWith(["courses"], ["other"]);
    applyReconnect(client);
    expect(stale(client, ["courses"])).toBe(true);
    expect(stale(client, ["other"])).toBe(true);
  });
});
