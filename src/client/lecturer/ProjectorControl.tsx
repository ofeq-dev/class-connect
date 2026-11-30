import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { ProjectorView } from "../../server/http/projector";
import { api, ok } from "../api";
import { useProjectorWindow } from "./projectorWindow";
import { useProjector } from "./queries";

/** The live header's read-only "On screen: …" line. */
export function onScreen(view: ProjectorView | undefined): string {
  if (!view) return "…";
  if (view.poll) return `${view.poll.shared ? "Results" : "Poll"}: “${view.poll.question || "Untitled poll"}”`;
  if (view.checkIn) return "QR code and count";
  return "Nothing";
}

/**
 * The live header's projector part. It only reports: whether a projector is connected (from the
 * server, through the projector's own live connection, so a classroom PC counts), and what is on
 * screen, which follows Check-in and the Polls. Take off screen is the one control; Open window opens
 * (or brings forward) the projector window in this browser. `openOnArrival` opens it once the link
 * has loaded, for Start Session (the click on the Course page still counts as the user's gesture).
 */
export function ProjectorControl({ courseId, openOnArrival }: { courseId: string; openOnArrival?: boolean }) {
  const client = useQueryClient();
  const projector = useProjector(courseId);
  const secret = projector.data?.secret;
  const { open: windowOpen, blocked, openWindow } = useProjectorWindow(secret);

  const opened = useRef(false);
  useEffect(() => {
    if (!openOnArrival || !secret || opened.current) return;
    opened.current = true;
    openWindow();
  }, [openOnArrival, secret, openWindow]);

  const takeOff = useMutation({
    mutationFn: async () =>
      ok(await api.api.lecturer.courses[":courseId"].projector["take-off-screen"].$post({ param: { courseId } })),
    onSuccess: (data) => client.setQueryData(["projector", "course", Number(courseId)], data),
  });

  const data = projector.data;
  const connected = !!data?.connected;
  return (
    <div className="projector">
      <p aria-live="polite">
        <span className={`lamp${connected ? " pulse" : " off"}`}>{connected ? "Projector connected" : "No projector connected"}</span>
        <span>On screen: {onScreen(data?.view)}</span>
      </p>
      <div className="projector-actions">
        <button type="button" className="btn inv" disabled={!data?.view.poll || takeOff.isPending} onClick={() => takeOff.mutate()}>
          Take off screen
        </button>
        <button type="button" className="btn inv" disabled={!secret} onClick={openWindow}>
          {windowOpen ? "Show window" : "Open window"}
        </button>
      </div>
      {blocked && (
        <p className="projector-note" role="alert">
          The browser blocked the projector window. Allow pop-ups for this site, then press Open window.
        </p>
      )}
      {(takeOff.error ?? projector.error) && (
        <p className="projector-note" role="alert">
          {(takeOff.error ?? projector.error)!.message}
        </p>
      )}
    </div>
  );
}
