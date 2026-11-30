import { clockTime } from "./time";
import type { HeldStudent, PendingNetwork, StudentCheckIn, WhoRow, WindowState } from "../server/attendance";

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const LOOKUP_TIMEOUT = 4000;

async function ask(fetcher: typeof fetch, url: string): Promise<string | null> {
  try {
    const res = await fetcher(url, { signal: AbortSignal.timeout(LOOKUP_TIMEOUT), cache: "no-store" });
    if (!res.ok) return null;
    return (await res.text()).trim() || null;
  } catch {
    return null;
  }
}

/**
 * The Lecturer's public addresses, as their own browser reaches the internet (ADR 0001). Each
 * family is asked separately; a network without one simply reports it missing.
 */
export async function lecturerAddresses(
  fetcher: typeof fetch = fetch,
): Promise<{ ipv4: string | null; ipv6: string | null }> {
  const [ipv4, ipv6] = await Promise.all([
    ask(fetcher, "https://api4.ipify.org/"),
    ask(fetcher, "https://api6.ipify.org/"),
  ]);
  return {
    ipv4: ipv4 && IPV4.test(ipv4) ? ipv4 : null,
    ipv6: ipv6 && ipv6.includes(":") ? ipv6 : null,
  };
}


export type CheckInTone = "ok" | "wait" | "todo" | "bad";

/** The Student's own Check-in line on Today: one spot, whatever the state. */
export function checkInLine(
  { status, at }: StudentCheckIn,
  time: (iso: string) => string = clockTime,
): { title: string; detail: string; tone: CheckInTone } {
  switch (status) {
    case "present":
      return { title: `Checked in at ${at ? time(at) : ""}`.trim(), detail: "You’re on the attendance sheet for this Session.", tone: "ok" };
    case "pending":
      return {
        title: "Pending check-in: your Lecturer will confirm it",
        detail: "Your phone isn’t on the Classroom network yet. Your Lecturer can approve it.",
        tone: "wait",
      };
    case "held":
      return {
        title: "Held check-in: your Lecturer will confirm it",
        detail: "Your Lecturer marked you absent earlier, so they’ll confirm this Check-in.",
        tone: "wait",
      };
    case "closed":
      return {
        title: "Check-in is closed — ask the Lecturer to mark you present",
        detail: "Your Lecturer can still mark you present by hand.",
        tone: "bad",
      };
    case "open":
      return { title: "Not checked in yet", detail: "Scan the QR code on the board with your phone camera.", tone: "todo" };
    case "not-opened":
      return {
        title: "Check-in hasn’t opened yet",
        detail: "When your Lecturer opens it, scan the QR code on the board.",
        tone: "todo",
      };
  }
}

/** The Attendance column's one Check-in button: Open, Close, Reopen. */
export function windowButton(state: WindowState): "Open check-in" | "Close check-in" | "Reopen check-in" {
  return ({ "not-opened": "Open check-in", open: "Close check-in", closed: "Reopen check-in" } as const)[state];
}

/** The state line above it. While the Check-in window is open, and only then, the QR is on the projector. */
export function windowStatus(state: WindowState): string {
  return { "not-opened": "Check-in not opened yet", open: "Check-in open · QR on the projector", closed: "Check-in closed" }[state];
}

/** A network's banner: "2 Pending check-ins from another network" (the names are in Who's here). */
export function networkCard(students: PendingNetwork["students"]): string {
  const n = students.length;
  return `${n} Pending check-in${n === 1 ? "" : "s"} from another network`;
}

const GROUPS = [
  { status: "waiting", title: "Pending check-in" },
  { status: "absent", title: "Not here yet" },
  { status: "present", title: "Present" },
] as const;

/** "Who's here" expanded: Pending check-in, not here yet, present; empty groups left out. */
export function whoGroups<R extends Pick<WhoRow, "status">>(rows: R[]) {
  return GROUPS.map((g) => ({ ...g, rows: rows.filter((r) => r.status === g.status) })).filter((g) => g.rows.length);
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** "Who's here" filtered as the Lecturer types: any part of a name or student ID, ignoring case and accents. */
export function whoFilter<R extends Pick<WhoRow, "name" | "studentId">>(rows: R[], query: string): R[] {
  const q = fold(query.trim());
  if (!q) return rows;
  return rows.filter((r) => fold(r.name).includes(q) || r.studentId.includes(q));
}

/** What a dismissed popup is remembered by: the Student and their first held Check-in, so a new hold pops up again. */
export const heldKey = (h: HeldStudent) => `${h.rosterEntryId}@${h.at}`;

/** Dismissed popups as saved in the tab's sessionStorage; anything unreadable counts as none. */
export function dismissedFrom(raw: string | null): Set<string> {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    return new Set(Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);
  } catch {
    return new Set();
  }
}

/** Who the Held check-in popup names: the first held Student the Lecturer hasn't dismissed, or no one. */
export function heldPopup(held: HeldStudent[], dismissed: ReadonlySet<string>): HeldStudent | null {
  return held.find((h) => !dismissed.has(heldKey(h))) ?? null;
}

type Mark = WhoRow["mark"];

/** What a tap on ✓ or ✕ sends: that mark, or a clear when the tapped icon is already the active one. */
export function markAfterTap(current: Mark, icon: "present" | "absent"): boolean | null {
  return current === icon ? null : icon === "present";
}

/** What Undo sends: the mark there was before the tap. */
export function undoMark(before: Mark): boolean | null {
  return before === null ? null : before === "present";
}
