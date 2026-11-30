import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { api, ApiError, ok } from "../api";
import { useLiveEvents } from "../live";
import { announceProjector } from "./presence";
import { ProjectorView } from "./ProjectorView";
import { usePageTitle } from "../ui/Page";

/**
 * /p/<secret>, the public Projector window: no sign-in, the unguessable link is the access. It
 * follows the Projector scope's notices, which carry only "the picture changed" and "the count changed",
 * and its open stream tells the Lecturer's live screen that a projector is connected.
 */
export function ProjectorPage() {
  const { secret = "" } = useParams();
  const view = useQuery({
    queryKey: ["projector", secret],
    queryFn: async () => ok(await api.api.projector[":secret"].$get({ param: { secret } })),
    // A classroom PC is left running: keep trying through a dropped connection, but not a replaced link.
    retry: (_, error) => !(error instanceof ApiError && error.status === 404),
    retryDelay: 5000,
  });
  const gone = view.error instanceof ApiError && view.error.status === 404;
  // The live connection is also how the Lecturer's screen knows a projector is connected.
  const live = useLiveEvents(gone ? null : `/api/projector/${encodeURIComponent(secret)}/events`);
  const [fullScreen, setFullScreen] = useState(false);

  // Tells the Lecturer's console in this browser that the window is open, however it was opened (#68).
  useEffect(() => (gone ? undefined : announceProjector(secret)), [secret, gone]);

  usePageTitle("Projector");

  // The Full screen button hides while the mouse rests, so it never covers a QR code.
  const [still, setStill] = useState(false);
  useEffect(() => {
    let timer = setTimeout(() => setStill(true), 3000);
    const moved = () => {
      setStill(false);
      clearTimeout(timer);
      timer = setTimeout(() => setStill(true), 3000);
    };
    window.addEventListener("pointermove", moved);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", moved);
    };
  }, []);

  useEffect(() => {
    const sync = () => setFullScreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  return (
    <main className={`projector-page${still ? " still" : ""}`}>
      {!view.error && <h1 className="vh">Projector</h1>}
      {!fullScreen && document.fullscreenEnabled && (
        <button className="fs" type="button" onClick={() => void document.documentElement.requestFullscreen()}>
          Full screen
        </button>
      )}
      <div className="frame">
        {view.data && <ProjectorView view={view.data} origin={window.location.origin} live={live} />}
        {view.error && (
          <div className="proj gone" role="alert">
            <h1>{gone ? "This projector link no longer works." : "The projector can’t reach Class Connect."}</h1>
            <p>
              {gone
                ? "Open the new link from Course settings, under Projector."
                : "Check the connection; this page keeps trying."}
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
