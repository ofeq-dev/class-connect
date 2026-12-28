import type { Clock } from "../clock";

const WINDOW_MS = 15 * 60_000;
/** Wrong passwords in 15 minutes: for one Lecturer ID from one network, and from one network in all. */
export const MAX_PER_ACCOUNT = 10;
export const MAX_PER_NETWORK = 30;

/**
 * Counts wrong passwords, in memory. The limit on a Lecturer ID is per network, so nobody can lock
 * a Lecturer out from somewhere else by guessing on purpose.
 */
export function createAttempts(clock: Clock) {
  const failed = new Map<string, number[]>();
  const recent = (key: string) => {
    const since = clock.now().getTime() - WINDOW_MS;
    const times = (failed.get(key) ?? []).filter((t) => t > since);
    if (times.length) failed.set(key, times);
    else failed.delete(key);
    return times.length;
  };
  const keys = (idNumber: string, network: string) => [`${network} ${idNumber.slice(0, 40)}`, network] as const;
  return {
    blocked(idNumber: string, network: string): boolean {
      const [one, all] = keys(idNumber, network);
      return recent(one) >= MAX_PER_ACCOUNT || recent(all) >= MAX_PER_NETWORK;
    },
    fail(idNumber: string, network: string): void {
      // Old entries for networks not seen again are dropped, so the map can't grow for ever.
      if (failed.size > 1000) for (const key of [...failed.keys()]) recent(key);
      for (const key of keys(idNumber, network)) failed.set(key, [...(failed.get(key) ?? []), clock.now().getTime()]);
    },
    succeed(idNumber: string, network: string): void {
      failed.delete(keys(idNumber, network)[0]);
    },
  };
}
