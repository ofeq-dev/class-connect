import { useMutation } from "@tanstack/react-query";
import { Link } from "react-router";
import { api, ok } from "../api";
import { Menu } from "../ui/Menu";
import { AttendanceSheetItem } from "./AttendanceSheetItem";
import { DiagnosticsItem } from "./DiagnosticsItem";
import { reloadTo } from "./VisitBar";
import { useCourse, useLecturer, useLlmUsage } from "./queries";

/**
 * The top-right menu on every Lecturer screen, labelled with the Lecturer's name only (the
 * Lecturer ID is for signing in, never shown after it): AI usage, Your account, Diagnostics and
 * Sign out, and for the admin, Lecturers.
 */
export function AccountMenu() {
  const me = useLecturer();
  const usage = useLlmUsage();
  const signOut = useMutation({
    mutationFn: async () => ok(await api.api.lecturer.session.$delete()),
    // A fresh page: the next to sign in here may be someone else.
    onSuccess: () => reloadTo("/lecturer"),
  });
  if (!me.data) return null;
  return (
    <Menu label={me.data.name}>
      <span className="num">
        {usage.data ? `AI requests today: ${usage.data.mine}` : "AI usage"}
        {usage.data && <small>{`Everyone: ${usage.data.today} of ${usage.data.limit.toLocaleString("en-GB")}`}</small>}
      </span>
      {me.data.admin && <Link to="/lecturer/lecturers">Lecturers</Link>}
      <Link to="/lecturer/account">Your account</Link>
      <DiagnosticsItem />
      <button type="button" onClick={() => signOut.mutate()}>
        Sign out
      </button>
    </Menu>
  );
}

/** The Course's own pages: Roster, Topics, All comments, the Attendance sheet and Course settings; Homework only, just the first and last. */
export function CourseMenu({ courseId }: { courseId: string }) {
  const base = `/lecturer/courses/${courseId}`;
  const homeworkOnly = useCourse(courseId).data?.homeworkOnly;
  return (
    <Menu label="Course">
      <Link to={`${base}/roster`}>Roster</Link>
      {!homeworkOnly && <Link to={`${base}/topics`}>Topics</Link>}
      {!homeworkOnly && <Link to={`${base}/comments`}>All comments</Link>}
      {!homeworkOnly && <AttendanceSheetItem courseId={courseId} />}
      <Link to={`${base}/settings`}>Course settings</Link>
    </Menu>
  );
}
