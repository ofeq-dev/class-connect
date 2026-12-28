import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api, ApiError, ok } from "../api";
import { Time } from "../Time";
import { useConfirm } from "../ui/confirm";
import { Actions, Dialog } from "../ui/Dialog";
import { ErrorMessage, Field, useFormErrors } from "../ui/fields";
import { Tag } from "../ui/marks";
import { ErrorPage, NotFound, Page } from "../ui/Page";
import { plural } from "./course-page";
import { AccountMenu } from "./menus";
import { reloadTo } from "./VisitBar";

const KEY = ["lecturers"];
const routes = api.api.account.lecturers;
const useLecturers = () => useQuery({ queryKey: KEY, queryFn: async () => ok(await routes.$get()) });
type Lecturer = NonNullable<ReturnType<typeof useLecturers>["data"]>["lecturers"][number];

/** The link to send, with its Lecturer's name. Shown once: the server keeps no copy. */
type FreshLink = { name: string; url: string };
const linkUrl = (token: string) => `${window.location.origin}/lecturer/set-password#${token}`;

/** The admin's page: every Lecturer, with their Courses and AI requests, and what the admin can do for them. */
export function LecturersPage() {
  const lecturers = useLecturers();
  const [adding, setAdding] = useState(false);
  const [link, setLink] = useState<FreshLink | null>(null);
  const data = lecturers.data;
  if (lecturers.error instanceof ApiError && lecturers.error.status === 404) return <NotFound backTo="/lecturer" backLabel="Your Courses" />;
  if (lecturers.error) return <ErrorPage error={lecturers.error} backTo="/lecturer" backLabel="Your Courses" />;
  return (
    <Page title={["Lecturers"]}>
      <header className="top">
        <div className="top-stack">
          <Link className="crumb" to="/lecturer">← Your Courses</Link>
          <h1 className="title">Lecturers</h1>
          {data && (
            <p className="meta num">
              AI requests today: {data.aiToday} of {data.aiLimit.toLocaleString("en-GB")}, shared by everyone
            </p>
          )}
        </div>
        <button type="button" className="btn primary" onClick={() => setAdding(true)}>Add Lecturer</button>
        <AccountMenu />
      </header>
      <ul className="lecturers" aria-busy={lecturers.isPending || undefined}>
        {data?.lecturers.map((l) => <LecturerCard key={l.lecturerId} lecturer={l} onLink={setLink} />)}
      </ul>
      <Dialog open={adding} onClose={() => setAdding(false)} title="Add Lecturer">
        {adding && (
          <AddForm
            onClose={() => setAdding(false)}
            onAdded={(l) => {
              setAdding(false);
              setLink(l);
            }}
          />
        )}
      </Dialog>
      <Dialog open={link !== null} onClose={() => setLink(null)} title={`Link for ${link?.name ?? ""}`}>
        {link && <LinkBox link={link} onClose={() => setLink(null)} />}
      </Dialog>
    </Page>
  );
}

