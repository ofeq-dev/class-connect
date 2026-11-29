/**
 * How the console knows a Projector window is open in this browser, however it was opened: from
 * the console, from the Course desk, in another tab, or before a reload. Each Projector window
 * answers on a same-origin BroadcastChannel, keyed by its link's secret, so a window on an old
 * link doesn't count. Asking rather than a heartbeat: a hidden window's timers are throttled, but
 * it still answers a message.
 */
export const CHANNEL = "cc-projector";
/** An answer older than this means the window has gone (closed, frozen or on an old link). */
export const STALE_MS = 3000;

type Message = { type: "who" | "here" | "gone" | "focus"; secret: string };

const isMessage = (data: unknown): data is Message =>
  typeof data === "object" && data !== null && typeof (data as Message).secret === "string";

/** The Projector window's side: says it is here on load, answers each "who", and says goodbye. */
export function announceProjector(secret: string, channel = new BroadcastChannel(CHANNEL)): () => void {
  const say = (type: Message["type"]) => channel.postMessage({ type, secret } satisfies Message);
  channel.onmessage = (event: MessageEvent<unknown>) => {
    if (!isMessage(event.data) || event.data.secret !== secret) return;
    if (event.data.type === "who") say("here");
    if (event.data.type === "focus") window.focus();
  };
  say("here");
  // Closing the window doesn't unmount React, so say goodbye on pagehide too; a reload says here again.
  const bye = () => say("gone");
  globalThis.addEventListener?.("pagehide", bye);
  return () => {
    globalThis.removeEventListener?.("pagehide", bye);
    say("gone");
    channel.close();
  };
}

/** The console's side: asks who is there and remembers when this link's window last answered. */
export function watchProjector(secret: string, channel = new BroadcastChannel(CHANNEL)) {
  let seen: number | null = null;
  channel.onmessage = (event: MessageEvent<unknown>) => {
    if (!isMessage(event.data) || event.data.secret !== secret) return;
    if (event.data.type === "here") seen = Date.now();
    if (event.data.type === "gone") seen = null;
  };
  return {
    ask: () => channel.postMessage({ type: "who", secret } satisfies Message),
    /** Asks the window to come forward. Browsers may ignore it without a click in that window. */
    focus: () => channel.postMessage({ type: "focus", secret } satisfies Message),
    isOpen: (now = Date.now()) => seen !== null && now - seen < STALE_MS,
    stop: () => channel.close(),
  };
}
