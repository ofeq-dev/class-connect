import { createContext, useCallback, useContext, useId, useRef, useState, type ReactNode } from "react";
import { Actions, Dialog } from "./Dialog";

export interface ConfirmOptions {
  /** The question on the plate: "Delete Tue 1 Dec 09:00?" */
  title: string;
  /** What happens, in a sentence or two. */
  body?: ReactNode;
  /** The confirming button, named after the action: "Delete Session", never "OK". */
  action: string;
  /** "danger" (the default) for destroying or discarding; "primary" for anything else. */
  tone?: "danger" | "primary";
  /** The other button; "Cancel" unless the action needs a clearer opposite. */
  cancel?: string;
}

type Ask = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<Ask | null>(null);

/** The app's one confirm dialog, in place of `window.confirm()`. Wrap the app in it once. */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [asking, setAsking] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((yes: boolean) => void) | null>(null);
  const bodyId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);

  const ask = useCallback<Ask>((options) => {
    resolver.current?.(false);
    setAsking(options);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const answer = (yes: boolean) => {
    resolver.current?.(yes);
    resolver.current = null;
    setAsking(null);
  };

  const danger = (asking?.tone ?? "danger") === "danger";
  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      <Dialog
        open={asking !== null}
        onClose={() => answer(false)}
        title={asking?.title}
        tone={danger ? "danger" : undefined}
        describedBy={asking?.body ? bodyId : undefined}
        // A destructive confirm starts on Cancel, so a stray Enter doesn't destroy anything.
        initialFocus={() => (danger ? cancelRef.current : undefined)}
      >
        {asking?.body && <p id={bodyId}>{asking.body}</p>}
        <Actions>
          <button ref={cancelRef} type="button" className="btn" onClick={() => answer(false)}>
            {asking?.cancel ?? "Cancel"}
          </button>
          <button type="button" className={`btn ${danger ? "danger" : "primary"}`} onClick={() => answer(true)}>
            {asking?.action}
          </button>
        </Actions>
      </Dialog>
    </ConfirmContext.Provider>
  );
}

/** `const confirm = useConfirm(); if (await confirm({ title, action })) …` */
export function useConfirm(): Ask {
  const ask = useContext(ConfirmContext);
  if (!ask) throw new Error("useConfirm needs a <ConfirmProvider> above it");
  return ask;
}
