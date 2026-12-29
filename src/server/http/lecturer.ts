import { Hono, type Context } from "hono";
import { validator } from "hono/validator";
import type { SessionChanges } from "../course";
import { NotFoundError } from "../errors";
import { COMMENT_STATUSES, isOpen, TIMINGS, type CommentStatus, type Timing } from "../../shared/feedback";
import type { CommentFilter, PollInput } from "../feedback";
import type { CriterionInput } from "../homework";
import { streamLiveEvents } from "../live-events";
import { DAILY_LIMIT } from "../llm";
import type { AppDeps } from "./app";
import { clearSession, clearVisit, createAuth, setSession, type AuthEnv } from "./auth";
import { clientIp } from "./client-ip";
import { submissionBody, submissionInput } from "./submission-body";

type Body = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" ? v : undefined);
const optStr = (v: unknown) => (typeof v === "string" ? v : undefined);

/**
 * Narrows a JSON body to the shape a route takes. Only shapes are checked here; the module
 * applies the rules. Declaring it also types the request body for Hono's typed client.
 */
const json = <T>(shape: (b: Body) => T) =>
  validator("json", (value) => shape(value && typeof value === "object" ? (value as Body) : {}));

const sheetBody = (b: Body) => ({ pdfBase64: str(b.pdfBase64), fileName: str(b.fileName) });
const pdfBytes = (base64: string) => new Uint8Array(Buffer.from(base64, "base64"));

const assignmentBody = (b: Body) => ({
  title: str(b.title),
  instructions: str(b.instructions),
  dueAt: str(b.dueAt),
  /** Each a label, or with points and guidance on a graded Assignment. */
  criteria: (Array.isArray(b.criteria) ? b.criteria : []).map((c): string | CriterionInput => {
    if (!c || typeof c !== "object") return str(c);
    const o = c as Body;
    return { label: str(o.label), points: num(o.points), guidance: str(o.guidance) };
  }),
  graded: b.graded === true,
  gradingNotes: str(b.gradingNotes),
  /** A blank sheet to keep with it, sent along so that both are saved or neither is. */
  sheet: b.sheet && typeof b.sheet === "object" ? sheetBody(b.sheet as Body) : undefined,
});

/** The Diagnostics flag on attendance routes: ?diagnostics=1 adds IPs, blocks and device IDs. */
const diagnosticsFlag = validator("query", (q) => ({ diagnostics: q.diagnostics === "1" ? ("1" as const) : undefined }));

const reviewBody = (b: Body) => ({
  levels: (Array.isArray(b.levels) ? b.levels : []).map((l) => {
    const o = (l && typeof l === "object" ? l : {}) as Body;
    return {
      criterionId: Number(o.criterionId),
      level: str(o.level),
      points: num(o.points),
      evidence: str(o.evidence),
      feedback: str(o.feedback),
    };
  }),
  gradeOverride: num(b.gradeOverride),
});

/** A Poll form as sent: opensAt is "now", an ISO time, or absent (a draft). */
const pollBody = (b: Body) => ({
  topicId: Number(b.topicId),
  question: str(b.question),
  options: Array.isArray(b.options) ? b.options.map(str) : [],
  correctOption: typeof b.correctOption === "number" ? b.correctOption : undefined,
  explanation: optStr(b.explanation),
  opensAt: optStr(b.opensAt),
  closeAfterMinutes: typeof b.closeAfterMinutes === "number" ? b.closeAfterMinutes : undefined,
  /** On an edit: the Lecturer confirmed that changing the answers clears the Votes. */
  clearVotes: b.clearVotes === true,
});

function pollInput({ clearVotes: _, ...body }: ReturnType<typeof pollBody>): PollInput {
  const at = body.opensAt && body.opensAt !== "now" ? new Date(body.opensAt) : null;
  return {
    ...body,
    opensAt: body.opensAt === "now" ? "now" : at && !Number.isNaN(at.getTime()) ? at : null,
    closeAfterMinutes: body.closeAfterMinutes ?? null,
  };
}

const sessionTimes = (b: Body) => ({ date: str(b.date), start: str(b.start), end: str(b.end) });

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * A Content-Disposition for a download: the name as typed (any script) in filename*, and a
 * plain-ASCII fallback for old clients. Characters file systems refuse are dropped from both.
 */
