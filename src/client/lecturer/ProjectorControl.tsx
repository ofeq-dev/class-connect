import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ok } from "../api";
import { useProjectorLink, useProjectorWindow } from "./projectorWindow";
import { formatDate, useSessions } from "./queries";

const MODES = [
  { mode: "qr", label: "QR + count" },
  { mode: "poll", label: "Poll" },
  { mode: "blank", label: "Blank" },
] as const;
type Mode = (typeof MODES)[number]["mode"];

/**
 * The console header's projector control: QR + count / Poll (the Poll column's open or closed Poll) / Blank for this
 * Session, whether the window is open, and Open / Show window, Copy link and New link. The mode is server state, so
 * a classroom PC agrees too. (The live thumbnail was dropped after the 2026-11-28 rehearsal, #68.)
 */
export function ProjectorControl(props: { courseId: string; sessionId: string; pollId: number | null }) {
  const { courseId, sessionId, pollId } = props;
  const client = useQueryClient();
  const link = useProjectorLink(courseId);
  const projector = link.projector;
  const sessions = useSessions(courseId);
  const { open: windowOpen, blocked, openWindow } = useProjectorWindow(projector.data?.secret);

  const setMode = useMutation({
    mutationFn: async (projectorMode: Mode) =>
      ok(
        await api.api.lecturer.courses[":courseId"].sessions[":sessionId"].$patch({
          param: { courseId, sessionId },
          json: projectorMode === "poll" ? { projectorMode, projectedPollId: pollId ?? 0 } : { projectorMode },
        }),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: ["projector"] }),
  });

  const view = projector.data?.view;
  const ours = view?.sessionId === Number(sessionId);
  const current = ours ? view?.mode : null;
  const other = view && view.sessionId !== null && !ours ? sessions.data?.sessions.find((s) => s.id === view.sessionId) : null;

  function choose(mode: Mode) {
    setMode.mutate(mode);
    if (!windowOpen) openWindow();
  }

  return (
    <div className="projctl">
      <div className="projctl-side">
        <span className="small muted" aria-live="polite">
          {blocked
            ? "The browser blocked the window. Allow pop-ups for this site."
            : windowOpen
              ? "Projector window open"
              : "Projector window not open"}
        </span>
        <span className="seg" role="group" aria-label="What the projector shows">
          {MODES.map(({ mode, label }) => (
            <button
              key={mode}
              type="button"
              aria-pressed={current === mode}
              disabled={!projector.data || setMode.isPending || (mode === "poll" && pollId === null)}
              onClick={() => choose(mode)}
            >
              {label}
            </button>
          ))}
        </span>
        {other && (
          <span className="small muted">Showing the {formatDate(other.date)} Session</span>
        )}
        {setMode.error && <span className="error small" role="alert">{setMode.error.message}</span>}
        {projector.data && (
          <span className="small row">
            <button type="button" className="link" onClick={openWindow}>
              {windowOpen ? "Show window" : "Open window"}
            </button>
            <button type="button" className="link" aria-label="Copy projector link" onClick={() => void link.copy()}>
              {link.copied ? "Copied" : "Copy link"}
            </button>
            <button type="button" className="link" aria-label="New projector link" disabled={link.renew.isPending} onClick={link.makeNew}>
              {link.renew.isPending ? "Making…" : "New link"}
            </button>
          </span>
        )}
        {link.renew.error && <span className="error small" role="alert">{link.renew.error.message}</span>}
      </div>
    </div>
  );
}
