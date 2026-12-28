import { Route, Routes } from "react-router";
import { ApiError } from "../api";
import { ErrorPage, NotFound } from "../ui/Page";
import { AssignmentPage } from "./AssignmentPage";
import { CommentsPage } from "./CommentsPage";
import { CoursePage } from "./CoursePage";
import { CourseSettingsPage } from "./CourseSettingsPage";
import { CoursesPage } from "./CoursesPage";
import { LiveConsole } from "./LiveConsole";
import { NotHomeworkOnly, PrintReviewsPage } from "./HomeworkOnly";
import { useLecturer } from "./queries";
import { SheetsPage } from "./SheetsPage";
import { RosterPage } from "./RosterPage";
import { SignInPage } from "./SignInPage";
import { SummaryPage } from "./SummaryPage";
import { TopicsPage } from "./TopicsPage";

export function LecturerApp() {
  const me = useLecturer();

  if (me.isPending) return null;
  if (me.error instanceof ApiError && me.error.status === 401) return <SignInPage />;
  if (me.error) return <ErrorPage error={me.error} />;
  return (
    <Routes>
      <Route index element={<CoursesPage />} />
      <Route path="courses/:courseId" element={<CoursePage />} />
      <Route path="courses/:courseId/roster" element={<RosterPage />} />
      <Route path="courses/:courseId/settings" element={<CourseSettingsPage />} />
      <Route path="courses/:courseId/comments" element={<NotHomeworkOnly><CommentsPage /></NotHomeworkOnly>} />
      <Route path="courses/:courseId/topics" element={<NotHomeworkOnly><TopicsPage /></NotHomeworkOnly>} />
      <Route path="courses/:courseId/sessions/:sessionId/live" element={<NotHomeworkOnly><LiveConsole /></NotHomeworkOnly>} />
      <Route path="courses/:courseId/sessions/:sessionId/summary" element={<NotHomeworkOnly><SummaryPage /></NotHomeworkOnly>} />
      <Route path="courses/:courseId/assignments/new" element={<AssignmentPage />} />
      <Route path="courses/:courseId/assignments/:assignmentId" element={<AssignmentPage />} />
      <Route path="courses/:courseId/assignments/:assignmentId/sheets" element={<SheetsPage />} />
      <Route path="courses/:courseId/assignments/:assignmentId/print" element={<PrintReviewsPage />} />
      <Route path="*" element={<NotFound backTo="/lecturer" backLabel="Your Courses" />} />
    </Routes>
  );
}