function attachment(fileName: string) {
  const clean = (s: string) => s.replace(/\s+/g, " ").trim();
  const name = clean(fileName.replace(/[\\/:*?"<>|\p{Cc}]/gu, ""));
  const ascii = clean(name.replace(/[^\x20-\x7e]/g, ""));
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

const status = (v: unknown) =>
  (COMMENT_STATUSES as readonly string[]).includes(str(v)) ? (str(v) as CommentStatus) : undefined;

/** The all-comments screen's query string; anything unrecognised is no filter. */
type CommentQuery = { topicId?: string; author?: string; status?: string; timing?: string };

function commentFilter(q: CommentQuery): CommentFilter {
  const n = (v: string | undefined) => (v && Number.isInteger(Number(v)) ? Number(v) : undefined);
  return {
    topicId: n(q.topicId),
    author: q.author === "anonymous" ? "anonymous" : n(q.author),
    status: status(q.status),
    timing: (TIMINGS as readonly string[]).includes(q.timing ?? "") ? (q.timing as Timing) : undefined,
  };
}

function idParam(c: Context, name: string): number {
  const id = Number(c.req.param(name));
  if (!Number.isInteger(id) || id <= 0) throw new NotFoundError(name);
  return id;
}

export function lecturerRoutes(deps: AppDeps) {
  /** The console's Attendance glance; Diagnostics (?diagnostics=1) adds IPs, blocks and device IDs. */
  const glance = (query: { diagnostics?: "1" }, sessionId: number) =>
    deps.attendance.forLecturer(sessionId, { diagnostics: query.diagnostics === "1" });

  const { requireLecturer } = createAuth(deps);

  /** Resolves :courseId to a Course of the Lecturer's (or the one the admin stepped in to), else 404. */
  const ownCourse = (c: Context<AuthEnv>) =>
    deps.course.readCourse(c.var.lecturerId, idParam(c, "courseId"));

  /** Resolves :sessionId to a Session of the Lecturer's :courseId, else 404. */
  const ownSession = (c: Context<AuthEnv>) => {
    const course = ownCourse(c);
    const session = deps.course.readSession(idParam(c, "sessionId"));
    if (session.courseId !== course.id) throw new NotFoundError("Session");
    return session;
  };

  /** Resolves :assignmentId to an Assignment of the Lecturer's :courseId, else 404. */
  const ownAssignment = (c: Context<AuthEnv>) => {
    const course = ownCourse(c);
    const assignment = deps.homework.lecturerView(idParam(c, "assignmentId"));
    if (assignment.courseId !== course.id) throw new NotFoundError("Assignment");
    return assignment;
  };

  /** Saves the Assignment with its blank sheet; a sheet that can't be read is refused before either is saved. */
  async function saveAssignment(courseId: number, { sheet, ...input }: ReturnType<typeof assignmentBody>, id?: number) {
    if (!sheet) return deps.homework.setAssignment(courseId, input, id);
    const pdf = pdfBytes(sheet.pdfBase64);
    await deps.homework.readSheet(pdf);
    const saved = deps.homework.setAssignment(courseId, input, id);
    return deps.homework.attachSheet(saved.id, { pdf, fileName: sheet.fileName });
  }

  const projectorState = (courseId: number) => ({
    secret: deps.course.projectorSecret(courseId),
    view: deps.projector.view(courseId),
    connected: deps.projector.connected(courseId),
  });

  return new Hono<AuthEnv>()
    // The Lecturer ID and the password. A wrong one of either gets the same answer.
    .post("/session", json((b) => ({ idNumber: str(b.idNumber), password: str(b.password) })), async (c) => {
      const { idNumber, password } = c.req.valid("json");
      const session = deps.accounts.signIn(idNumber, password, clientIp(c));
      if (!session) {
        return c.json({ error: "wrong-password", message: "That Lecturer ID or password isn't right." }, 401);
      }
      await setSession(c, deps, session);
      clearVisit(c);
      return c.json({ ok: true });
    })
    .delete("/session", (c) => {
      clearSession(c);
      return c.json({ ok: true });
    })
    // Who is signed in: the name only. The Lecturer ID is for signing in and never shown after it.
    // `visiting` is the Lecturer whose Courses the admin stepped in to.
    .get("/me", requireLecturer, (c) => {
      const { accountId, admin, untold, visit } = c.var;
      const { id, name } = deps.course.readLecturer(accountId);
      return c.json({
        id,
        name,
        admin,
        untold,
        visiting: visit && { name: deps.course.readLecturer(visit.lecturerId).name, endsAt: visit.endsAt },
      });
    })

    // Courses, each with the facts its card shows on the Courses page.
    .get("/courses", requireLecturer, (c) =>
      c.json(
        deps.course.listCourses(c.var.lecturerId).map((course) => {
          const next = deps.course.nextSession(course.id);
          return {
            ...course,
            nextSession: next && { id: next.id, date: next.date, start: next.start, end: next.end },
            students: deps.course.listRoster(course.id).length,
            openComments: deps.feedback.listComments(course.id).filter((x) => isOpen(x.status)).length,
          };
        }),
      ),
    )
    .post("/courses", requireLecturer, json((b) => ({ name: str(b.name), homeworkOnly: b.homeworkOnly === true })), (c) => {
      const { name, homeworkOnly } = c.req.valid("json");
      const created = deps.course.createCourse(c.var.lecturerId, name, { homeworkOnly });
      return c.json(created, 201);
    })
    .get("/courses/:courseId", requireLecturer, (c) => c.json(ownCourse(c)))
    .patch(
      "/courses/:courseId",
      requireLecturer,
      json((b) => ({
        name: optStr(b.name),
        translationLanguages: Array.isArray(b.translationLanguages) ? b.translationLanguages.map(str) : undefined,
        homeworkOnly: typeof b.homeworkOnly === "boolean" ? b.homeworkOnly : undefined,
      })),
      (c) => c.json(deps.course.updateCourse(ownCourse(c).id, c.req.valid("json"))),
    )

    // Roster
    .get("/courses/:courseId/roster", requireLecturer, (c) =>
      c.json(deps.course.listRoster(ownCourse(c).id)),
    )
    .post(
      "/courses/:courseId/roster",
      requireLecturer,
      json((b) => ({ studentId: str(b.studentId), name: str(b.name) })),
      (c) => {
        const { studentId, name } = c.req.valid("json");
        return c.json(deps.course.addRosterEntry(ownCourse(c).id, studentId, name), 201);
      },
    )
    .post("/courses/:courseId/roster/import", requireLecturer, json((b) => ({ csv: str(b.csv) })), (c) =>
      c.json(deps.course.importRoster(ownCourse(c).id, c.req.valid("json").csv)),
    )
    .patch(
      "/courses/:courseId/roster/:entryId",
      requireLecturer,
      json((b) => ({ studentId: optStr(b.studentId), name: optStr(b.name) })),
      (c) => c.json(deps.course.updateRosterEntry(ownCourse(c).id, idParam(c, "entryId"), c.req.valid("json"))),
    )
    // Deleting a Student deletes everything recorded against them, then the entry and its Claim.
    .delete("/courses/:courseId/roster/:entryId", requireLecturer, async (c) => {
      const course = ownCourse(c);
      const entryId = idParam(c, "entryId");
      if (!deps.course.listRoster(course.id).some((e) => e.id === entryId)) throw new NotFoundError("Roster entry");
      deps.attendance.deleteStudentData(entryId);
      deps.feedback.deleteStudentData(entryId);
      await deps.homework.deleteStudentData(entryId);
      deps.course.deleteRosterEntry(course.id, entryId);
      return c.json({ ok: true });
    })
    .post("/courses/:courseId/roster/:entryId/reset-claim", requireLecturer, (c) => {
      const course = ownCourse(c);
      return c.json(deps.course.resetClaim(course.id, idParam(c, "entryId")));
    })

    // The projector: its link, what the class sees, and whether one is connected (the live header).
    .get("/courses/:courseId/projector", requireLecturer, (c) => c.json(projectorState(ownCourse(c).id)))
    .post("/courses/:courseId/projector/new-link", requireLecturer, (c) => {
      const course = ownCourse(c);
      deps.course.newProjectorLink(course.id);
      return c.json(projectorState(course.id));
    })
    .post("/courses/:courseId/projector/clear-screen", requireLecturer, (c) => {
      const course = ownCourse(c);
      deps.projector.clearScreen(course.id);
      return c.json(projectorState(course.id));
    })
    .post("/courses/:courseId/projector/show-poll/:pollId", requireLecturer, (c) => {
      const course = ownCourse(c);
      deps.projector.showPoll(course.id, idParam(c, "pollId"));
      return c.json(projectorState(course.id));
    })

    // Sessions
    .get("/courses/:courseId/sessions", requireLecturer, (c) => {
      const course = ownCourse(c);
      const headcounts = deps.attendance.headcounts(course.id);
      const today = deps.course.today();
      const sessions = deps.course.listSessions(course.id).map((s) => ({
        ...s,
        headcount: headcounts[s.id] ?? null,
        // Today's Sessions only: whether the Check-in window has been opened, so the Course page
        // offers Start Session or Return to Session.
        checkIn: s.date === today ? deps.attendance.forLecturer(s.id).window.state : null,
      }));
      return c.json({ today, sessions });
    })
    .post("/courses/:courseId/sessions", requireLecturer, json(sessionTimes), (c) =>
      c.json(deps.course.createSession(ownCourse(c).id, c.req.valid("json")), 201),
    )
    .get("/courses/:courseId/sessions/:sessionId", requireLecturer, (c) => c.json(ownSession(c)))
    .patch(
      "/courses/:courseId/sessions/:sessionId",
      requireLecturer,
      json((b): SessionChanges => ({
        date: optStr(b.date),
        start: optStr(b.start),
        end: optStr(b.end),
      })),
      (c) => c.json(deps.course.updateSession(ownSession(c).id, c.req.valid("json"))),
    )
    // End Session: closes the Check-in window and the open Poll, and clears the projector.
    .post("/courses/:courseId/sessions/:sessionId/end", requireLecturer, (c) => {
      const course = ownCourse(c);
      const { id } = ownSession(c);
      deps.attendance.closeWindow(id);
      for (const poll of deps.feedback.sessionPolls(id)) {
        if (poll.status === "open") deps.feedback.closePoll(course.id, poll.id);
      }
      deps.projector.clearScreen(course.id);
      return c.json({ ok: true });
    })
    .delete("/courses/:courseId/sessions/:sessionId", requireLecturer, (c) => {
      const { id } = ownSession(c);
      deps.summaries.deleteSummary(id);
      deps.course.deleteSession(id);
      return c.json({ ok: true });
    })

    // The Attendance sheet (FR-ATT-14), as a file to save.
    .get("/courses/:courseId/attendance.xlsx", requireLecturer, async (c) => {
      const course = ownCourse(c);
      const bytes = await deps.attendance.exportXlsx(course.id);
      return c.body(bytes, 200, {
        "content-type": XLSX,
        "content-disposition": attachment(`${course.name} attendance ${deps.course.today()}.xlsx`),
      });
    })

    // Attendance: the Check-in window, the live count, Network approval and Manual marks.
    // Every route answers with the console's glance; IPs only with ?diagnostics=1 (FR-LC-6).
    .get("/courses/:courseId/sessions/:sessionId/attendance", requireLecturer, diagnosticsFlag, (c) =>
      c.json(glance(c.req.valid("query"), ownSession(c).id)),
    )
    .post(
      "/courses/:courseId/sessions/:sessionId/attendance/window/open",
      requireLecturer, diagnosticsFlag,
      json((b) => ({ ipv4: optStr(b.ipv4) ?? null, ipv6: optStr(b.ipv6) ?? null })),
      (c) => {
        const sessionId = ownSession(c).id;
        deps.attendance.openWindow(sessionId, c.req.valid("json"));
        return c.json(glance(c.req.valid("query"), sessionId));
      },
    )
    .post("/courses/:courseId/sessions/:sessionId/attendance/window/close", requireLecturer, diagnosticsFlag, (c) => {
      const sessionId = ownSession(c).id;
      deps.attendance.closeWindow(sessionId);
      return c.json(glance(c.req.valid("query"), sessionId));
    })
    .post("/courses/:courseId/sessions/:sessionId/attendance/networks/:key/approve", requireLecturer, diagnosticsFlag, (c) => {
      const sessionId = ownSession(c).id;
      // The console names a network by its card's opaque key; the block is looked up here.
      const card = deps.attendance
        .forLecturer(sessionId, { diagnostics: true })
        .networks.find((n) => n.key === c.req.param("key"));
      if (!card?.block) throw new NotFoundError("Network");
      deps.attendance.approveNetwork(sessionId, card.block);
      return c.json(glance(c.req.valid("query"), sessionId));
    })
    .post(
      "/courses/:courseId/sessions/:sessionId/attendance/marks/:rosterEntryId",
      requireLecturer, diagnosticsFlag,
      json((b) => ({ present: typeof b.present === "boolean" ? b.present : null })),
      (c) => {
        const sessionId = ownSession(c).id;
        deps.attendance.mark(sessionId, idParam(c, "rosterEntryId"), c.req.valid("json").present);
        return c.json(glance(c.req.valid("query"), sessionId));
      },
    )
    // A held scan (a Check-in after a Manual ✕): Allow or Keep absent, during class or after.
    .post("/courses/:courseId/sessions/:sessionId/attendance/held/:rosterEntryId/allow", requireLecturer, diagnosticsFlag, (c) => {
      const sessionId = ownSession(c).id;
      deps.attendance.allowHeld(sessionId, idParam(c, "rosterEntryId"));
      return c.json(glance(c.req.valid("query"), sessionId));
    })
    .post("/courses/:courseId/sessions/:sessionId/attendance/held/:rosterEntryId/keep-absent", requireLecturer, diagnosticsFlag, (c) => {
      const sessionId = ownSession(c).id;
      deps.attendance.keepAbsent(sessionId, idParam(c, "rosterEntryId"));
      return c.json(glance(c.req.valid("query"), sessionId));
    })

    // Topics and Comments
    .get(
      "/courses/:courseId/topics",
      requireLecturer,
      validator("query", (q: { archived?: string }) => ({ archived: q.archived })),
      (c) => c.json(deps.feedback.listTopics(ownCourse(c).id, { includeArchived: c.req.valid("query").archived === "1" })),
    )
    .post("/courses/:courseId/topics", requireLecturer, json((b) => ({ name: str(b.name) })), (c) =>
      c.json(deps.feedback.addTopic(ownCourse(c).id, c.req.valid("json").name), 201),
    )
    .patch("/courses/:courseId/topics/:topicId", requireLecturer, json((b) => ({ name: str(b.name) })), (c) =>
      c.json(deps.feedback.renameTopic(ownCourse(c).id, idParam(c, "topicId"), c.req.valid("json").name)),
    )
    .post("/courses/:courseId/topics/:topicId/archive", requireLecturer, (c) =>
      c.json(deps.feedback.archiveTopic(ownCourse(c).id, idParam(c, "topicId"))),
    )
    .get(
      "/courses/:courseId/comments",
      requireLecturer,
      validator("query", (q: CommentQuery) => ({ topicId: q.topicId, author: q.author, status: q.status, timing: q.timing })),
      (c) => c.json(deps.feedback.listComments(ownCourse(c).id, commentFilter(c.req.valid("query")))),
    )
    .post(
      "/courses/:courseId/comments/status",
      requireLecturer,
      json((b) => ({
        ids: Array.isArray(b.ids) ? b.ids.filter((id): id is number => Number.isInteger(id)) : [],
        status: status(b.status),
      })),
      (c) => {
        const { ids, status: next } = c.req.valid("json");
        if (!next) return c.json({ error: "comment.bad-status", message: "Choose a status." }, 400);
        deps.feedback.setStatus(ownCourse(c).id, ids, next);
        return c.json({ ok: true });
      },
    )
    .get("/courses/:courseId/sessions/:sessionId/comments", requireLecturer, (c) =>
      c.json(deps.feedback.inbox(ownSession(c).id)),
    )

    // Polls
    .get("/courses/:courseId/sessions/:sessionId/polls", requireLecturer, (c) =>
      c.json(deps.feedback.sessionPolls(ownSession(c).id)),
    )
    .post("/courses/:courseId/polls", requireLecturer, json(pollBody), (c) =>
      c.json(deps.feedback.createPoll(ownCourse(c).id, pollInput(c.req.valid("json"))), 201),
    )
    .put("/courses/:courseId/polls/:pollId", requireLecturer, json(pollBody), (c) =>
      c.json(
        deps.feedback.updatePoll(ownCourse(c).id, idParam(c, "pollId"), pollInput(c.req.valid("json")), {
          clearVotes: c.req.valid("json").clearVotes,
        }),
      ),
    )
    .post("/courses/:courseId/polls/:pollId/open", requireLecturer, (c) =>
      c.json(deps.feedback.openPoll(ownCourse(c).id, idParam(c, "pollId"))),
    )
    .post("/courses/:courseId/polls/:pollId/reopen", requireLecturer, (c) =>
      c.json(deps.feedback.reopenPoll(ownCourse(c).id, idParam(c, "pollId"))),
    )
    .post("/courses/:courseId/polls/:pollId/restart", requireLecturer, (c) =>
      c.json(deps.feedback.restartPoll(ownCourse(c).id, idParam(c, "pollId"))),
    )
    .post("/courses/:courseId/polls/:pollId/close", requireLecturer, (c) =>
      c.json(deps.feedback.closePoll(ownCourse(c).id, idParam(c, "pollId"))),
    )
    .post("/courses/:courseId/polls/:pollId/share", requireLecturer, (c) =>
      c.json(deps.feedback.shareResults(ownCourse(c).id, idParam(c, "pollId"))),
    )
    .post("/courses/:courseId/polls/:pollId/copy", requireLecturer, (c) =>
      c.json(deps.feedback.copyPoll(ownCourse(c).id, idParam(c, "pollId")), 201),
    )

    // Session summaries
    .get("/courses/:courseId/summaries", requireLecturer, (c) =>
      c.json(deps.summaries.forCourse(ownCourse(c).id)),
    )
    .get("/courses/:courseId/sessions/:sessionId/summary", requireLecturer, (c) =>
      c.json(deps.summaries.forLecturer(ownSession(c).id)),
    )
    .post(
      "/courses/:courseId/sessions/:sessionId/summary/transcript",
      requireLecturer,
      json((b) => ({ text: str(b.text), fileName: optStr(b.fileName) })),
      async (c) => c.json(await deps.summaries.uploadTranscript(ownSession(c).id, c.req.valid("json"))),
    )
    .post("/courses/:courseId/sessions/:sessionId/summary/generate", requireLecturer, (c) =>
      c.json(deps.summaries.generate(ownSession(c).id)),
    )
    .post("/courses/:courseId/sessions/:sessionId/summary/retry", requireLecturer, (c) =>
      c.json(deps.summaries.retry(ownSession(c).id)),
    )
    .post(
      "/courses/:courseId/sessions/:sessionId/summary/versions",
      requireLecturer,
      json((b) => ({ markdown: str(b.markdown) })),
      (c) => c.json(deps.summaries.saveEdit(ownSession(c).id, c.req.valid("json").markdown)),
    )
    .post("/courses/:courseId/sessions/:sessionId/summary/versions/:versionId/restore", requireLecturer, (c) =>
      c.json(deps.summaries.restore(ownSession(c).id, idParam(c, "versionId"))),
    )
    .post("/courses/:courseId/sessions/:sessionId/summary/versions/:versionId/publish", requireLecturer, (c) =>
      c.json(deps.summaries.publish(ownSession(c).id, idParam(c, "versionId"))),
    )
    .put(
      "/courses/:courseId/sessions/:sessionId/summary/translations/:language",
      requireLecturer,
      json((b) => ({ markdown: str(b.markdown) })),
      (c) =>
        c.json(
          deps.summaries.saveTranslation(ownSession(c).id, c.req.param("language"), c.req.valid("json").markdown),
        ),
    )
    .post("/courses/:courseId/sessions/:sessionId/summary/translations/:language/retry", requireLecturer, (c) =>
      c.json(deps.summaries.retryTranslation(ownSession(c).id, c.req.param("language"))),
    )

    // Assignments
    .get("/courses/:courseId/assignments", requireLecturer, (c) =>
      c.json(deps.homework.forCourse(ownCourse(c).id)),
    )
    .post("/courses/:courseId/assignments", requireLecturer, json(assignmentBody), async (c) =>
      c.json(await saveAssignment(ownCourse(c).id, c.req.valid("json")), 201),
    )
    // The questions on a blank sheet, to fill the form in before the Assignment exists.
    .post("/courses/:courseId/assignments/read-sheet", requireLecturer, json(sheetBody), async (c) => {
      ownCourse(c);
      return c.json(await deps.homework.readSheet(pdfBytes(c.req.valid("json").pdfBase64)));
    })
    .post(
      "/courses/:courseId/assignments/draft-criteria",
      requireLecturer,
      json((b) => ({ title: str(b.title), instructions: str(b.instructions) })),
      async (c) => {
        ownCourse(c);
        return c.json({ criteria: await deps.homework.draftCriteria(ownCourse(c).id, c.req.valid("json")) });
      },
    )
    .post(
      "/courses/:courseId/assignments/draft-rubric",
      requireLecturer,
      json((b) => ({ title: str(b.title), instructions: str(b.instructions), gradingNotes: str(b.gradingNotes) })),
      async (c) => {
        ownCourse(c);
        return c.json({ criteria: await deps.homework.draftRubric(ownCourse(c).id, c.req.valid("json")) });
      },
    )
    .get("/courses/:courseId/assignments/:assignmentId", requireLecturer, (c) => c.json(ownAssignment(c)))
    .put("/courses/:courseId/assignments/:assignmentId", requireLecturer, json(assignmentBody), async (c) => {
      const { courseId, id } = ownAssignment(c);
      return c.json(await saveAssignment(courseId, c.req.valid("json"), id));
    })
    // Printed sheets: the Lecturer's own blank PDF, and a code for each Student's copy.
    .get("/courses/:courseId/assignments/:assignmentId/sheet", requireLecturer, async (c) => {
      const { bytes } = await deps.homework.sheetFile(ownAssignment(c).id);
      return c.body(new Uint8Array(bytes), 200, { "Content-Type": "application/pdf", "Cache-Control": "private, no-store" });
    })
    .delete("/courses/:courseId/assignments/:assignmentId/sheet", requireLecturer, async (c) =>
      c.json(await deps.homework.removeSheet(ownAssignment(c).id)),
    )
    .post("/courses/:courseId/assignments/:assignmentId/sheet-codes", requireLecturer, (c) =>
      c.json(deps.homework.sheetCodes(ownAssignment(c).id)),
    )
    // Scanned pages (#128), one at a time: the browser splits the pile and reads the QR codes.
    .get("/courses/:courseId/assignments/:assignmentId/scans", requireLecturer, (c) => c.json(deps.homework.scans(ownAssignment(c).id)))
    .post(
      "/courses/:courseId/assignments/:assignmentId/scans",
      requireLecturer,
      json((b) => ({ imageBase64: str(b.imageBase64), qr: optStr(b.qr) })),
      async (c) => {
        const { imageBase64, qr } = c.req.valid("json");
        const image = new Uint8Array(Buffer.from(imageBase64, "base64"));
        return c.json(await deps.homework.addScan(ownAssignment(c).id, { image, qr: qr ?? null }), 201);
      },
    )
    .delete("/courses/:courseId/assignments/:assignmentId/scans", requireLecturer, async (c) =>
      c.json(await deps.homework.deleteScans(ownAssignment(c).id)),
    )
    .post("/courses/:courseId/assignments/:assignmentId/scans/confirm", requireLecturer, (c) =>
      c.json(deps.homework.confirmScans(ownAssignment(c).id)),
    )
    .get("/courses/:courseId/assignments/:assignmentId/scans/:scanId/image", requireLecturer, async (c) =>
      c.body(new Uint8Array(await deps.homework.scanImage(ownAssignment(c).id, idParam(c, "scanId"))), 200, {
        "Content-Type": "image/jpeg",
        "X-Content-Type-Options": "nosniff",
        // The picture of a scan never changes, but it shows a Student's work: this browser only.
        "Cache-Control": "private, max-age=3600",
      }),
    )
    .patch(
      "/courses/:courseId/assignments/:assignmentId/scans/:scanId",
      requireLecturer,
      json((b) => ({ rosterEntryId: Number(b.rosterEntryId), page: Number(b.page) })),
      (c) => c.json(deps.homework.placeScan(ownAssignment(c).id, idParam(c, "scanId"), c.req.valid("json"))),
    )
    .delete("/courses/:courseId/assignments/:assignmentId/scans/:scanId", requireLecturer, async (c) =>
      c.json(await deps.homework.deleteScan(ownAssignment(c).id, idParam(c, "scanId"))),
    )
    // Homework only: the Lecturer hands in for a Student, or takes that back.
    .post(
      "/courses/:courseId/assignments/:assignmentId/submissions",
      requireLecturer,
      json((b) => ({ rosterEntryId: Number(b.rosterEntryId), ...submissionBody(b) })),
      async (c) => {
        const { rosterEntryId, ...body } = c.req.valid("json");
        return c.json(await deps.homework.handInFor(ownAssignment(c).id, rosterEntryId, submissionInput(body)), 201);
      },
    )
    .delete("/courses/:courseId/assignments/:assignmentId/submissions/:submissionId", requireLecturer, async (c) =>
      c.json(await deps.homework.removeSubmission(ownAssignment(c).id, idParam(c, "submissionId"))),
    )
    .post("/courses/:courseId/assignments/:assignmentId/review-run", requireLecturer, (c) =>
      c.json(deps.homework.startReviewRun(ownAssignment(c).id)),
    )
    .post("/courses/:courseId/assignments/:assignmentId/review-run/retry", requireLecturer, (c) =>
      c.json(deps.homework.retryReviewRun(ownAssignment(c).id)),
    )
    .post("/courses/:courseId/assignments/:assignmentId/submissions/:submissionId/review/retry", requireLecturer, (c) =>
      c.json(deps.homework.retryReview(ownAssignment(c).id, idParam(c, "submissionId"))),
    )
    .put(
      "/courses/:courseId/assignments/:assignmentId/submissions/:submissionId/review",
      requireLecturer,
      json(reviewBody),
      (c) =>
        c.json(
          deps.homework.editReview(ownAssignment(c).id, idParam(c, "submissionId"), c.req.valid("json").levels, {
            gradeOverride: c.req.valid("json").gradeOverride,
          }),
        ),
    )

    .post("/courses/:courseId/assignments/:assignmentId/submissions/:submissionId/review/check", requireLecturer, (c) =>
      c.json(deps.homework.checkReview(ownAssignment(c).id, idParam(c, "submissionId"))),
    )
    .post("/courses/:courseId/assignments/:assignmentId/discard-reviews", requireLecturer, (c) =>
      c.json(deps.homework.discardReviews(ownAssignment(c).id)),
    )
    // Share reviews. With unchecked automatic drafts it's refused (share.unchecked) unless shareUnchecked.
    .post(
      "/courses/:courseId/assignments/:assignmentId/release",
      requireLecturer,
      json((b) => ({ matchDeadline: optStr(b.matchDeadline), shareUnchecked: b.shareUnchecked === true })),
      (c) => {
        const { matchDeadline, shareUnchecked } = c.req.valid("json");
        return c.json(deps.homework.release(ownAssignment(c).id, matchDeadline || undefined, { shareUnchecked }));
      },
    )
    .post("/courses/:courseId/assignments/:assignmentId/submissions/:submissionId/review/release", requireLecturer, (c) =>
      c.json(deps.homework.releaseReview(ownAssignment(c).id, idParam(c, "submissionId"))),
    )
    .post("/courses/:courseId/assignments/:assignmentId/match-now", requireLecturer, (c) =>
      c.json(deps.homework.matchNow(ownAssignment(c).id)),
    )

    .get("/llm-usage", requireLecturer, (c) => c.json({ today: deps.llm.usageToday(), mine: deps.llm.usageToday(c.var.lecturerId), limit: DAILY_LIMIT }))

    .get("/events", requireLecturer, (c) => {
      const course = c.req.query("course");
      const courseId = course ? deps.course.readCourse(c.var.lecturerId, Number(course)).id : null;
      return streamLiveEvents(c, deps.events, { courseId, role: "lecturer", lecturerId: c.var.lecturerId }, deps.sseHeartbeatMs);
    });
}
