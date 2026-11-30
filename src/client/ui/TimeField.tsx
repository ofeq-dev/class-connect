import { useState, type InputHTMLAttributes } from "react";
import { parseTime } from "../time";
import { formatTyping, stepTime } from "./time-field";

/** The message for a time that isn't on the 24-hour clock. */
export const TIME_ERROR = "Enter a time from 00:00 to 23:59, like 16:00.";

type Rest = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type" | "defaultValue">;

/**
 * A 24-hour time field, whatever the browser's locale. The colon shows while you type ("1200"
 * reads 12:00 as you go), ↑ and ↓ step 5 minutes, and it tidies to "HH:MM" on blur.
 * `onChange` gets the time as "HH:MM", or "" while what's typed isn't a time, plus the raw text
 * so a form can tell an empty field from a wrong one.
 */
export function TimeField({
  value,
  onChange,
  className,
  stepFrom,
  ...rest
}: Rest & {
  value: string;
  onChange: (value: string, typed: string) => void;
  /** Where ↑/↓ start from on an empty field. */
  stepFrom?: string;
}) {
  const [draft, setDraft] = useState(value);
  const [shown, setShown] = useState(value);
  // A new value from outside (a reset, an edit form opening) replaces the draft, unless it is
  // just what the draft already means.
  if (value !== shown) {
    setShown(value);
    if (parseTime(draft) !== value) setDraft(value);
  }
  const update = (typed: string) => {
    setDraft(typed);
    const parsed = parseTime(typed) ?? "";
    setShown(parsed);
    onChange(parsed, typed);
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      placeholder="HH:MM"
      maxLength={5}
      className={`input time-input${className ? ` ${className}` : ""}`}
      value={draft}
      onChange={(e) => update(formatTyping(e.target.value))}
      onKeyDown={(e) => {
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          update(stepTime(draft, e.key === "ArrowUp" ? 1 : -1, stepFrom));
        }
        rest.onKeyDown?.(e);
      }}
      onBlur={(e) => {
        const parsed = parseTime(draft);
        if (parsed && parsed !== draft) setDraft(parsed);
        rest.onBlur?.(e);
      }}
    />
  );
}
