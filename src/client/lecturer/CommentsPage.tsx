import { Field } from "../ui/fields";
import { Plate } from "../ui/marks";
import { ErrorPage, Page } from "../ui/Page";
import { plural } from "./course-page";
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

  if (course.error) return <ErrorPage error={course.error} backTo="/lecturer" backLabel="Your Courses" />;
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
      <section className="rack" aria-labelledby="all-h" aria-busy={comments.isPending || undefined}>
        <Plate title={<span id="all-h">Comments</span>}>
          {comments.data && <span className="meta num" role="status">{plural(comments.data.length, "Comment")}</span>}
        </Plate>
        <div className="pad stack">
          <div className="cm-filters" role="group" aria-label="Filters">
            <Field label="Topic">
              {(a11y) => (
                <TopicSelect
                  {...a11y}
                  topics={topics.data ?? []}
                  today={sessions.data?.today ?? ""}
                  all="All Topics"
                  value={filter.topicId ? Number(filter.topicId) : ""}
                  onPick={(topicId) => setFilter({ ...filter, topicId: topicId === "" ? undefined : String(topicId) })}
                />
              )}
            </Field>
            <Field label="Student">
              {(a11y) => (
                <select {...a11y} value={filter.author ?? ""} onChange={set("author")}>
                  <option value="">Everyone</option>
                  <option value="anonymous">Anonymous</option>
                  {roster.data?.map((e) => (
                    <option key={e.id} value={e.id}>{e.name}</option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Status">
              {(a11y) => (
                <select {...a11y} value={filter.status ?? ""} onChange={set("status")}>
                  <option value="">Any status</option>
                  {(Object.keys(STATUS_LABEL) as CommentStatus[]).map((s) => (
                    <option key={s} value={s}>{STATUS_LABEL[s]}</option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="When">
              {(a11y) => (
                <select {...a11y} value={filter.timing ?? ""} onChange={set("timing")}>
                  <option value="">Any time</option>
                  <option value="before">Before the Session</option>
                  <option value="during">During the Session</option>
                  <option value="after">After the Session</option>
                </select>
              )}
            </Field>
          </div>
          {comments.error && <p className="error" role="alert">{comments.error.message}</p>}
          {comments.data?.length === 0 && <p className="empty">No Comments match.</p>}
          <div className="cm-list" aria-label="Comments">
            {comments.data?.map((c) => (
              <CommentCard key={c.id} c={c} act={(status) => act(c, status)} showDate />
            ))}
          </div>
          {setStatus.error && <p className="error" role="alert">{setStatus.error.message}</p>}
          {setStatus.toast}
        </div>
      </section>
    </Page>
  );
}
