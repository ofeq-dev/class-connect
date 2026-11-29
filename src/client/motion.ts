import { useRef } from "react";

/**
 * Which items in a live list arrived after it first loaded (a Comment or Poll coming in over
 * Live events), so only those animate in, not the whole list on page load. Pass the items' keys
 * on every render; `undefined` while the list is still loading.
 */
export function useArrivals(keys: readonly (string | number)[] | undefined): (key: string | number) => boolean {
  const seen = useRef<Set<string | number> | null>(null);
  const fresh = useRef(new Set<string | number>());
  if (keys) {
    if (seen.current === null) {
      seen.current = new Set(keys);
    } else {
      for (const k of keys) {
        if (!seen.current.has(k)) {
          seen.current.add(k);
          fresh.current.add(k);
        }
      }
    }
  }
  return (key) => fresh.current.has(key);
}

/** "arrive" for an item that came in after the list loaded, for the CSS. */
export const arriveClass = (isNew: boolean) => (isNew ? " arrive" : "");
