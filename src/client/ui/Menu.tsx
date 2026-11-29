import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { DownIcon } from "./icons";

/**
 * A disclosure menu: a button that shows and hides a short list of links and buttons. It is not
 * an ARIA `menu` (no arrow-key roving); Tab moves through the items as anywhere else. Esc or a
 * click outside closes it, and Esc puts focus back on the button. Picking an item closes it.
 */
export function Menu({ label, children, align = "end" }: { label: ReactNode; children: ReactNode; align?: "start" | "end" }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onFocus = (e: FocusEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("focusin", onFocus);
    };
  }, [open]);

  return (
    <div
      className="menu-wrap"
      ref={wrap}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
          button.current?.focus();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        className="menu-btn"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
      >
        {label}
        <DownIcon />
      </button>
      <div
        className={`menu${align === "start" ? " start" : ""}`}
        id={panelId}
        hidden={!open}
        onClick={(e) => {
          // Following a link or pressing a button closes the menu; a switch inside stays open.
          const target = e.target as HTMLElement;
          if (target.closest("a, button:not([aria-pressed]):not([role=switch])")) setOpen(false);
        }}
      >
        {children}
      </div>
    </div>
  );
}
