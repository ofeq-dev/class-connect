import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api, ok } from "../api";
import { usePageTitle } from "../ui/Page";

export function SignInPage() {
  const client = useQueryClient();
  const [idNumber, setIdNumber] = useState("");
  const [password, setPassword] = useState("");
  const signIn = useMutation({
    mutationFn: async () => ok(await api.api.lecturer.session.$post({ json: { idNumber, password } })),
    onSuccess: () => client.invalidateQueries({ queryKey: ["lecturer", "me"] }),
  });

  usePageTitle("Lecturer sign-in");

  function submit(e: FormEvent) {
    e.preventDefault();
    signIn.mutate();
  }

  return (
    <main className="signin">
      <form className="sec" noValidate onSubmit={submit}>
        <div className="sec-head">
          <h1>Lecturer sign-in</h1>
        </div>
        <label className="field">
          <span>Lecturer ID</span>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="username"
            autoFocus
            value={idNumber}
            onChange={(e) => setIdNumber(e.target.value)}
          />
        </label>
        <label className="field">
          <span>Password</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {signIn.error && <p className="error">{signIn.error.message}</p>}
        <div className="row">
          <button className="btn primary" type="submit" disabled={!password || signIn.isPending}>
            Sign in
          </button>
          <a className="link" href="/">Back</a>
        </div>
      </form>
    </main>
  );
}
