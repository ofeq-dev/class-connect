import { useMutation, useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api, ok } from "../api";
import { Time } from "../Time";
import { useConfirm } from "../ui/confirm";
import { Actions } from "../ui/Dialog";
import { ErrorMessage, useFormErrors } from "../ui/fields";
import { Plate } from "../ui/marks";
import { Page } from "../ui/Page";
import { AccountMenu } from "./menus";
import { PasswordField } from "./PasswordFields";
import { useLecturer } from "./queries";

/** The signed-in Lecturer's own account: their password, their devices, and what the admin did in their Courses. */
export function AccountPage() {
  const me = useLecturer().data;
  return (
    <Page title={["Your account"]}>
      <header className="top">
        <div className="top-stack">
          <Link className="crumb" to="/lecturer">← Your Courses</Link>
          <h1 className="title">Your account</h1>
        </div>
        <AccountMenu />
      </header>
      <div className="settings">
        <PasswordSection admin={!!me?.admin} />
        <DevicesSection />
        {me && !me.admin && <VisitsSection />}
      </div>
    </Page>
  );
}

function PasswordSection({ admin }: { admin: boolean }) {
  const blank = { current: "", next: "", again: "" };
  const [form, setForm] = useState(blank);
  const { errors, check, clear, fieldId } = useFormErrors<keyof typeof blank>();
  const save = useMutation({
    mutationFn: async () => ok(await api.api.account.password.$post({ json: { current: form.current, next: form.next } })),
    onSuccess: () => setForm(blank),
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    const valid = check({
      current: !form.current && "Enter the password you have now.",
      next: !form.next && "Choose a new password.",
      again: form.again !== form.next && "The two passwords are different.",
    });
    if (valid) save.mutate();
  }
  const set = (key: keyof typeof blank) => (value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    clear(key);
    save.reset();
  };
  return (
    <section className="rack" aria-labelledby="password-h">
      <Plate title={<span id="password-h">Password</span>} />
      <form className="pad stack-form" noValidate onSubmit={submit}>
        <PasswordField label="Password now" kind="current-password" id={fieldId("current")} value={form.current} onChange={set("current")} error={errors.current} />
        <PasswordField
          label="New password"
          kind="new-password"
          id={fieldId("next")}
          value={form.next}
          onChange={set("next")}
          error={errors.next}
          hint={`At least ${admin ? "14 characters, because you can open everyone’s Courses" : "10 characters"}. Your other devices are signed out.`}
        />
        <PasswordField label="The new password again" kind="new-password" id={fieldId("again")} value={form.again} onChange={set("again")} error={errors.again} />
        {save.error && <p role="alert"><ErrorMessage>{save.error.message}</ErrorMessage></p>}
        <Actions>
          <span className="meta" role="status">{save.isSuccess ? "Password changed." : ""}</span>
          <button className="btn primary" type="submit" disabled={save.isPending}>Change password</button>
        </Actions>
      </form>
    </section>
  );
}

function DevicesSection() {
  const confirm = useConfirm();
  const signOut = useMutation({
    mutationFn: async () => ok(await api.api.account["sign-out-everywhere"].$post()),
  });
  return (
    <section className="rack" aria-labelledby="devices-h">
      <Plate title={<span id="devices-h">Other devices</span>} />
      <div className="pad stack">
        <p>If you signed in on a computer that others use, sign it out from here. This one stays signed in.</p>
        <Actions start>
          <button
            type="button"
            className="btn"
            disabled={signOut.isPending}
            onClick={async () => {
              const yes = await confirm({
                title: "Sign out your other devices?",
                body: "Each one asks for your password again.",
                action: "Sign out others",
              });
              if (yes) signOut.mutate();
            }}
          >
            Sign out other devices
          </button>
          <span className="meta" role="status">{signOut.isSuccess ? "Signed out." : ""}</span>
        </Actions>
        {signOut.error && <p className="error" role="alert">{signOut.error.message}</p>}
      </div>
    </section>
  );
}

function VisitsSection() {
  const visits = useQuery({
    queryKey: ["admin-visits"],
    queryFn: async () => ok(await api.api.account.visits.$get()),
  });
  return (
    <section className="rack" aria-labelledby="visits-h" aria-busy={visits.isPending || undefined}>
      <Plate title={<span id="visits-h">When the admin stepped in</span>} />
      <div className="pad stack">
        <p className="hint">The admin can open your Courses for an hour at a time to help you. Everything they change is listed here.</p>
        {visits.error && <p className="error" role="alert">{visits.error.message}</p>}
        {visits.data?.length === 0 && <p className="empty">They haven’t yet.</p>}
        {visits.data?.map((v) => (
          <div key={v.startedAt}>
            <h3 className="num"><Time at={v.startedAt} format="instant" /></h3>
            {v.changes.length === 0 ? (
              <p className="meta">Looked, and changed nothing.</p>
            ) : (
              <ul>
                {v.changes.map((c, i) => (
                  <li key={i}>
                    <Time at={c.at} /> {c.what}
                    {c.course && <span className="meta" dir="auto"> · {c.course}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
