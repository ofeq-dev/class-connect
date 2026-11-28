import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";
import { joinDateTime, parseTime, splitDateTime } from "./time";

const INVALID = "Enter a 24-hour time, like 09:30 or 21:05.";

type Rest = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type">;

/**
 * A 24-hour time field ("HH:MM"), whatever the browser's locale: a native `type="time"` shows
 * a 12-hour picker in some browsers (#66). Takes "21:05", "2105", "930" or a bare hour, tidies it
 * to "HH:MM" on blur, and reports "" while what's typed isn't a time yet.
 */
export function TimeInput({ value, onChange, className, ...rest }: Rest & { value: string; onChange: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [shown, setShown] = useState(value);
  // A new value from outside (a reset, an edit form opening) replaces the draft, unless it is
  // just what the draft already means.
  if (value !== shown) {
    setShown(value);
    if (parseTime(draft) !== value) setDraft(value);
  }
  const ref = useRef<HTMLInputElement>(null);
  const invalid = draft.trim() !== "" && parseTime(draft) === null;
  useEffect(() => ref.current?.setCustomValidity(invalid ? INVALID : ""), [invalid]);

  return (
    <input
      {...rest}
      ref={ref}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      placeholder="HH:MM"
      maxLength={5}
      size={5}
      className={`time-input${className ? ` ${className}` : ""}`}
      aria-invalid={invalid || undefined}
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value);
        onChange(parseTime(e.target.value) ?? "");
      }}
      onBlur={(e) => {
        const parsed = parseTime(draft);
        if (parsed) setDraft(parsed);
        rest.onBlur?.(e);
      }}
    />
  );
}

/**
 * A date and a 24-hour time, in place of `datetime-local` (whose time half follows the browser's
 * locale). The value is a datetime-local string ("2026-11-30T09:00"), or "" until both are filled.
 */
export function DateTimeInput(props: { value: string; onChange: (value: string) => void; required?: boolean; label: string }) {
  const [parts, setParts] = useState(() => splitDateTime(props.value));
  const [shown, setShown] = useState(props.value);
  if (props.value !== shown) {
    setShown(props.value);
    if (joinDateTime(parts.date, parts.time) !== props.value) setParts(splitDateTime(props.value));
  }
  const set = (next: Partial<typeof parts>) => {
    const merged = { ...parts, ...next };
    setParts(merged);
    props.onChange(joinDateTime(merged.date, merged.time));
  };
  return (
    <span className="dt-input" role="group" aria-label={props.label}>
      <input type="date" aria-label={`${props.label}: date`} required={props.required} value={parts.date} onChange={(e) => set({ date: e.target.value })} />
      <TimeInput aria-label={`${props.label}: time`} required={props.required} value={parts.time} onChange={(time) => set({ time })} />
    </span>
  );
}
