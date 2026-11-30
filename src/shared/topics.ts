/*
 * Everywhere a Topic is shown or picked it sits in one of two groups: Sessions, and Course & other
 * Topics (General plus the named ones). Within Sessions: today first, then upcoming soonest first,
 * then earlier ones newest first, folded under "Earlier". Future Sessions stay available.
 */

export const TOPIC_GROUPS = { sessions: "Sessions", other: "Course & other Topics", earlier: "Earlier" } as const;

export interface GroupableTopic {
  kind: "general" | "session" | "named";
  /** YYYY-MM-DD on a Session Topic, else null. */
  sessionDate: string | null;
  /** HH:MM on a Session Topic, else null. */
  sessionStart: string | null;
}

export interface TopicGroups<T> {
  /** Today's Sessions, in the order given. */
  today: T[];
  upcoming: T[];
  earlier: T[];
  /** General first, then the named Topics in the order given. */
  other: T[];
}

const when = (x: GroupableTopic) => `${x.sessionDate ?? ""} ${x.sessionStart ?? ""}`;

export function groupTopics<T extends GroupableTopic>(topics: readonly T[], today: string): TopicGroups<T> {
  const sessions = topics.filter((x) => x.kind === "session");
  return {
    today: sessions.filter((x) => x.sessionDate === today),
    upcoming: sessions.filter((x) => x.sessionDate! > today).sort((a, b) => when(a).localeCompare(when(b))),
    earlier: sessions.filter((x) => x.sessionDate! < today).sort((a, b) => when(b).localeCompare(when(a))),
    other: [...topics.filter((x) => x.kind === "general"), ...topics.filter((x) => x.kind === "named")],
  };
}

/** The groups flattened: Sessions (today, upcoming, earlier), then Course & other Topics. */
export function orderTopics<T extends GroupableTopic>(topics: readonly T[], today: string): T[] {
  const g = groupTopics(topics, today);
  return [...g.today, ...g.upcoming, ...g.earlier, ...g.other];
}

/** What a new Comment or Poll is about unless chosen: today's Session, else General. */
export function defaultTopic<T extends GroupableTopic>(topics: readonly T[], today: string): T | undefined {
  const g = groupTopics(topics, today);
  return g.today[0] ?? g.other[0] ?? g.upcoming[0] ?? g.earlier[0];
}
