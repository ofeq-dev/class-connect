import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api, ok } from "../api";
import { watchProjector } from "../projector/presence";
import { projectorUrl, useProjector } from "./queries";
import { useConfirm } from "../ui/confirm";

/**
 * The Projector window this tab opened, shared by the Course desk and the console so either can
 * bring it forward. Opened without noopener on purpose: a noopener window can't be found by name
 * again, so the next open made a second window (#68).
 */
let handle: Window | null = null;
const NAME = "cc-projector";

const ours = () => !!handle && !handle.closed;

/**
 * Whether a Projector window for this link is open in this browser (ours, or one opened from
 * another page or tab), and the open / bring-forward action. Returns whether a window was opened.
 */
export function useProjectorWindow(secret: string | undefined) {
  const [open, setOpen] = useState(ours);
  const [blocked, setBlocked] = useState(false);
  const watch = useRef<ReturnType<typeof watchProjector> | null>(null);

  useEffect(() => {
    if (!secret) return;
    const w = watchProjector(secret);
    watch.current = w;
    const check = () => setOpen(ours() || w.isOpen());
    w.ask();
    const timer = setInterval(() => {
      check();
      w.ask();
    }, 1000);
    return () => {
      clearInterval(timer);
      w.stop();
      watch.current = null;
    };
  }, [secret]);

  function openWindow(): boolean {
    if (!secret) return false;
    if (ours()) {
      handle!.focus();
      return false;
    }
    // Open elsewhere (another tab or page we don't hold): ask it forward rather than open a second one.
    if (watch.current?.isOpen()) {
      watch.current.focus();
      return false;
    }
    handle = window.open(projectorUrl(secret), NAME, "width=1280,height=720");
    setBlocked(!handle);
    setOpen(!!handle);
    return !!handle;
  }

  return { open, blocked, openWindow };
}

/** Copy the Projector link, or make a new one (the old one stops working at once). */
export function useProjectorLink(courseId: string) {
  const confirm = useConfirm();
  const client = useQueryClient();
  const projector = useProjector(courseId);
  const [copied, setCopied] = useState(false);
  const url = projector.data ? projectorUrl(projector.data.secret) : "";
  const renew = useMutation({
    mutationFn: async () =>
      ok(await api.api.lecturer.courses[":courseId"].projector["new-link"].$post({ param: { courseId } })),
    onSuccess: (data) => {
      client.setQueryData(["projector", "course", Number(courseId)], data);
      setCopied(false);
      // The window this tab opened moves to the new link; any other shows that its link no longer works.
      if (ours()) handle!.location.replace(projectorUrl(data.secret));
    },
  });

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function makeNew() {
    const yes = await confirm({
      title: "Make a new projector link?",
      body: "The old one stops working at once, including on a classroom PC.",
      action: "Make new link",
    });
    if (yes) {
      renew.mutate();
    }
  }

  return { projector, url, copied, copy, renew, makeNew };
}
