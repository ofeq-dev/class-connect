import { parseTime } from "../time";

/**
 * What the time field shows while the Lecturer types: the colon appears as soon as the minutes
 * start ("1200" shows as "12:00", "930" as "9:30"). A leading 3 to 9, or a first pair above 23,
 * is a one-digit hour. A colon or dot the Lecturer typed is kept. Up to four digits.
 */
export function formatTyping(raw: string): string {
  const sep = /[:.]/.exec(raw);
  if (sep) {
    const h = raw.slice(0, sep.index).replace(/\D/g, "").slice(0, 2);
    const m = raw.slice(sep.index + 1).replace(/\D/g, "").slice(0, 2);
    return `${h}:${m}`;
  }
  const digits = raw.replace(/\D/g, "").slice(0, 4);
  if (digits.length < 2) return digits;
  const hourLength = Number(digits[0]) >= 3 || Number(digits.slice(0, 2)) > 23 ? 1 : 2;
  const h = digits.slice(0, hourLength);
  const m = digits.slice(hourLength, hourLength + 2);
  return m ? `${h}:${m}` : h;
}

const DAY = 24 * 60;
const STEP = 5;

/**
 * The time one 5-minute step up (`1`) or down (`-1`), as "HH:MM", snapping an odd time onto the
 * grid in the direction of the step and wrapping round midnight. An empty or unreadable field
 * becomes `fallback`.
 */
export function stepTime(value: string, direction: 1 | -1, fallback = "09:00"): string {
  const parsed = parseTime(value);
  if (!parsed) return fallback;
  const [h, m] = parsed.split(":").map(Number) as [number, number];
  const minutes = h * 60 + m;
  const snapped = direction === 1 ? Math.floor(minutes / STEP) * STEP + STEP : Math.ceil(minutes / STEP) * STEP - STEP;
  const next = ((snapped % DAY) + DAY) % DAY;
  return `${String(Math.floor(next / 60)).padStart(2, "0")}:${String(next % 60).padStart(2, "0")}`;
}
