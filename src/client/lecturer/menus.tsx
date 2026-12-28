import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { api, ok } from "../api";
import { Menu } from "../ui/Menu";
import { AttendanceSheetItem } from "./AttendanceSheetItem";
import { DiagnosticsItem } from "./DiagnosticsItem";
import { useCourse, useLecturer, useLlmUsage } from "./queries";

/**
 * The top-right menu on every Lecturer screen, labelled with the Lecturer's name only (the
 * Lecturer ID is for signing in, never shown after it): AI usage, Diagnostics and Sign out.
 */
export function AccountMenu() {
  const me = useLecturer();
  const usage = useLlmUsage();
  const client = useQueryClient();
  const signOut = useMutation({
    mutationFn: async () => ok(await api.api.lecturer.session.$delete()),
    onSuccess: () => client.invalidateQueries({ queryKey: ["lecturer", "me"] }),
  });
  if (!me.data) return null;
  return (
    <Menu label={me.data.name}>
      <span className="num">
        {usage.data ? `AI requests today: ${usage.data.today} of ${usage.data.limit.toLocaleString("en-GB")}` : "AI usage"}
      </span>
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
