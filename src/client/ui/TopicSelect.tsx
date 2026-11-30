import type { SelectHTMLAttributes } from "react";
import { groupTopics, TOPIC_GROUPS, type GroupableTopic } from "../../shared/topics";

export interface PickableTopic extends GroupableTopic {
  id: number;
  name: string;
  archived?: boolean;
}

/**
 * A Topic picker in the two groups (shared/topics.ts): Sessions (today, then upcoming), the earlier
 * Sessions under "Earlier", then Course & other Topics. A native select, so it stays one line on a
 * phone. `all` adds a first "every Topic" option whose value is "".
 */
export function TopicSelect({
  topics,
  today,
  value,
  onPick,
  all,
  ...rest
}: {
  topics: readonly PickableTopic[];
  /** The Course's today, YYYY-MM-DD. */
  today: string;
  value: number | "";
  onPick: (topicId: number | "") => void;
  all?: string;
} & Omit<SelectHTMLAttributes<HTMLSelectElement>, "value" | "onChange">) {
  const g = groupTopics(topics, today);
  const option = (x: PickableTopic) => (
    <option key={x.id} value={x.id}>
      {x.name}
      {x.archived ? " (archived)" : ""}
    </option>
  );
  return (
    <select {...rest} value={value} onChange={(e) => onPick(e.target.value === "" ? "" : Number(e.target.value))}>
      {all !== undefined && <option value="">{all}</option>}
      {g.today.length + g.upcoming.length > 0 && (
        <optgroup label={TOPIC_GROUPS.sessions}>{[...g.today, ...g.upcoming].map(option)}</optgroup>
      )}
      {g.earlier.length > 0 && (
        <optgroup label={`${TOPIC_GROUPS.sessions}: ${TOPIC_GROUPS.earlier}`}>{g.earlier.map(option)}</optgroup>
      )}
      {g.other.length > 0 && <optgroup label={TOPIC_GROUPS.other}>{g.other.map(option)}</optgroup>}
    </select>
  );
}

/**
 * Topic chips (or anything per Topic) split into the two labelled groups, keeping the order given
 * (the server lists Topics in group order). Empty groups are left out.
 */
export function topicGroups<T extends { kind: GroupableTopic["kind"] }>(items: readonly T[]): { label: string; items: T[] }[] {
  return [
    { label: TOPIC_GROUPS.sessions, items: items.filter((x) => x.kind === "session") },
    { label: TOPIC_GROUPS.other, items: items.filter((x) => x.kind !== "session") },
  ].filter((g) => g.items.length > 0);
}
