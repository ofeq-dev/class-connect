import { useMutation, useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api, ok } from "../api";
import { Actions } from "../ui/Dialog";
import { ErrorMessage, useFormErrors } from "../ui/fields";
import { Page } from "../ui/Page";
import { PasswordField } from "./PasswordFields";
import { reloadTo } from "./VisitBar";

/** Where a one-time link leads, /lecturer/set-password#<token>. The part after # is never sent in an address. */
export function SetPasswordPage() {
  const [token] = useState(() => window.location.hash.slice(1));
  const link = useQuery({
    queryKey: ["password-link", token],
    queryFn: async () => ok(await api.api.account.link.$post({ json: { token } })),
  });
  const [form, setForm] = useState({ password: "", again: "" });
  const { errors, check, clear, fieldId } = useFormErrors<"password" | "again">();
  const save = useMutation({
    mutationFn: async () => ok(await api.api.account.link.password.$post({ json: { token, password: form.password } })),
    onSuccess: () => reloadTo("/lecturer"),
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    const valid = check({
      password: !form.password && "Choose a password.",
      again: form.again !== form.password && "The two passwords are different.",
    });
    if (valid) save.mutate();
  }
  const set = (key: "password" | "again") => (value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    clear(key);
  };

  return (
    <Page title={["Set your password"]} className="narrow signin">
      <form className="rack" noValidate onSubmit={submit} aria-busy={link.isPending || undefined}>
        <div className="plate"><h1>Set your password</h1></div>
        <div className="pad stack-form">
          {link.error && (
            <>
              <p role="alert"><ErrorMessage>{link.error.message}</ErrorMessage></p>
              <p><a className="link" href="/lecturer">Lecturer sign-in</a></p>
            </>
          )}
          {link.data && (
            <>
              <p>
                Welcome, <b dir="auto">{link.data.name}</b>. You’ll sign in with your Lecturer ID,{" "}
                <b className="num">{link.data.idNumber}</b>, and this password.
              </p>
              {/* For password managers, which save the two together. */}
              <input className="vh" style={{ inlineSize: 1 }} type="text" autoComplete="username" value={link.data.idNumber} readOnly tabIndex={-1} aria-hidden="true" />
              <PasswordField label="New password" kind="new-password" id={fieldId("password")} value={form.password} onChange={set("password")} error={errors.password} hint="At least 10 characters. A few words together work well." />
              <PasswordField label="The same password again" kind="new-password" id={fieldId("again")} value={form.again} onChange={set("again")} error={errors.again} />
              {save.error && <p role="alert"><ErrorMessage>{save.error.message}</ErrorMessage></p>}
              <Actions>
                <button className="btn primary" type="submit" disabled={save.isPending}>Save and sign in</button>
              </Actions>
            </>
          )}
        </div>
      </form>
    </Page>
  );
}
