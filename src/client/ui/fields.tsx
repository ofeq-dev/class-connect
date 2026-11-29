import { useCallback, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { collectErrors, type Rule } from "./validation";

/** The props a field's control takes from `<Field>`: its id and the links to its hint and error. */
export interface FieldControlProps {
  id: string;
  "aria-invalid": true | undefined;
  "aria-describedby": string | undefined;
}

export function ErrorIcon() {
  return (
    <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" aria-hidden="true">
      <path d="M12 3L2 21h20L12 3zM12 10v5M12 18v.5" />
    </svg>
  );
}

/** An error message under a field (or a form), with the warning sign. */
export function ErrorMessage({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <span className="errmsg" id={id}>
      <ErrorIcon />
      <span>{children}</span>
    </span>
  );
}

/**
 * A labelled field (its label has the id `<id>-label`). The control comes from the render prop, so it gets the id, `aria-invalid`
 * and `aria-describedby` (the hint and, after a failed submit, the error shown under it).
 */
export function Field({
  label,
  hint,
  error,
  id: givenId,
  className,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  id?: string;
  className?: string;
  children: (control: FieldControlProps) => ReactNode;
}) {
  const autoId = useId();
  const id = givenId ?? autoId;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className={`field${className ? ` ${className}` : ""}`}>
      <label htmlFor={id} id={`${id}-label`}>
        {label}
      </label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy })}
      {hint && (
        <small id={hintId} className="hint">
          {hint}
        </small>
      )}
      {error && <ErrorMessage id={errorId}>{error}</ErrorMessage>}
    </div>
  );
}

/**
 * Checks a form on submit, in place of native `required` bubbles. Give `check` one rule per
 * field, in the order the fields appear: a message for a bad field, a falsy value for a good one.
 * It shows the messages and moves focus to the first bad field (found by `ids[field]`, which
 * defaults to the field's `<Field id>` from `fieldId`).
 */
export function useFormErrors<K extends string>() {
  const [errors, setErrors] = useState<Partial<Record<K, string>>>({});
  const prefix = useId();
  const fieldId = useCallback((key: K) => `${prefix}-${key}`, [prefix]);
  const errorsRef = useRef(errors);
  errorsRef.current = errors;

  const check = useCallback(
    (rules: Record<K, Rule>): boolean => {
      const result = collectErrors(rules);
      flushSync(() => setErrors(result.errors));
      if (result.first) document.getElementById(fieldId(result.first))?.focus();
      return !result.first;
    },
    [fieldId],
  );

  /** Clears one field's message once it is edited. */
  const clear = useCallback((key: K) => {
    if (errorsRef.current[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  }, []);

  const reset = useCallback(() => setErrors({}), []);

  return { errors, check, clear, reset, fieldId };
}

/** An inline form's onKeyDown: Esc cancels it (unless something inside, like an open date grid, took the Esc). */
export const escapeTo = (cancel: () => void) => (e: KeyboardEvent<HTMLElement>) => {
  if (e.key === "Escape" && !e.defaultPrevented) {
    e.preventDefault();
    cancel();
  }
};
