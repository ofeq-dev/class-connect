import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { api, ok } from "../api";
import { useLiveEvents } from "../live";
import { Actions, Dialog } from "../ui/Dialog";
import { ErrorMessage, Field, useFormErrors } from "../ui/fields";
import { Facts } from "../ui/marks";
import { Page } from "../ui/Page";
import { courseFacts } from "./course-page";
import { HomeworkOnlyField } from "./HomeworkOnlyField";
import { AccountMenu } from "./menus";

export function CoursesPage() {
  useLiveEvents("/api/lecturer/events");
  const courses = useQuery({
    queryKey: ["courses"],
    queryFn: async () => ok(await api.api.lecturer.courses.$get()),
  });
  const [adding, setAdding] = useState(false);
  const today = localToday();

  return (
    <Page title={["Your Courses"]}>
      <header className="top">
        <span className="brand">Class Connect</span>
        <AccountMenu />
      </header>

      <section className="rack" aria-labelledby="courses-h">
        <div className="plate">
          <h1 id="courses-h">Your Courses</h1>
          <button className="btn inv" onClick={() => setAdding(true)}>
            + New Course
          </button>
        </div>
        <div className="pad">
          {courses.error && <p className="error" role="alert">{courses.error.message}</p>}
          {courses.data?.length === 0 && (
            <p className="empty">No Courses yet. Create one, then add its Students.</p>
          )}
          <ul className="course-cards" aria-busy={courses.isPending || undefined}>
            {courses.data?.map((course) => (
              <li key={course.id}>
                <Link className="course-card" to={`/lecturer/courses/${course.id}`}>
                  <h2>{course.name}</h2>
                  <p className="facts dots num">
                    <Facts items={courseFacts(course, today)} />
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>
      <NewCourseDialog open={adding} onClose={() => setAdding(false)} />
    </Page>
  );
}

/** Today's date (YYYY-MM-DD) on this device's clock, to say "today" on a card. */
function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** + New Course: a name, then straight to the new Course's page. */
function NewCourseDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [homeworkOnly, setHomeworkOnly] = useState(false);
  const { errors, check, clear, reset, fieldId } = useFormErrors<"name">();
  const create = useMutation({
    mutationFn: async () => ok(await api.api.lecturer.courses.$post({ json: { name, homeworkOnly } })),
    onSuccess: async (course) => {
      await client.invalidateQueries({ queryKey: ["courses"] });
      close();
      void navigate(`/lecturer/courses/${course.id}`);
    },
  });

  function close() {
    setName("");
    setHomeworkOnly(false);
    reset();
    create.reset();
    onClose();
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (check({ name: !name.trim() && "Enter the Course’s name." })) create.mutate();
  }

  return (
    <Dialog open={open} onClose={close} title="New Course">
      <form className="stack-form" noValidate onSubmit={submit}>
        <Field label="Course name" hint="For example Statistics for Psychology, or English 7B." id={fieldId("name")} error={errors.name}>
          {(a11y) => (
            <input
              {...a11y}
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                clear("name");
              }}
            />
          )}
        </Field>
        <HomeworkOnlyField checked={homeworkOnly} onChange={setHomeworkOnly} />
        {create.error && (
          <p role="alert">
            <ErrorMessage>{create.error.message}</ErrorMessage>
          </p>
        )}
        <Actions>
          <button className="btn" type="button" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" type="submit" disabled={create.isPending}>
            Create Course
          </button>
        </Actions>
      </form>
    </Dialog>
  );
}
