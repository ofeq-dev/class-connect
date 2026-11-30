import { useEffect, useId, useRef, useState } from "react";
import { DayPicker } from "react-day-picker";
import { enGB } from "react-day-picker/locale";
import { CalendarIcon } from "./icons";

/** "2026-11-30" as a local Date at midnight. */
function toDate(value: string): Date | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
}

/** A local Date as "2026-11-30". */
function toValue(date: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

/** "Mon 30 Nov 2026" */
const longDate = (date: Date) =>
  date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }).replace(",", "");

/**
 * A date field: a button showing the date that opens a month grid (react-day-picker) with Today
 * marked. The grid opens in the flow, pushing what follows down, so it never covers a dialog's
 * buttons. Esc or a click elsewhere closes it and focus returns to the button. The value is
 * "YYYY-MM-DD", or "".
 */
export function DateField({
  value,
  onChange,
  id,
  labelledBy,
  invalid,
  describedBy,
  placeholder = "Choose a date",
}: {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  /** The id of the visible label; the button reads "<label> <date>". */
  labelledBy?: string;
  invalid?: boolean;
  describedBy?: string;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = toDate(value);
  const [month, setMonth] = useState<Date>(selected ?? new Date());
  const valueId = useId();
  const popId = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [open]);

  return (
    <div
      className="date-field"
      ref={wrap}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          // Close the grid only, not the dialog it sits in.
          e.preventDefault();
          e.stopPropagation();
          close(true);
        }
      }}
    >
      <button
        ref={button}
        id={id}
        type="button"
        className="input datebtn"
        aria-labelledby={labelledBy ? `${labelledBy} ${valueId}` : undefined}
        aria-expanded={open}
        aria-controls={open ? popId : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onClick={() => {
          if (!open) setMonth(selected ?? new Date());
          setOpen(!open);
        }}
      >
        <span className="num" id={valueId}>
          {selected ? longDate(selected) : placeholder}
        </span>
        <CalendarIcon />
      </button>
      {open && (
        <div className="pop" id={popId} role="group" aria-label="Choose a date">
          <DayPicker
            mode="single"
            locale={enGB}
            weekStartsOn={1}
            showOutsideDays
            fixedWeeks
            autoFocus
            navLayout="around"
            month={month}
            onMonthChange={setMonth}
            selected={selected}
            onSelect={(date) => {
              if (date) onChange(toValue(date));
              close(true);
            }}
          />
          <p className="legend" aria-hidden="true">
            <span>
              <i className="lg-today" />
              Today
            </span>
            <span>
              <i className="lg-sel" />
              Chosen
            </span>
          </p>
        </div>
      )}
    </div>
  );
}
