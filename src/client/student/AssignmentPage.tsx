import { FULL_GRADE, LEVEL_LABEL } from "../../shared/homework";
import { Time } from "../Time";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useParams } from "react-router";
import { BackLink } from "./BackLink";
import { api, ok } from "../api";
import { useStudentAssignment, type StudentAssignmentView } from "./queries";
import { useConfirm } from "../ui/confirm";
import { usePageTitle } from "../ui/Page";

const MAX_BYTES = 10 * 1024 * 1024;

/** Base64 of a file's bytes, for the JSON body. */
async function base64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** An Assignment on the phone: instructions, due date and the Submission form (text or PDF). */
export function AssignmentPage() {
  const { assignmentId = "" } = useParams();
  const assignment = useStudentAssignment(assignmentId);
  const a = assignment.data;
  usePageTitle(a?.title ?? "Assignment");

  return (
    <>
      <BackLink />
      {assignment.error && <h1 className="tab-title">Assignment not available</h1>}
      {assignment.error && <p className="err">{assignment.error.message}</p>}
      {a && (
        <>
          <h1 className="tab-title" dir="auto">{a.title}</h1>
          <p className="bd-when">
            Due <Time at={a.dueAt} format="instant" />
            {a.state !== "open" && " · past the due date"}
          </p>
          <p className="hw-instructions" dir="auto">{a.instructions}</p>
          <CriteriaSection criteria={a.criteria} levels={a.review?.levels ?? null} grade={a.review?.grade ?? null} />

          {a.submission && <HandedIn assignmentId={assignmentId} submission={a.submission} />}
          {a.canReplace ? (
            <SubmissionForm assignmentId={assignmentId} replacing={!!a.submission} late={a.state !== "open"} />
          ) : (
            <p className="empty">The due date has passed, so your Submission can’t be replaced.</p>
          )}
          {!a.review && a.submission && <p className="empty">Your Review will appear here when your Lecturer shares it.</p>}
          {a.classSummary && <ClassSummarySection summary={a.classSummary} />}
          {a.classSummaryHidden && (
            <p className="empty">The class summary is hidden: fewer than 5 Submissions went into it.</p>
          )}
          {a.help.length > 0 && (
            <HelpSection assignmentId={assignmentId} help={a.help} levels={a.review?.levels ?? []} matchDeadline={a.matchDeadline} />
          )}
        </>
      )}
    </>
  );
}

/** What the Student handed in: when, Late, and the work itself, as text or a link to the PDF. */
function HandedIn({ assignmentId, submission }: { assignmentId: string; submission: NonNullable<StudentAssignmentView["submission"]> }) {
  return (
    <div className="hw-handed">
      <p role="status">
        <b>Handed in <Time at={submission.submittedAt} format="instant" /></b>
        {submission.late && <span className="tag st-late">Late</span>}
      </p>
      {submission.fileName ? (
        <a href={`/api/student/assignments/${assignmentId}/submission/file`} target="_blank" rel="noreferrer">
          Open your PDF: {submission.fileName}
        </a>
      ) : (
        <details className="hw-mine">
          <summary>See what you handed in</summary>
          <p dir="auto">{submission.text}</p>
        </details>
      )}
    </div>
  );
}

function SubmissionForm({ assignmentId, replacing, late }: { assignmentId: string; replacing: boolean; late: boolean }) {
  const confirm = useConfirm();
  const client = useQueryClient();
  const [mode, setMode] = useState<"text" | "pdf">("text");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const send = useMutation({
    mutationFn: async () => {
      const route = api.api.student.assignments[":assignmentId"].submission;
      const json =
        mode === "pdf" && file
          ? { text: undefined, pdfBase64: await base64(file), fileName: file.name }
          : { text, pdfBase64: undefined, fileName: "" };
      return ok(await route.$post({ param: { assignmentId }, json }));
    },
    onSuccess: async () => {
      setText("");
      setFile(null);
      await client.invalidateQueries({ queryKey: ["student", "assignment", Number(assignmentId)] });
      await client.invalidateQueries({ queryKey: ["student", "assignments"] });
    },
  });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setProblem(null);
    if (mode === "pdf") {
      if (!file) return setProblem("Choose a PDF first.");
      if (file.size > MAX_BYTES) return setProblem("That PDF is over 10 MB.");
    } else if (!text.trim()) {
      return setProblem("Paste your work first.");
    }
    if (
      replacing &&
      !(await confirm({
        title: "Replace your Submission?",
        body: "This one takes the place of the one you handed in before.",
        action: "Replace Submission",
        tone: "primary",
      }))
    )
      return;
    send.mutate();
  }

  return (
    <form className="hw-form" noValidate onSubmit={submit}>
      <h2 className="st-h2">{replacing ? "Replace your Submission" : "Hand in"}</h2>
      {late && <p className="err">The due date has passed: this Submission will be marked Late.</p>}
      <div className="hw-modes" role="radiogroup" aria-label="Hand in as">
        <label><input type="radio" name="hw-mode" checked={mode === "text"} onChange={() => setMode("text")} /> Paste text</label>
        <label><input type="radio" name="hw-mode" checked={mode === "pdf"} onChange={() => setMode("pdf")} /> Upload a PDF</label>
      </div>
      {mode === "text" ? (
        <textarea
          aria-label="Your work"
          dir="auto"
          rows={8}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      ) : (
        <input
          type="file"
          aria-label="Your PDF"
          accept="application/pdf,.pdf"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      )}
      {(problem ?? send.error) && <p className="err">{problem ?? send.error?.message}</p>}
      <button className="btn primary big" type="submit" disabled={send.isPending}>
        {send.isPending ? "Sending…" : replacing ? "Replace" : "Hand in"}
      </button>
    </form>
  );
}


