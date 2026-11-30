import { useState } from "react";
import { joinDateTime, splitDateTime } from "../time";
import { DateField } from "./DateField";
import { TimeField } from "./TimeField";

/**
 * A date (the month-grid popover) and a 24-hour time, in place of `datetime-local`, whose time
 * half follows the browser's locale. The value is a datetime-local string ("2026-11-30T09:00"),
 * or "" until both halves are filled. `id` goes on the date button, so a form can focus it.
 */
export function DateTimeField(props: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  id?: string;
  /** The id of the visible label for the group. */
  labelledBy?: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const [parts, setParts] = useState(() => splitDateTime(props.value));
  const [shown, setShown] = useState(props.value);
  if (props.value !== shown) {
    setShown(props.value);
    if (joinDateTime(parts.date, parts.time) !== props.value) setParts(splitDateTime(props.value));
  }
  const set = (next: Partial<typeof parts>) => {
    const merged = { ...parts, ...next };
    setParts(merged);
    const value = joinDateTime(merged.date, merged.time);
    setShown(value);
    props.onChange(value);
  };
  return (
    <div className="dt-input" role="group" aria-label={props.labelledBy ? undefined : props.label} aria-labelledby={props.labelledBy}>
      <DateField
        id={props.id}
        labelledBy={props.labelledBy}
        value={parts.date}
        onChange={(date) => set({ date })}
        invalid={props.invalid && !parts.date}
        describedBy={props.describedBy}
      />
      <TimeField
        aria-label={`${props.label}: time`}
        aria-invalid={(props.invalid && !parts.time) || undefined}
        aria-describedby={props.describedBy}
        value={parts.time}
        onChange={(time) => set({ time })}
        stepFrom="23:55"
      />
    </div>
  );
}
