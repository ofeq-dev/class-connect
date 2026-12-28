import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { Actions } from "../ui/Dialog";
import { Plate } from "../ui/marks";
import { ErrorPage, Page } from "../ui/Page";
import { api, ok } from "../api";
import { useConfirm } from "../ui/confirm";
import { HomeworkOnlyField } from "./HomeworkOnlyField";
import { plural } from "./course-page";
import { useCourse, useCourseLive, useRoster } from "./queries";
import { ErrorMessage, Field, useFormErrors } from "../ui/fields";
import { useProjectorLink } from "./projectorWindow";
import { AccountMenu, CourseMenu } from "./menus";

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
  const [homeworkOnly, setHomeworkOnly] = useState(false);
  const [saved, setSaved] = useState(false);
  const confirm = useConfirm();
  const roster = useRoster(courseId);
  const claimed = roster.data?.filter((e) => e.claimed).length ?? 0;

  useEffect(() => {
    if (!course.data) return;
    setName(course.data.name);
    setLanguages(course.data.translationLanguages);
    setHomeworkOnly(course.data.homeworkOnly);
  }, [course.data]);

  const save = useMutation({
    mutationFn: async () =>
      ok(
        await api.api.lecturer.courses[":courseId"].$patch({
          param: { courseId },
          json: { name, translationLanguages: languages, homeworkOnly },
        }),
      ),
    onSuccess: () => {
      setSaved(true);
      void client.invalidateQueries({ queryKey: ["courses"] });
      return client.invalidateQueries({ queryKey: ["course", Number(courseId)] });
    },
  });

  const { errors, check, clear, fieldId } = useFormErrors<"name">();
  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaved(false);
    if (!check({ name: !name.trim() && "Enter the Course’s name." })) return;
    const turnsOffPhones = homeworkOnly && !course.data?.homeworkOnly && claimed > 0;
    if (
      turnsOffPhones &&
      !(await confirm({
        title: "Turn on Homework only?",
        body: `${plural(claimed, "Student has", "Students have")} claimed a phone. Their phones stop working with this Course until you turn this off again. Nothing is deleted.`,
        action: "Turn on",
        tone: "primary",
      }))
    ) {
      return;
    }
    save.mutate();
  }

  if (course.error) return <ErrorPage error={course.error} backTo="/lecturer" backLabel="Your Courses" />;
  return (
    <Page title={["Course settings", course.data?.name]}>
      <header className="top">
        <div className="top-stack">
          <Link className="crumb" to={`/lecturer/courses/${courseId}`}>← {course.data?.name ?? "Course"}</Link>
          <h1 className="title">Course settings</h1>
        </div>
        <CourseMenu courseId={courseId} />
        <AccountMenu />
      </header>
      <div className="settings">
      <section className="rack" aria-labelledby="course-h">
        <Plate title={<span id="course-h">Course</span>} />
        <form className="pad stack-form" noValidate onSubmit={submit}>
          <Field label="Course name" id={fieldId("name")} error={errors.name}>
            {(a11y) => (
              <input
                {...a11y}
                type="text"
                dir="auto"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setSaved(false);
                  clear("name");
                }}
              />
            )}
          </Field>
          <HomeworkOnlyField
            checked={homeworkOnly}
            onChange={(on) => {
              setHomeworkOnly(on);
              setSaved(false);
            }}
          />
          {!homeworkOnly && <fieldset className="field checks" aria-describedby="languages-hint">
            <legend>Translations of Session summaries</legend>
            <small className="hint" id="languages-hint">Each shared Session summary is translated into the languages ticked here.</small>
            {/* Any other code set earlier stays listed, so it can be unticked. */}
            {[...LANGUAGES, ...languages.filter((c) => !LANGUAGES.some((l) => l.code === c)).map((code) => ({ code, name: code }))].map(
              (l) => (
                <label key={l.code} className="check-row">
                  <input
                    type="checkbox"
                    checked={languages.includes(l.code)}
                    onChange={(e) => {
                      setSaved(false);
                      setLanguages(e.target.checked ? [...languages, l.code] : languages.filter((c) => c !== l.code));
                    }}
                  />
                  <span dir="auto">{l.name}</span>
                </label>
              ),
            )}
          </fieldset>}
          {save.error && (
            <p role="alert">
              <ErrorMessage>{save.error.message}</ErrorMessage>
            </p>
          )}
          <Actions>
            <span className="meta" role="status">{saved ? "Saved." : ""}</span>
            <button className="btn primary" type="submit" disabled={save.isPending}>Save settings</button>
          </Actions>
        </form>
      </section>
      {course.data && !course.data.homeworkOnly && <ProjectorSettings courseId={courseId} />}
      </div>
    </Page>
  );
}

/**
 * The Course's projector link. Opening it on any browser shows the projector screen with no
 * sign-in, so a classroom PC can keep it open all term. New link replaces it; the old one stops.
 */
function ProjectorSettings({ courseId }: { courseId: string }) {
  const { projector, url, copied, copy, renew, makeNew } = useProjectorLink(courseId);
  return (
    <section className="rack" aria-labelledby="projector-h">
      <Plate title={<span id="projector-h">Projector</span>} />
      <div className="pad stack">
        <p>
          Start Session opens the projector screen on this laptop. To run it on a classroom PC instead, open this link in
          that PC’s browser once and leave it there: it needs no sign-in and follows each Session by itself.
        </p>
        <p className="meta">Anyone with the link sees what the projector shows. If it gets shared, make a new one.</p>
        {projector.error && <p className="error" role="alert">{projector.error.message}</p>}
        {projector.data && (
          <>
            <input className="linkbox" type="text" readOnly value={url} aria-label="Projector link" onFocus={(e) => e.target.select()} />
            <Actions start>
              <button type="button" className="btn primary" onClick={() => void copy()}>
                {copied ? "Copied" : "Copy link"}
              </button>
              <button type="button" className="btn" disabled={renew.isPending} onClick={makeNew}>
                {renew.isPending ? "Making…" : "New link"}
              </button>
              <span role="status" className="vh">{copied ? "Projector link copied." : ""}</span>
            </Actions>
          </>
        )}
        {renew.error && <p className="error" role="alert">{renew.error.message}</p>}
      </div>
    </section>
  );
}
