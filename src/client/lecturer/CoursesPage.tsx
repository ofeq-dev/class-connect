import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { escapeTo } from "../ui/fields";
import { Page } from "../ui/Page";
import { api, ok } from "../api";
import { useLiveEvents } from "../live";
import { SignedInAs } from "./SignedInAs";

export function CoursesPage() {
  useLiveEvents("/api/lecturer/events");
  const client = useQueryClient();
  const courses = useQuery({
    queryKey: ["courses"],
    queryFn: async () => ok(await api.api.lecturer.courses.$get()),
  });

  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: async () => ok(await api.api.lecturer.courses.$post({ json: { name } })),
    onSuccess: () => {
      setName("");
      setAdding(false);
      return client.invalidateQueries({ queryKey: ["courses"] });
    },
  });
  const signOut = useMutation({
    mutationFn: async () => ok(await api.api.lecturer.session.$delete()),
    onSuccess: () => client.invalidateQueries({ queryKey: ["lecturer", "me"] }),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate();
  }

  return (
    <Page title={["Your Courses"]}>
      <header className="top">
        <span className="title">Class Connect</span>
        <SignedInAs />
        <button className="link" onClick={() => signOut.mutate()}>
          Sign out
        </button>
      </header>

      <section className="sec">
        <div className="sec-head">
          <h1>Your Courses</h1>
          {!adding && (
            <button className="btn" onClick={() => setAdding(true)}>
              + New Course
            </button>
          )}
        </div>

        {adding && (
          <form className="row" noValidate onSubmit={submit} onKeyDown={escapeTo(() => setAdding(false))}>
            <input
              type="text"
              aria-label="Course name"
              placeholder="Course name"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <button className="btn" type="button" onClick={() => setAdding(false)}>
              Cancel
            </button>
            <button className="btn primary" type="submit" disabled={!name.trim() || create.isPending}>
              Create
            </button>
            {create.error && <p className="error">{create.error.message}</p>}
          </form>
        )}

        {courses.data?.length === 0 && !adding && (
          <p className="empty">No Courses yet. Create one to import its Roster and add Sessions.</p>
        )}
        <div className="cards">
          {courses.data?.map((course) => (
            <Link className="card" key={course.id} to={`/lecturer/courses/${course.id}`}>
              <h3>{course.name}</h3>
              <span className="muted small">Open the Course desk</span>
            </Link>
          ))}
        </div>
      </section>
    </Page>
  );
}
