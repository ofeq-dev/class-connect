import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { groupTopics, TOPIC_GROUPS } from "../../shared/topics";
import { api, ok } from "../api";
import { useConfirm } from "../ui/confirm";
import { Actions, Dialog } from "../ui/Dialog";
import { ErrorMessage, Field, useFormErrors } from "../ui/fields";
import { DownIcon } from "../ui/icons";
import { Plate } from "../ui/marks";
import { ErrorPage, Page } from "../ui/Page";
import { EditIcon, TrashIcon } from "./icons";
import { AccountMenu, CourseMenu } from "./menus";
import { useCourse, useCourseLive, useSessions, useTopics } from "./queries";

type Topic = NonNullable<ReturnType<typeof useTopics>["data"]>[number];

/** The two Topic groups: Sessions (today, upcoming, Earlier folded), then General and the named Topics the Lecturer adds, renames and archives. */
export function TopicsPage() {
  const confirm = useConfirm();
  const { courseId = "" } = useParams();
  useCourseLive(courseId);
  const course = useCourse(courseId);
  const topics = useTopics(courseId, true);
  const sessions = useSessions(courseId);
  const client = useQueryClient();
  const [dialog, setDialog] = useState<{ topic?: Topic } | null>(null);
  const archive = useMutation({
    mutationFn: async (topicId: number) =>
      ok(await api.api.lecturer.courses[":courseId"].topics[":topicId"].archive.$post({ param: { courseId, topicId: String(topicId) } })),
    onSuccess: () => client.invalidateQueries({ queryKey: ["topics"] }),
  });
  if (course.error) return <ErrorPage error={course.error} backTo="/lecturer" backLabel="Your Courses" />;

  const all = topics.data ?? [];
  const groups = groupTopics(all, sessions.data?.today ?? "");
  const named = groups.other.filter((x) => x.kind === "named" && !x.archived);
  const archived = groups.other.filter((x) => x.archived);
  const general = groups.other.filter((x) => x.kind === "general");
  const current = [...groups.today, ...groups.upcoming];

  return (
    <Page title={["Topics", course.data?.name]}>
      <header className="top">
        <div className="top-stack">
          <Link className="crumb" to={`/lecturer/courses/${courseId}`}>← {course.data?.name ?? "Course"}</Link>
          <h1 className="title">Topics</h1>
        </div>
        <CourseMenu courseId={courseId} />
        <AccountMenu />
      </header>
      <p className="lede">Students choose a Topic for each Comment, and each Poll has one.</p>

      <div className="cols2" aria-busy={topics.isPending || sessions.isPending || undefined}>
        <section className="rack" aria-labelledby="t-sessions-h">
          <Plate title={<span id="t-sessions-h">{TOPIC_GROUPS.sessions}</span>} />
          <div className="pad stack">
            <p className="meta">Each Session is a Topic. Students can comment on upcoming ones too, for example on slides sent in advance.</p>
            {current.length + groups.earlier.length === 0 && <p className="empty">No Sessions yet.</p>}
            {current.length > 0 && (
              <ul className="rowlist topic-list" aria-label={`${TOPIC_GROUPS.sessions}: today and upcoming`}>
                {current.map((x) => <li key={x.id}><span className="num">{x.name}</span></li>)}
              </ul>
            )}
          </div>
          {groups.earlier.length > 0 && (
            <details className="past">
              <summary>
                <DownIcon />
                {TOPIC_GROUPS.earlier} <span className="num">{groups.earlier.length}</span>
              </summary>
              <div className="pad">
                <ul className="rowlist topic-list" aria-label={`${TOPIC_GROUPS.sessions}: ${TOPIC_GROUPS.earlier}`}>
                  {groups.earlier.map((x) => <li key={x.id}><span className="num">{x.name}</span></li>)}
                </ul>
              </div>
            </details>
          )}
        </section>

        <section className="rack" aria-labelledby="t-other-h">
          <Plate title={<span id="t-other-h">{TOPIC_GROUPS.other}</span>}>
            <button type="button" className="btn inv" onClick={() => setDialog({})}>New Topic</button>
          </Plate>
          <div className="pad stack">
            <p className="meta">General is always there. Add your own Topics, for example an assignment or an exam.</p>
            <ul className="rowlist topic-list" aria-label={TOPIC_GROUPS.other}>
              {general.map((x) => <li key={x.id}><span>{x.name}</span></li>)}
              {named.map((x) => (
                <li key={x.id}>
                  <span dir="auto">{x.name}</span>
                  <span className="tools">
                    <button className="icon-btn" aria-label={`Rename ${x.name}`} title="Rename" onClick={() => setDialog({ topic: x })}>
                      <EditIcon />
                    </button>
                    <button
                      className="icon-btn del"
                      aria-label={`Archive ${x.name}`}
                      title="Archive"
                      disabled={archive.isPending}
                      onClick={async () => {
                        const yes = await confirm({
                          title: `Archive “${x.name}”?`,
                          body: "Students won’t see it any more; its Comments are kept.",
                          action: "Archive Topic",
                        });
                        if (yes) archive.mutate(x.id);
                      }}
                    >
                      <TrashIcon />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
            {archive.error && <p className="error" role="alert">{archive.error.message}</p>}
          </div>
          {archived.length > 0 && (
            <details className="past">
              <summary>
                <DownIcon />
                Archived <span className="num">{archived.length}, hidden from Students, Comments kept</span>
              </summary>
              <div className="pad">
                <ul className="rowlist topic-list" aria-label="Archived Topics">
                  {archived.map((x) => <li key={x.id}><span dir="auto" className="muted">{x.name}</span></li>)}
                </ul>
              </div>
            </details>
          )}
        </section>
      </div>
      <TopicDialog courseId={courseId} open={dialog !== null} topic={dialog?.topic} onClose={() => setDialog(null)} />
    </Page>
  );
}

/** New Topic, or Rename one. */
function TopicDialog(props: { courseId: string; open: boolean; topic?: Topic; onClose: () => void }) {
  return (
    <Dialog open={props.open} onClose={props.onClose} title={props.topic ? `Rename “${props.topic.name}”` : "New Topic"}>
      {props.open && <TopicForm {...props} />}
    </Dialog>
  );
}

function TopicForm(props: { courseId: string; topic?: Topic; onClose: () => void }) {
  const client = useQueryClient();
  const [name, setName] = useState(props.topic?.name ?? "");
  const routes = api.api.lecturer.courses[":courseId"].topics;
  const save = useMutation({
    mutationFn: async () =>
      props.topic
        ? ok(await routes[":topicId"].$patch({ param: { courseId: props.courseId, topicId: String(props.topic.id) }, json: { name } }))
        : ok(await routes.$post({ param: { courseId: props.courseId }, json: { name } })),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["topics"] });
      props.onClose();
    },
  });
  const { errors, check, clear, fieldId } = useFormErrors<"name">();
  function submit(e: FormEvent) {
    e.preventDefault();
    if (check({ name: !name.trim() && "Enter the Topic’s name." })) save.mutate();
  }
  return (
    <form className="stack-form" noValidate onSubmit={submit}>
      <Field label="Name" id={fieldId("name")} error={errors.name} hint={props.topic ? undefined : "For example Assignment 2 or an exam."}>
        {(a11y) => (
          <input
            {...a11y}
            type="text"
            dir="auto"
            autoComplete="off"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              clear("name");
            }}
          />
        )}
      </Field>
      {save.error && (
        <p role="alert">
          <ErrorMessage>{save.error.message}</ErrorMessage>
        </p>
      )}
      <Actions>
        <button className="btn" type="button" onClick={props.onClose}>Cancel</button>
        <button className="btn primary" type="submit" disabled={save.isPending}>{props.topic ? "Rename Topic" : "Add Topic"}</button>
      </Actions>
    </form>
  );
}
