import { useMemo, type ReactNode } from "react";
import type { ProjectorView as View } from "../../server/http/projector";
import { qrModules } from "./qr";
import "./projector.css";

export type { View };

/** "Monday 30 November" for a YYYY-MM-DD date, without shifting it through a time zone. */
function longDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
}

function QrCode({ text, label }: { text: string; label: string }) {
  const { size, path } = useMemo(() => qrModules(text), [text]);
  const quiet = 4; // The spec's quiet zone, in modules.
  return (
    <svg
      viewBox={`${-quiet} ${-quiet} ${size + 2 * quiet} ${size + 2 * quiet}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={label}
    >
      <rect x={-quiet} y={-quiet} width={size + 2 * quiet} height={size + 2 * quiet} fill="#fff" />
      <path d={path} fill="#111" />
    </svg>
  );
}

/** A QR code with its easy-to-type word link under it, for a phone that can't scan. */
function QrWithLink({ url, wordLink, origin, label }: { url: string; wordLink: string; origin: string; label: string }) {
  return (
    <div className="qr">
      <QrCode text={url} label={label} />
      <div className="p-link">
        {new URL(origin).host}/{wordLink}
      </div>
    </div>
  );
}

const SAY = {
  open: "Scan with your phone camera to check in",
  "not-opened": "Scan with your phone camera. Check-in opens soon.",
  closed: "Check-in is closed.",
} as const;

/**
 * What the class sees, at 16:9 and always light: the QR code, the Session and the live checked-in
 * count, or Blank; a Poll sits on top of either, with its own QR and word link, and a small Check-in
 * QR and count in the corner over QR. Sized in container units, so it fills the window at any size
 * and the console thumbnail is the same picture, smaller.
 */
export function ProjectorView({ view, origin }: { view: View; origin: string }) {
  if (view.poll) {
    const corner = view.mode === "qr" && (
      <aside className="corner">
        <QrWithLink url={`${origin}/s/${view.session.qrCode}`} wordLink={view.wordLink} origin={origin} label="QR code to check in" />
        <div className="p-say">
          <span className="p-hl">{view.checkedIn}</span> checked in
        </div>
      </aside>
    );
    return <PollScreen poll={view.poll} corner={corner} origin={origin} />;
  }
  if (view.mode === "blank") {
    return (
      <div className="proj blank" aria-label="Blank">
        <span>Class Connect</span>
      </div>
    );
  }
  const { session, checkedIn, window } = view;
  return (
    <div className="proj">
      <QrWithLink url={`${origin}/s/${session.qrCode}`} wordLink={view.wordLink} origin={origin} label="QR code to check in" />
      <div className="col">
        <div className="p-course">{view.courseName}</div>
        <h1>
          {longDate(session.date)}
          <br />
          <span className="p-time">
            {session.start}–{session.end}
          </span>
        </h1>
        <div className="p-say">{SAY[window]}</div>
        <div className="p-count" aria-live="polite">
          <span className="p-big">
            <span className="p-hl">{checkedIn}</span>
          </span>
          <span className="p-say">checked in</span>
        </div>
      </div>
    </div>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

type Poll = NonNullable<View["poll"]>;

function pollLine(poll: Poll) {
  const votes = plural(poll.votes, "vote");
  if (poll.status !== "closed") return `${votes} so far`;
  return `Closed · ${votes}`;
}

/**
 * A Poll: its QR code and word link, the question and options with the vote count; each option's
 * share only once its results are shared.
 */
function PollScreen({ poll, corner, origin }: { poll: Poll; corner: ReactNode; origin: string }) {
  const shared = poll.shared;
  return (
    <div className={`proj poll${corner ? " with-qr" : ""}`}>
      <QrWithLink url={`${origin}/${poll.wordLink}`} wordLink={poll.wordLink} origin={origin} label="QR code to open the Poll" />
      <div className="col">
        <div className="p-course">Poll · scan or type the link to vote</div>
        <div className="pq" dir="auto">
          {poll.question}
        </div>
        <div className="po">
          {poll.options.map((o) => {
            const pct = shared && poll.votes ? Math.round(((o.votes ?? 0) * 100) / poll.votes) : 0;
            return (
              <div key={o.id}>
                {shared && <i style={{ width: `${pct}%` }} />}
                <span dir="auto">{o.label}</span>
                {shared && <b>{pct}%</b>}
              </div>
            );
          })}
        </div>
        <div className="p-say" aria-live="polite">
          {pollLine(poll)}
        </div>
      </div>
      {corner}
    </div>
  );
}
