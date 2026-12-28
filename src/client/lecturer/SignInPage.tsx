import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api, ok } from "../api";
import { Actions } from "../ui/Dialog";
import { ErrorMessage, Field, useFormErrors } from "../ui/fields";
import { Page } from "../ui/Page";

/**
 * The Lecturer sign-in (the Student welcome page links here). Sign in stays enabled; a
 * missing field is reported under it on submit, and a refused sign-in under the form.
 */
export function SignInPage() {
  const client = useQueryClient();
  const [idNumber, setIdNumber] = useState("");
  const [password, setPassword] = useState("");
  const signIn = useMutation({
    mutationFn: async () => ok(await api.api.lecturer.session.$post({ json: { idNumber, password } })),
    onSuccess: () => client.invalidateQueries({ queryKey: ["lecturer", "me"] }),
  });
  const { errors, check, clear, fieldId } = useFormErrors<"idNumber" | "password">();

  function submit(e: FormEvent) {
    e.preventDefault();
    const valid = check({
      idNumber: !idNumber.trim() && "Enter your Lecturer ID.",
      password: !password && "Enter your password.",
    });
    if (valid) signIn.mutate();
  }

  return (
    <Page title={["Lecturer sign-in"]} className="narrow signin">
      <form className="rack" noValidate onSubmit={submit}>
        <div className="plate">
          <h1>Lecturer sign-in</h1>
        </div>
        <div className="pad stack-form">
          <Field label="Lecturer ID" id={fieldId("idNumber")} error={errors.idNumber}>
            {(a11y) => (
              <input
                {...a11y}
                type="text"
                inputMode="numeric"
                autoComplete="username"
                autoFocus
                value={idNumber}
                onChange={(e) => {
                  setIdNumber(e.target.value);
                  clear("idNumber");
                }}
              />
            )}
          </Field>
          <Field label="Password" id={fieldId("password")} error={errors.password}>
            {(a11y) => (
              <input
                {...a11y}
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  clear("password");
                }}
              />
            )}
          </Field>
          {signIn.error && (
            <p role="alert">
              <ErrorMessage>{signIn.error.message}</ErrorMessage>
            </p>
          )}
          <p className="hint">Forgot your password? Ask the admin for a new link.</p>
          <Actions>
            {/* A full page load: the Student welcome page is the other app. */}
            <a className="btn" href="/">
              Back
            </a>
            <button className="btn primary" type="submit" disabled={signIn.isPending}>
              Sign in
            </button>
          </Actions>
        </div>
      </form>
    </Page>
  );
}
