import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api, ok } from "../api";
import { Time } from "../Time";
import { useLecturer } from "./queries";

/**
 * A full page load, so that nothing cached from one Lecturer's Courses is shown for another's.
 */
export const reloadTo = (path: string) => window.location.assign(path);

/**
 * Above every Lecturer screen: whose Courses the admin has stepped in to, with the way out; or, the
 * first time a Lecturer signs in, that the admin can do that.
 */
export function VisitBar() {
  const me = useLecturer().data;
  const client = useQueryClient();
  const leave = useMutation({
    mutationFn: async () => ok(await api.api.account["step-out"].$post()),
    onSuccess: () => reloadTo("/lecturer/lecturers"),
  });
  const told = useMutation({
    mutationFn: async () => ok(await api.api.account.told.$post()),
    onSuccess: () => client.invalidateQueries({ queryKey: ["lecturer", "me"] }),
  });
  const endsAt = me?.visiting?.endsAt;
  useEffect(() => {
    if (!endsAt) return;
    const timer = setTimeout(() => reloadTo("/lecturer/lecturers"), Math.max(0, Date.parse(endsAt) - Date.now()) + 1000);
    return () => clearTimeout(timer);
  }, [endsAt]);

  if (me?.visiting) {
    return (
      <section className="visit-bar" aria-label="Stepped in">
        <p>
          You’re in <b dir="auto">{me.visiting.name}</b>’s Courses until <Time at={me.visiting.endsAt} />. They can see what you change.
          {leave.error && <span role="alert"> {leave.error.message}</span>}
        </p>
        <button type="button" className="btn" disabled={leave.isPending} onClick={() => leave.mutate()}>Step out</button>
      </section>
    );
  }
  if (me?.untold) {
    return (
      <section className="visit-bar" aria-label="About your account">
        <p>
          The admin who runs Class Connect can open your Courses to help you. Each time they do, it’s listed in Your account
          with what they changed.
        </p>
        <button type="button" className="btn" disabled={told.isPending} onClick={() => told.mutate()}>Got it</button>
      </section>
    );
  }
  return null;
}
