import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { Page } from "../ui/Page";
import { api, ok } from "../api";
import { EditIcon, TrashIcon } from "./icons";
import { useCourse, useCourseLive, useSessions, useTopics } from "./queries";
import { groupTopics, TOPIC_GROUPS } from "../../shared/topics";
import { useConfirm } from "../ui/confirm";
import { escapeTo } from "../ui/fields";
import { AccountMenu, CourseMenu } from "./menus";

/** The two Topic groups: Sessions (today, upcoming, Earlier folded), then General and the named Topics the Lecturer adds, renames and archives. */
export function TopicsPage() {
  const { courseId = "" } = useParams();
  useCourseLive(courseId);
  const course = useCourse(courseId);
  const topics = useTopics(courseId, true);
  const sessions = useSessions(courseId);
  const client = useQueryClient();
  const routes = api.api.lecturer.courses[":courseId"].topics;
  const refresh = () => client.invalidateQueries({ queryKey: ["topics"] });

  const [name, setName] = useState("");
  const [showEarlier, setShowEarlier] = useState(false);
  const add = useMutation({
    mutationFn: async () => ok(await routes.$post({ param: { courseId }, json: { name } })),
    onSuccess: () => {
      setName("");
      return refresh();
    },
  });
  const archive = useMutation({
    mutationFn: async (topicId: number) =>
      ok(await routes[":topicId"].archive.$post({ param: { courseId, topicId: String(topicId) } })),
    onSuccess: refresh,
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    add.mutate();
  }

  const all = topics.data ?? [];
  const groups = groupTopics(all, sessions.data?.today ?? "");
  const named = groups.other.filter((x) => x.kind === "named" && !x.archived);
  const archived = groups.other.filter((x) => x.archived);
  const general = groups.other.filter((x) => x.kind === "general");
  const sessionRow = (x: (typeof all)[number]) => <li key={x.id}>{x.name}</li>;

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
      <section className="sec" data-s="att">
        <div className="sec-head"><h2><span className="hl">{TOPIC_GROUPS.sessions}</span></h2></div>
        <p className="muted small">Each Session is a Topic. Students can comment on upcoming ones too, for example on slides sent in advance.</p>
        {groups.today.length + groups.upcoming.length + groups.earlier.length === 0 && <p className="empty">No Sessions yet.</p>}
        {groups.today.length + groups.upcoming.length > 0 && (
          <ul className="list" aria-label={`${TOPIC_GROUPS.sessions}: today and upcoming`}>
            {[...groups.today, ...groups.upcoming].map(sessionRow)}
          </ul>
        )}
        {groups.earlier.length > 0 && (
          <>
            <button className="more" aria-expanded={showEarlier} onClick={() => setShowEarlier(!showEarlier)}>
              {showEarlier ? "▾" : "▸"} {TOPIC_GROUPS.earlier} ({groups.earlier.length})
            </button>
            {showEarlier && (
              <ul className="list" aria-label={`${TOPIC_GROUPS.sessions}: ${TOPIC_GROUPS.earlier}`}>{groups.earlier.map(sessionRow)}</ul>
            )}
          </>
        )}
      </section>
      <section className="sec" data-s="cm">
        <div className="sec-head"><h2><span className="hl">{TOPIC_GROUPS.other}</span></h2></div>
        <p className="muted small">General is always there. Add your own Topics, for example an assignment or an exam.</p>
        <ul className="list" aria-label={TOPIC_GROUPS.other}>
          {general.map((x) => <li key={x.id}>{x.name}</li>)}
          {named.map((x) => (
            <NamedTopic key={x.id} courseId={courseId} topic={x} onArchive={() => archive.mutate(x.id)} />
          ))}
        </ul>
        <form className="form-row" noValidate onSubmit={submit}>
          <label className="field">
            <span>New Topic</span>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Assignment 2" />
          </label>
          <button className="btn primary" type="submit" disabled={add.isPending || !name.trim()}>Add</button>
        </form>
        {add.error && <p className="error">{add.error.message}</p>}
        {archive.error && <p className="error">{archive.error.message}</p>}
        {archived.length > 0 && (
          <>
            <h3 className="small muted">Archived (hidden from Students, Comments kept)</h3>
            <ul className="list" aria-label="Archived Topics">
              {archived.map((x) => <li key={x.id} className="muted">{x.name}</li>)}
            </ul>
          </>
        )}
      </section>
    </Page>
  );
}

function NamedTopic(props: { courseId: string; topic: { id: number; name: string }; onArchive: () => void }) {
  const confirm = useConfirm();
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(props.topic.name);
  const rename = useMutation({
    mutationFn: async () =>
      ok(
        await api.api.lecturer.courses[":courseId"].topics[":topicId"].$patch({
          param: { courseId: props.courseId, topicId: String(props.topic.id) },
          json: { name },
        }),
      ),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["topics"] });
      setEditing(false);
    },
  });
  if (editing) {
    return (
      <li>
        <form className="form-row grow" noValidate onSubmit={(e) => { e.preventDefault(); rename.mutate(); }} onKeyDown={escapeTo(() => setEditing(false))}>
          <input type="text" aria-label="Topic name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn" type="button" onClick={() => setEditing(false)}>Cancel</button>
          <button className="btn primary" type="submit" disabled={rename.isPending}>Save</button>
          {rename.error && <p className="error">{rename.error.message}</p>}
        </form>
      </li>
    );
  }
  return (
    <li>
      <span className="grow">{props.topic.name}</span>
      <button className="ib" aria-label="Rename Topic" title="Rename" onClick={() => setEditing(true)}>
        <EditIcon />
      </button>
      <button
        className="ib bad"
        aria-label="Archive Topic"
        title="Archive"
        onClick={async () => {
          const yes = await confirm({
            title: `Archive “${props.topic.name}”?`,
            body: "Students won’t see it any more; its Comments are kept.",
            action: "Archive Topic",
          });
          if (yes) props.onArchive();
        }}
      >
        <TrashIcon />
      </button>
    </li>
  );
}
