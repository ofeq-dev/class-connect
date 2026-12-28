import { useMemo, type CSSProperties } from "react";
import type { ProjectorView as View } from "../../server/http/projector";
import { CorrectMark } from "../ui/marks";
import { qrModules } from "../ui/qr";
import "./projector.css";

export type { View };

type CheckIn = NonNullable<View["checkIn"]>;
type Poll = NonNullable<View["poll"]>;

function QrCode({ text, label }: { text: string; label: string }) {
  const { size, path } = useMemo(() => qrModules(text), [text]);
  const quiet = 4; // The spec's quiet zone, in modules.
  return (
    <svg
      className="p-qr"
      viewBox={`${-quiet} ${-quiet} ${size + 2 * quiet} ${size + 2 * quiet}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={label}
    >
      <rect x={-quiet} y={-quiet} width={size + 2 * quiet} height={size + 2 * quiet} fill="#fff" />
      {/* Ink, the darkest colour in the system: a phone camera reads it like black. */}
      <path d={path} fill="#14246B" />
    </svg>
  );
}

/** The Word link split after the host, so it breaks at the slash and never mid-word. */
function WordLink({ origin, words, small }: { origin: string; words: string; small?: string }) {
  return (
    <p className="p-wl">
      {small && <small>{small}</small>}
      {new URL(origin).host}/<wbr />
      <span className="nowrap">{words}</span>
    </p>
  );
}

/** A segmented meter, as on the Lecturer's readouts: one segment per Student on the Roster. */
function Meter({ lit, total }: { lit: number; total: number }) {
  if (total < 1 || total > 80) return null; // Past 80 the segments are too thin to read across a room.
  return (
    <div className="p-meter" style={{ "--n": total } as CSSProperties} aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <i key={i} className={i < lit ? undefined : "o"} />
      ))}
    </div>
  );
}

/**
 * What the class sees, at 16:9 and always ink on white: the projector follows what's happening.
 * - Nothing up: the Course name and "Nothing on screen yet".
 * - Check-in open: a big QR code, the Word link and the checked-in count.
 * - A Poll (open or closed) or its shared results: full screen, with its own QR in the side
 *   column, and the Check-in QR under it while Check-in is open.
 * Sized in container units, so it is the same picture at any window size.
 */
export function ProjectorView({ view, origin, live }: { view: View; origin: string; live: boolean }) {
  if (view.poll) return <PollScreen poll={view.poll} checkIn={view.checkIn} origin={origin} />;
  if (view.checkIn) return <CheckInScreen checkIn={view.checkIn} origin={origin} />;
  return (
    <div className="proj p-idle">
      <h2>{view.courseName}</h2>
      <p className="p-wait">Nothing on screen yet</p>
      <p className={`p-conn${live ? "" : " off"}`} role="status">
        {live ? "Connected" : "Reconnecting…"}
      </p>
    </div>
  );
}

function CheckInScreen({ checkIn, origin }: { checkIn: CheckIn; origin: string }) {
  return (
    <div className="proj p-checkin">
      <div className="p-qrbox">
        <QrCode text={`${origin}/s/${checkIn.qrCode}`} label="QR code to check in" />
      </div>
      <div className="p-side">
        <h2 className="p-sign">Scan to check in</h2>
        <WordLink origin={origin} words={checkIn.wordLink} small="No camera? Type" />
        <div className="p-ro" aria-live="polite">
          <b className="num">{checkIn.checkedIn}</b>
          <span>checked in</span>
          <Meter lit={checkIn.checkedIn} total={checkIn.total} />
        </div>
      </div>
    </div>
  );
}

function PollScreen({ poll, checkIn, origin }: { poll: Poll; checkIn: CheckIn | null; origin: string }) {
  const results = poll.shared;
  const line = results ? "Results" : poll.status === "open" ? "Poll open, vote on your phone" : "Poll closed";
  return (
    <div className={`proj p-poll${checkIn ? " with-checkin" : ""}`}>
      <div className="p-main">
        <p className={`p-st${poll.status === "open" ? "" : " off"}`}>{line}</p>
        <h2 dir="auto">{poll.question}</h2>
        {results ? (
          <ul className="p-bars">
            {poll.options.map((o) => {
              const n = o.votes ?? 0;
              const pct = poll.votes ? Math.round((n * 100) / poll.votes) : 0;
              return (
                <li key={o.id}>
                  <span className="l" dir="auto">
                    {o.label}
                    {poll.correctOptionId === o.id && <CorrectMark />}
                  </span>
                  <b className="num">{pct}%</b>
                  <span className="tr" aria-hidden="true">
                    <i style={{ inlineSize: `${pct}%` }} />
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <ol className="p-opts">
            {poll.options.map((o) => (
              <li key={o.id} dir="auto">
                {o.label}
              </li>
            ))}
          </ol>
        )}
        {poll.explanation && <p className="p-why" dir="auto">{poll.explanation}</p>}
      </div>
      <div className="p-corner">
        <div className="p-qrw">
          <QrCode text={`${origin}/${poll.wordLink}`} label="QR code for this Poll" />
        </div>
        <WordLink origin={origin} words={poll.wordLink} />
        <div className="p-ro" aria-live="polite">
          <b className="num">{poll.votes}</b>
          <span>{poll.votes === 1 ? "vote" : "votes"}</span>
        </div>
        {checkIn && (
          <div className="p-late">
            <QrCode text={`${origin}/s/${checkIn.qrCode}`} label="QR code to check in" />
            <p>
              <b>Scan to check in</b>
              <span className="num">{checkIn.checkedIn} checked in</span>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
