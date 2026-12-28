import type { CSSProperties, ReactNode } from "react";
import { TickIcon } from "./icons";

/**
 * Sign plate: the ink heading bar of a section, with the one "+ Add" action (or a link) at the end.
 * Pass `level` for the heading level (2 by default).
 */
export function Plate({ title, children, level = 2, tone }: { title: ReactNode; children?: ReactNode; level?: 2 | 3; tone?: "stop" }) {
  const H = level === 2 ? "h2" : "h3";
  return (
    <div className={`plate${tone ? ` ${tone}` : ""}`}>
      <H>{title}</H>
      {children && <div className="plate-end">{children}</div>}
    </div>
  );
}

/** A status line: a pink swipe for something live ("Check-in open"), flat when `off`. */
export function Status({ children, off }: { children: ReactNode; off?: boolean }) {
  return <p className={`status${off ? " off" : ""}`}>{children}</p>;
}

/** A tag: a bordered label for a state; `todo` is the yellow "waiting on you" swipe. */
export function Tag({ children, todo, go }: { children: ReactNode; todo?: boolean; go?: boolean }) {
  return <span className={`tag${todo ? " todo" : ""}${go ? " go" : ""}`}>{children}</span>;
}

/** Marks a Poll's correct answer, after its label: a tick and the word, never colour alone. */
export function CorrectMark() {
  return (
    <span className="correct">
      <TickIcon />
      Correct
    </span>
  );
}

/** A rubber stamp for things already shared ("Shared", "Reviews shared"). */
export function Stamp({ children }: { children: ReactNode }) {
  return (
    <span className="stamp done">
      <TickIcon />
      {children}
    </span>
  );
}

/**
 * A count badge after a label. The count is read with its noun, separately from the label, so a
 * screen reader hears "Session, 1 open Comment" and not "Session 1".
 */
export function CountBadge({ count, noun, plural }: { count: number; noun: string; plural?: string }) {
  const words = `${count} ${count === 1 ? noun : (plural ?? `${noun}s`)}`;
  return (
    <span className="badge num">
      <span aria-hidden="true">{count}</span>
      <span className="vh">, {words}</span>
    </span>
  );
}

/** A filter chip: a toggle button whose count sits in its own box, read as "<label>, <n> <noun>". */
export function Chip({
  label,
  count,
  noun,
  plural,
  pressed,
  onClick,
}: {
  label: ReactNode;
  count?: number;
  noun?: string;
  plural?: string;
  pressed: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="chip" aria-pressed={pressed} onClick={onClick}>
      <span className="l">{label}</span>
      {count !== undefined && (
        <span className="c num">
          <span aria-hidden="true">{count}</span>
          {noun && <span className="vh">, {count} {count === 1 ? noun : (plural ?? `${noun}s`)}</span>}
          {!noun && <span className="vh">, {count}</span>}
        </span>
      )}
    </button>
  );
}

/** A readout window: big pink digits on ink, with a small caption. */
export function Readout({ value, caption, className }: { value: ReactNode; caption?: ReactNode; className?: string }) {
  return (
    <p className={`ro num${className ? ` ${className}` : ""}`}>
      {value}
      {caption && <small>{caption}</small>}
    </p>
  );
}

/**
 * A segmented meter: one segment per Student, Vote or Review, `lit` of them lit. Decorative; say
 * the numbers in words beside it. `paper` is the ink-on-paper version for light surfaces.
 */
export function Meter({ lit, total, paper, fill }: { lit: number; total: number; paper?: boolean; fill?: boolean }) {
  const n = Math.max(total, 1);
  return (
    <div className={`meter${paper ? " paper" : ""}${fill ? " fill" : ""}`} style={{ "--n": n } as CSSProperties} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <i key={i} className={i < lit ? undefined : "o"} style={{ "--i": i } as CSSProperties} />
      ))}
    </div>
  );
}

/**
 * Facts in a line, "31 Students · 29 phones claimed": the dots are drawn by the CSS (`.dots`), and
 * a screen reader hears a comma between facts instead of a run-on.
 */
export function Facts({ items }: { items: string[] }) {
  return (
    <>
      {items.map((fact, i) => (
        <span key={fact}>
          {i > 0 && <span className="vh">, </span>}
          {fact}
        </span>
      ))}
    </>
  );
}