function LecturerCard({ lecturer: l, onLink }: { lecturer: Lecturer; onLink: (link: FreshLink) => void }) {
  const confirm = useConfirm();
  const client = useQueryClient();
  const param = { lecturerId: String(l.lecturerId) };
  const settle = (data: Awaited<ReturnType<typeof pause>>) => client.setQueryData(KEY, data);
  const pause = async (on: boolean) => ok(await (on ? routes[":lecturerId"].pause : routes[":lecturerId"].resume).$post({ param }));
  const setPaused = useMutation({ mutationFn: pause, onSuccess: settle });
  const remove = useMutation({ mutationFn: async () => ok(await routes[":lecturerId"].$delete({ param })), onSuccess: settle });
  const newLink = useMutation({
    mutationFn: async () => ok(await routes[":lecturerId"].link.$post({ param })),
    onSuccess: ({ token }) => {
      onLink({ name: l.name, url: linkUrl(token) });
      return client.invalidateQueries({ queryKey: KEY });
    },
  });
  const stepIn = useMutation({
    mutationFn: async () => ok(await routes[":lecturerId"]["step-in"].$post({ param })),
    onSuccess: () => reloadTo("/lecturer"),
  });
  const error = [setPaused, remove, newLink, stepIn].find((m) => m.error)?.error;
  const students = l.courses.reduce((sum, c) => sum + c.students, 0);

  return (
    <li className="lecturer-card">
      <div className="row">
        <h2 dir="auto">{l.name}</h2>
        {l.admin && <Tag>Admin</Tag>}
        {l.state === "invited" && <Tag todo>No password yet</Tag>}
        {l.state === "paused" && <Tag>Paused</Tag>}
      </div>
      <p className="meta num">
        Lecturer ID {l.idNumber} ·{" "}
        {l.lastSignInAt ? <>signed in <Time at={l.lastSignInAt} format="instant" /></> : "never signed in"} ·{" "}
        {plural(l.aiToday, "AI request")} today
        {l.linkExpiresAt && <> · link works until <Time at={l.linkExpiresAt} format="instant" /></>}
      </p>
      {l.courses.length === 0 ? (
        <p className="empty">No Courses yet.</p>
      ) : (
        <ul className="num">
          {l.courses.map((c) => <li key={c.id}><span dir="auto">{c.name}</span>, {plural(c.students, "Student")}</li>)}
        </ul>
      )}
      {!l.admin && (
        <Actions start>
          <button type="button" className="btn primary" disabled={stepIn.isPending} onClick={() => stepIn.mutate()}>
            Step in<span className="vh"> to {l.name}’s Courses</span>
          </button>
          <button type="button" className="btn" disabled={newLink.isPending} onClick={() => newLink.mutate()}>
            New link<span className="vh"> for {l.name}</span>
          </button>
          <button
            type="button"
            className="btn"
            disabled={setPaused.isPending}
            onClick={async () => {
              const on = l.state !== "paused";
              const yes =
                !on ||
                (await confirm({
                  title: `Pause ${l.name}?`,
                  body: "They’re signed out and can’t sign in until you unpause them. Nothing is deleted, and their Students’ phones keep working.",
                  action: "Pause Lecturer",
                }));
              if (yes) setPaused.mutate(on);
            }}
          >
            {l.state === "paused" ? "Unpause" : "Pause"}<span className="vh"> {l.name}</span>
          </button>
          <button
            type="button"
            className="btn del"
            disabled={remove.isPending}
            onClick={async () => {
              const yes = await confirm({
                title: `Delete ${l.name}?`,
                body: `This deletes ${plural(l.courses.length, "Course")} with ${plural(students, "Student")}, and every Session, Comment, Poll, Submission and Review in them. This can’t be undone. To stop them signing in but keep their work, pause them instead.`,
                action: "Delete everything",
              });
              if (yes) remove.mutate();
            }}
          >
            Delete<span className="vh"> {l.name}</span>
          </button>
        </Actions>
      )}
      {error && <p className="error" role="alert">{error.message}</p>}
    </li>
  );
}

function AddForm({ onClose, onAdded }: { onClose: () => void; onAdded: (link: FreshLink) => void }) {
  const client = useQueryClient();
  const [form, setForm] = useState({ name: "", idNumber: "" });
  const { errors, check, clear, fieldId } = useFormErrors<"name" | "idNumber">();
  const add = useMutation({
    mutationFn: async () => ok(await routes.$post({ json: form })),
    onSuccess: async ({ token }) => {
      await client.invalidateQueries({ queryKey: KEY });
      onAdded({ name: form.name.trim(), url: linkUrl(token) });
    },
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    const valid = check({
      name: !form.name.trim() && "Enter the Lecturer’s name.",
      idNumber: !form.idNumber.trim() && "Choose a Lecturer ID for them.",
    });
    if (valid) add.mutate();
  }
  const set = (key: "name" | "idNumber") => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    clear(key);
  };
  return (
    <form className="stack-form" noValidate onSubmit={submit}>
      <Field label="Name" id={fieldId("name")} error={errors.name}>
        {(a11y) => <input {...a11y} type="text" dir="auto" autoComplete="off" value={form.name} onChange={set("name")} />}
      </Field>
      <Field label="Lecturer ID" hint="They sign in with it. Any number or word nobody else has; not a national ID." id={fieldId("idNumber")} error={errors.idNumber}>
        {(a11y) => <input {...a11y} type="text" autoComplete="off" value={form.idNumber} onChange={set("idNumber")} />}
      </Field>
      {add.error && <p role="alert"><ErrorMessage>{add.error.message}</ErrorMessage></p>}
      <Actions>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn primary" disabled={add.isPending}>Add and get their link</button>
      </Actions>
    </form>
  );
}

function LinkBox({ link, onClose }: { link: FreshLink; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="stack-form">
      <p>
        Send this to <b dir="auto">{link.name}</b> and nobody else: whoever opens it first sets the password. It works once, for 7
        days. You can’t see it again, but you can make a new one.
      </p>
      <input className="linkbox" type="text" readOnly value={link.url} aria-label="One-time link" onFocus={(e) => e.target.select()} />
      <Actions>
        <span role="status" className="meta">{copied ? "Copied." : ""}</span>
        <button type="button" className="btn" onClick={onClose}>Done</button>
        <button type="button" className="btn primary" onClick={() => void navigator.clipboard.writeText(link.url).then(() => setCopied(true))}>
          Copy link
        </button>
      </Actions>
    </div>
  );
}
