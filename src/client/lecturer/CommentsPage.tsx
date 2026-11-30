import { Page } from "../ui/Page";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { TopicSelect } from "../ui/TopicSelect";
import { CommentCard, useSetStatus, type LecturerComment } from "./CommentsColumn";
import { AccountMenu, CourseMenu } from "./menus";
import {
  STATUS_LABEL,
  useComments,
  useCourse,
  useCourseLive,
  useRoster,
  useSessions,
  useTopics,
  type CommentQuery,
  type CommentStatus,
} from "./queries";

/** Every Comment of the Course outside the live Session, filtered by Topic, Student, status and timing. */
export function CommentsPage() {
  const { courseId = "" } = useParams();
  useCourseLive(courseId);
  const course = useCourse(courseId);
  const topics = useTopics(courseId, true);
  const roster = useRoster(courseId);
  const sessions = useSessions(courseId);
  const [filter, setFilter] = useState<CommentQuery>({});
  const comments = useComments(courseId, filter);
  const setStatus = useSetStatus(courseId);
  const set = (key: keyof CommentQuery) => (e: { target: { value: string } }) => setFilter({ ...filter, [key]: e.target.value });
  const act = (c: LecturerComment, status: CommentStatus) =>
    setStatus.mutate({ before: [{ id: c.id, status: c.status }], status });

  return (
    <Page title={["All comments", course.data?.name]}>
      <header className="top">
        <div className="top-stack">
          <Link className="crumb" to={`/lecturer/courses/${courseId}`}>← {course.data?.name ?? "Course"}</Link>
          <h1 className="title">All comments</h1>
        </div>
        <CourseMenu courseId={courseId} />
        <AccountMenu />
      </header>
      <section className="sec" data-s="cm">
        <div className="form-row" role="group" aria-label="Filters">
          <label className="field">
            <span>Topic</span>
            <TopicSelect
              topics={topics.data ?? []}
              today={sessions.data?.today ?? ""}
              all="All Topics"
              value={filter.topicId ? Number(filter.topicId) : ""}
              onPick={(topicId) => setFilter({ ...filter, topicId: topicId === "" ? undefined : String(topicId) })}
            />
          </label>
          <label className="field">
            <span>Student</span>
            <select value={filter.author ?? ""} onChange={set("author")}>
              <option value="">Everyone</option>
              <option value="anonymous">Anonymous</option>
              {roster.data?.map((e) => (
                <option key={e.id} value={e.id}>{e.name}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Status</span>
            <select value={filter.status ?? ""} onChange={set("status")}>
              <option value="">Any status</option>
              {(Object.keys(STATUS_LABEL) as CommentStatus[]).map((s) => (
                <option key={s} value={s}>{STATUS_LABEL[s]}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>When</span>
            <select value={filter.timing ?? ""} onChange={set("timing")}>
              <option value="">Any time</option>
              <option value="before">Before the Session</option>
              <option value="during">During the Session</option>
              <option value="after">After the Session</option>
            </select>
          </label>
        </div>
        {comments.error && <p className="error">{comments.error.message}</p>}
        {comments.data?.length === 0 && <p className="empty">No Comments match.</p>}
        <div className="cm-list">
          {comments.data?.map((c) => (
            <CommentCard key={c.id} c={c} act={(status) => act(c, status)} showDate />
          ))}
        </div>
        {setStatus.error && <p className="error">{setStatus.error.message}</p>}
        {setStatus.toast}
      </section>
    </Page>
  );
}
