import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { Page } from "../ui/Page";
import { api, ok } from "../api";
import { useCourse, useCourseLive } from "./queries";
import { Field, useFormErrors } from "../ui/fields";

/** The translation languages offered for Session summaries. */
const LANGUAGES = [
  { code: "en", name: "English" },
  { code: "he", name: "Hebrew · עברית" },
  { code: "ar", name: "Arabic · العربية" },
  { code: "ru", name: "Russian · Русский" },
] as const;

export function CourseSettingsPage() {
  const { courseId = "" } = useParams();
  useCourseLive(courseId);
  const course = useCourse(courseId);
  const client = useQueryClient();
  const [name, setName] = useState("");
  const [languages, setLanguages] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!course.data) return;
    setName(course.data.name);
    setLanguages(course.data.translationLanguages);
  }, [course.data]);

  const save = useMutation({
    mutationFn: async () =>
      ok(
        await api.api.lecturer.courses[":courseId"].$patch({
          param: { courseId },
          json: { name, translationLanguages: languages },
        }),
      ),
    onSuccess: () => {
      setSaved(true);
      return client.invalidateQueries({ queryKey: ["course", Number(courseId)] });
    },
  });

  const { errors, check, clear, fieldId } = useFormErrors<"name">();
  function submit(e: FormEvent) {
    e.preventDefault();
    setSaved(false);
    if (check({ name: !name.trim() && "Enter the Course’s name." })) save.mutate();
  }

  return (
    <Page title={["Course settings", course.data?.name]}>
      <header className="top">
        <div className="top-stack">
          <Link className="crumb" to={`/lecturer/courses/${courseId}`}>← {course.data?.name ?? "Course"}</Link>
          <h1 className="title">Course settings</h1>
        </div>
      </header>
      <form className="sec" style={{ maxInlineSize: 560 }} noValidate onSubmit={submit}>
        <Field label="Course name" id={fieldId("name")} error={errors.name}>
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
        <fieldset className="field">
          <legend>Translation languages for Session summaries</legend>
          {/* Any other code set earlier stays listed, so it can be unticked. */}
          {[...LANGUAGES, ...languages.filter((c) => !LANGUAGES.some((l) => l.code === c)).map((code) => ({ code, name: code }))].map(
            (l) => (
              <label key={l.code} className="row">
                <input
                  type="checkbox"
                  checked={languages.includes(l.code)}
                  onChange={(e) =>
                    setLanguages(e.target.checked ? [...languages, l.code] : languages.filter((c) => c !== l.code))
                  }
                />
                <span dir="auto">{l.name}</span>
              </label>
            ),
          )}
        </fieldset>
        <p className="notice">Each published Session summary is translated into the languages ticked here.</p>
        {save.error && <p className="error">{save.error.message}</p>}
        <div className="row">
          <button className="btn primary" type="submit" disabled={save.isPending}>Save</button>
          {saved && <span className="muted" role="status">Saved.</span>}
        </div>
      </form>
    </Page>
  );
}
