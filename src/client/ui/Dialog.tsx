import { useEffect, useId, useRef, type ReactNode } from "react";
import { focusables, trapTab } from "./focus";

export interface DialogProps {
  open: boolean;
  /** Esc, a click on the backdrop and Cancel all call this. */
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  /** "danger" for a destructive confirm: a red frame and plate, and role="alertdialog". */
  tone?: "danger";
  wide?: boolean;
  /** The id of the element that describes the dialog (a confirm's sentence). */
  describedBy?: string;
  /** The element to focus on opening; the first field or button otherwise. */
  initialFocus?: () => HTMLElement | null | undefined;
}

/**
 * A modal dialog on native `<dialog>`: Esc and a backdrop click cancel, Tab stays inside while
 * it is open, and focus goes back where it was when it closes. The title sits on a sign plate;
 * put the actions last in an `<Actions>` row, primary rightmost.
 */
export function Dialog({ open, onClose, title, children, tone, wide, describedBy, initialFocus }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const initialFocusRef = useRef(initialFocus);
  initialFocusRef.current = initialFocus;

  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();
    const target = initialFocusRef.current?.() ?? focusables(dialog)[0];
    target?.focus();
    return () => {
      if (dialog.open) dialog.close();
      // Back to whatever opened the dialog, if it's still on the page.
      if (returnTo?.isConnected) returnTo.focus();
    };
  }, [open]);

  if (!open) return null;
  return (
    <dialog
      ref={ref}
      className={`dialog${wide ? " wide" : ""}${tone === "danger" ? " danger-d" : ""}`}
      role={tone === "danger" ? "alertdialog" : undefined}
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      aria-modal="true"
      onCancel={(e) => {
        // Esc: let React decide, so the dialog's state stays the source of truth.
        e.preventDefault();
        onCloseRef.current();
      }}
      onKeyDown={(e) => {
        if (ref.current) trapTab(ref.current, e.nativeEvent);
      }}
      onMouseDown={(e) => {
        // A press on the ::backdrop lands on the <dialog> itself, outside its box.
        if (e.target !== ref.current) return;
        const box = ref.current.getBoundingClientRect();
        const inside = e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
        if (!inside) onCloseRef.current();
      }}
    >
      <div className={`plate${tone === "danger" ? " stop" : ""}`}>
        <h2 id={titleId}>{title}</h2>
      </div>
      <div className="pad dialog-body">{children}</div>
    </dialog>
  );
}

/** The row of buttons at the end of a dialog or form: Cancel, then the primary rightmost. */
export function Actions({ children, start }: { children: ReactNode; start?: boolean }) {
  return <div className={`actions${start ? " start" : ""}`}>{children}</div>;
}
