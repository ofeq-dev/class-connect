import { useSyncExternalStore, type CSSProperties } from "react";
import { ageFade, clockTime, dayClock, dayLabel, instantLabel, relativeTime, shortDateTime, weekdayLabel } from "./time";

const TICK = 30_000;
let now = new Date();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) {
    now = new Date();
    timer = setInterval(() => {
      now = new Date();
      listeners.forEach((l) => l());
    }, TICK);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

/** The current time, shared by every caller and ticking every 30 seconds. */
export const useNow = () => useSyncExternalStore(subscribe, () => now);

const FORMATS = { clock: clockTime, instant: instantLabel, short: shortDateTime, day: dayLabel, weekday: weekdayLabel, dayClock } as const;

/**
 * A time on the 24-hour clock; hovering it shows how long ago (or how soon) it is.
 * `clock` is "21:05", `instant` "Fri 27 Nov, 23:59", `short` "27/11/2026, 23:59", `day` "27 Nov",
 * `weekday` "Tue 1 Dec", `dayClock` "Fri 23:59".
 */
export function Time(props: { at: string | Date; format?: keyof typeof FORMATS; className?: string }) {
  const current = useNow();
  const at = new Date(props.at);
  return (
    <time className={props.className} dateTime={at.toISOString()} title={relativeTime(at, current)}>
      {FORMATS[props.format ?? "clock"](at)}
    </time>
  );
}

/** A local wall-clock time on a date ("2026-11-28", "21:05"), as an instant. */
export const wallClock = (date: string, time: string) => new Date(`${date}T${time}`);

/** Style for an item that greys out with age: sets `--age` (0 fresh, 1 old) for the CSS. */
export function useAgeStyle(at: string | Date): CSSProperties {
  const current = useNow();
  return { "--age": ageFade(at, current).toFixed(2) } as CSSProperties;
}
