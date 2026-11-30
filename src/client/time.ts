/*
 * Every time the app shows or takes is on the 24-hour clock, whatever the browser's locale
 * (#66): formatting pins `hourCycle: "h23"`, and time fields are TimeField (ui/TimeField.tsx), not a native
 * `type="time"` (which follows the locale and shows a 12-hour picker in some browsers).
 */

const H23 = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;

/** "10:18" for an instant, in the browser's own time zone. */
export const clockTime = (at: string | Date) => new Date(at).toLocaleTimeString("en-GB", H23);

/** "Mon 7 Dec, 23:59" for an instant, in the browser's time zone. */
export const instantLabel = (at: string | Date) =>
  new Date(at).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", ...H23 });

/** "27 Nov" for an instant's day, in the browser's time zone. */
export const dayLabel = (at: string | Date) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** "Tue 1 Dec" for an instant's day, in the browser's time zone. */
export const weekdayLabel = (at: string | Date) =>
  new Date(at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

/** "Fri 23:59" for an instant, in the browser's time zone. */
export const dayClock = (at: string | Date) => new Date(at).toLocaleString("en-GB", { weekday: "short", ...H23 });

/** "22/11/2026, 00:35" for an instant, in the browser's time zone. */
export const shortDateTime = (at: string | Date) =>
  new Date(at).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", ...H23 });

const RELATIVE = new Intl.RelativeTimeFormat("en-GB", { numeric: "auto", style: "short" });
const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

/** "12 min ago", "in 25 min", "just now": the hover tooltip on every shown time. */
export function relativeTime(at: string | Date, now: Date = new Date()): string {
  const diff = new Date(at).getTime() - now.getTime();
  if (Math.abs(diff) < 60_000) return "just now";
  for (const [unit, ms] of STEPS) {
    if (Math.abs(diff) >= ms) return RELATIVE.format(Math.trunc(diff / ms), unit);
  }
  return "just now";
}

const FADE_FROM = 3 * 60_000;
const FADE_TO = 60 * 60_000;

/** 0 for a Comment a few minutes old, rising to 1 (fully greyed) at an hour. */
export function ageFade(at: string | Date, now: Date = new Date()): number {
  const age = now.getTime() - new Date(at).getTime();
  return Math.min(1, Math.max(0, (age - FADE_FROM) / (FADE_TO - FADE_FROM)));
}

/**
 * A typed time as "HH:MM", or null. Takes "21:05", "21.05", "2105", "930" and a bare hour
 * ("9" is 09:00); rejects anything off the 24-hour clock.
 */
export function parseTime(typed: string): string | null {
  const t = typed.trim();
  let h: string, m: string;
  const parts = /^(\d{1,2})[:.](\d{1,2})$/.exec(t);
  if (parts) {
    [h, m] = [parts[1]!, parts[2]!];
  } else if (/^\d{1,4}$/.test(t)) {
    [h, m] = t.length <= 2 ? [t, "0"] : [t.slice(0, -2), t.slice(-2)];
  } else {
    return null;
  }
  const [hh, mm] = [Number(h), Number(m)];
  if (hh > 23 || mm > 59) return null;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

/** A datetime-local value ("2026-11-30T09:00") as its date and time fields. */
export function splitDateTime(value: string): { date: string; time: string } {
  const [date = "", time = ""] = value.split("T");
  return { date, time: time.slice(0, 5) };
}

/** The date and time fields as a datetime-local value, or "" until both are filled. */
export const joinDateTime = (date: string, time: string) => (date && time ? `${date}T${time}` : "");

/** An instant as a datetime-local input value, in the browser's time zone. */
export function localInput(at: string | Date): string {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
