import type { ReactNode } from "react";
import { Field } from "../ui/fields";

/** One password box; `kind` tells a password manager whether to fill it in or suggest a new one. */
export function PasswordField(props: {
  label: string;
  kind: "current-password" | "new-password";
  id: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: ReactNode;
}) {
  return (
    <Field label={props.label} hint={props.hint} id={props.id} error={props.error}>
      {(a11y) => (
        <input {...a11y} type="password" autoComplete={props.kind} value={props.value} onChange={(e) => props.onChange(e.target.value)} />
      )}
    </Field>
  );
}
