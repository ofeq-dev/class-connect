import { useCallback, useEffect, useRef, useState } from "react";

interface ToastState {
  message: string;
  undo?: () => void;
}

/**
 * One short message at a time with an optional Undo, gone after a few seconds. It docks at the
 * start edge of the screen on a wide screen and at the top on a phone, so it never covers the
 * primary button (which sits at the end, or at the bottom of a phone screen).
 */
export function useToast(ms = 6000) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const show = useCallback(
    (message: string, undo?: () => void) => {
      clearTimeout(timer.current);
      setToast({ message, undo });
      timer.current = setTimeout(() => setToast(null), ms);
    },
    [ms],
  );
  const view = (
    // The live region stays on the page so screen readers hear each new message.
    <div className="toast-dock" role="status">
      {toast && (
        <div
          className="toast"
          onKeyDown={(e) => {
            if (e.key === "Escape") setToast(null);
          }}
        >
          <span>{toast.message}</span>
          {toast.undo && (
            <button
              type="button"
              className="btn inv toast-undo"
              onClick={() => {
                toast.undo?.();
                setToast(null);
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
  return { show, view };
}