type Levels = NonNullable<StudentAssignmentView["review"]>["levels"];

/**
 * The Criteria as a numbered list. Once the Reviews are shared it becomes "Your Review": each
 * Criterion's level sits in its place, with the evidence and feedback under it.
 */
function CriteriaSection({
  criteria,
  levels,
  grade,
}: {
  criteria: StudentAssignmentView["criteria"];
  levels: Levels | null;
  grade: number | null;
}) {
  const byId = new Map((levels ?? []).map((l) => [l.criterionId, l]));
  return (
    <section className="hw-crit-sec" aria-labelledby="hw-crit-h">
      <h2 className="st-h2" id="hw-crit-h">{levels ? "Your Review" : "Criteria"}</h2>
      {grade !== null && <p className="hw-grade num"><b>{grade}</b> of {FULL_GRADE}</p>}
      <ol className="hw-criteria">
        {criteria.map((c) => {
          const l = byId.get(c.id);
          return (
            <li key={c.id}>
              <span className="hw-crit">
                <b dir="auto">{c.label}</b>
                {l && l.points === null && <span className={`tag hw-level hw-${l.level}`}>{LEVEL_LABEL[l.level]}</span>}
                {c.maxPoints !== null && (
                  <span className="tag hw-level num">{l ? `${l.points} of ${c.maxPoints}` : `${c.maxPoints} points`}</span>
                )}
              </span>
              {l?.evidence && <q dir="auto">{l.evidence}</q>}
              {l?.feedback && <p dir="auto">{l.feedback}</p>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Anonymised counts per Criterion and common mistakes: no names, no anyone's work. */
function ClassSummarySection({ summary }: { summary: NonNullable<StudentAssignmentView["classSummary"]> }) {
  return (
    <section className="hw-review" aria-label="Class summary">
      <h2 className="st-h2">Class summary</h2>
      <ul>
        {summary.counts.map((c) => (
          <li key={c.criterionId}>
            <b dir="auto">{c.label}</b>
            <span className="hw-counts">
              {LEVEL_LABEL["not-yet"]} {c.notYet} · {LEVEL_LABEL.partly} {c.partly} · {LEVEL_LABEL.secure} {c.secure}
            </span>
          </li>
        ))}
      </ul>
      {summary.commonMistakes.length > 0 && (
        <>
          <h3 className="st-h3">Common mistakes</h3>
          <ul className="hw-mistakes">
            {summary.commonMistakes.map((m) => <li key={m} dir="auto">{m}</li>)}
          </ul>
        </>
      )}
    </section>
  );
}

/**
 * Ask for or offer help per Criterion (named, with the Student's own level), then the outcome
 * of the Help match.
 */
function HelpSection({
  assignmentId,
  help,
  levels,
  matchDeadline,
}: {
  assignmentId: string;
  help: StudentAssignmentView["help"];
  levels: Levels;
  matchDeadline: string | null;
}) {
  const levelOf = new Map(levels.map((l) => [l.criterionId, l.level]));
  const client = useQueryClient();
  const act = useMutation({
    mutationFn: async ({ criterionId, kind }: { criterionId: number; kind: "request" | "offer" }) => {
      const route = api.api.student.assignments[":assignmentId"].help[":criterionId"][kind];
      return ok(await route.$post({ param: { assignmentId, criterionId: String(criterionId) } }));
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["student", "assignment", Number(assignmentId)] }),
  });
  return (
    <section className="hw-review" aria-label="Help">
      <h2 className="st-h2">Help</h2>
      {matchDeadline && help.some((h) => ["can-ask", "can-offer", "asked", "offered"].includes(h.state.kind)) && (
        <p className="bd-when">You’ll be matched by <Time at={matchDeadline} format="weekday" />. Nobody sees anyone’s level.</p>
      )}
      <ul>
        {help.map((h) => {
          const s = h.state;
          const level = levelOf.get(h.criterionId);
          return (
            <li key={h.criterionId} className="hw-help">
              <b dir="auto">{h.label}{level && ` · ${LEVEL_LABEL[level]}`}</b>
              {s.kind === "can-ask" && (
                <button className="btn primary" disabled={act.isPending} onClick={() => act.mutate({ criterionId: h.criterionId, kind: "request" })}>
                  Ask for help
                </button>
              )}
              {s.kind === "can-offer" && (
                <button className="btn primary" disabled={act.isPending} onClick={() => act.mutate({ criterionId: h.criterionId, kind: "offer" })}>
                  Offer to help
                </button>
              )}
              {s.kind === "asked" && <span>Asked. You’ll hear who can help after the match.</span>}
              {s.kind === "offered" && <span>Offered. You’ll hear who you’re helping after the match.</span>}
              {s.kind === "paired" && <span role="status" dir="auto">You and {s.with.join(" and ")} are matched for {h.label}.</span>}
              {s.kind === "no-helper" && <span role="status">No Helper this time. Ask your Lecturer.</span>}
              {s.kind === "thanks" && <span role="status" dir="auto">Thank you for offering. Nobody needed a Helper for {h.label} this time.</span>}
            </li>
          );
        })}
      </ul>
      {act.error && <p className="err">{act.error.message}</p>}
    </section>
  );
}
