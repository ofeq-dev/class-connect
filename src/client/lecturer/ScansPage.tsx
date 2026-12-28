import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { api, ok } from "../api";
import { base64 } from "../base64";
import { useConfirm } from "../ui/confirm";
import { Actions, Dialog } from "../ui/Dialog";
import { Field } from "../ui/fields";
import { FileDrop } from "../ui/FileDrop";
import { Plate, Stamp } from "../ui/marks";
import { ErrorPage, Page } from "../ui/Page";
import { plural } from "./course-page";
import { AccountMenu, CourseMenu } from "./menus";
import { useAssignment, useCourseLive } from "./queries";
import { readPages } from "./scan-pages";

export function useScans(courseId: string, assignmentId: string, enabled = true) {
  return useQuery({
    queryKey: ["scans", Number(assignmentId)],
    enabled,
    queryFn: async () =>
      ok(await api.api.lecturer.courses[":courseId"].assignments[":assignmentId"].scans.$get({ param: { courseId, assignmentId } })),
  });
}
type Scans = NonNullable<ReturnType<typeof useScans>["data"]>;
type ScanPage = Scans["pages"][number];

export const scanUrl = (courseId: string, assignmentId: string | number, scanId: number) =>
  `/api/lecturer/courses/${courseId}/assignments/${assignmentId}/scans/${scanId}/image`;

function useScanRoutes(courseId: string, assignmentId: string) {
  const client = useQueryClient();
  const routes = api.api.lecturer.courses[":courseId"].assignments[":assignmentId"].scans;
  const param = { courseId, assignmentId };
  const settle = (data: Scans) => client.setQueryData(["scans", Number(assignmentId)], data);
  const refetch = () => client.invalidateQueries({ queryKey: ["scans", Number(assignmentId)] });
  return { routes, param, settle, refetch };
}

/**
 * Scanned homework: add the pile, sort the few pages that couldn't be matched, look over the rest
 * and confirm. Until then the pages count for nothing.
 */
export function ScansPage() {
  const { courseId = "", assignmentId = "" } = useParams();
  useCourseLive(courseId);
  const assignment = useAssignment(courseId, assignmentId);
  const scans = useScans(courseId, assignmentId);
  const [open, setOpen] = useState<number | null>(null);
  const back = `/lecturer/courses/${courseId}/assignments/${assignmentId}`;
  if (assignment.error) return <ErrorPage error={assignment.error} backTo={back} backLabel="Assignment" />;
  const data = scans.data;
  const shown = data?.pages.find((p) => p.id === open);

  return (
    <Page title={["Scanned pages", assignment.data?.title]}>
      <header className="top">
        <div className="top-stack">
          <Link className="crumb" to={back}>← {assignment.data?.title ?? "Assignment"}</Link>
          <h1 className="title">Scanned pages</h1>
        </div>
        <CourseMenu courseId={courseId} />
        <AccountMenu />
      </header>
      <AddPile courseId={courseId} assignmentId={assignmentId} empty={data?.pages.length === 0} />
      {scans.error && <p className="error" role="alert">{scans.error.message}</p>}
      {data && data.pages.length > 0 && (
        <>
          <ToSort courseId={courseId} assignmentId={assignmentId} scans={data} onOpen={setOpen} />
          <Sorted courseId={courseId} assignmentId={assignmentId} scans={data} onOpen={setOpen} back={back} />
        </>
      )}
      <Dialog open={!!shown} onClose={() => setOpen(null)} title="Scanned page" wide>
        {shown && data && (
          <>
            <img className="scan-full" src={scanUrl(courseId, assignmentId, shown.id)} alt="The scanned page" />
            <PlaceForm key={shown.id} courseId={courseId} assignmentId={assignmentId} scans={data} page={shown} onDone={() => setOpen(null)} />
          </>
        )}
      </Dialog>
    </Page>
  );
}

type Progress = { done: number; blank: number; file: string; page: number; pages: number };

function AddPile({ courseId, assignmentId, empty }: { courseId: string; assignmentId: string; empty: boolean | undefined }) {
  const { routes, param, refetch } = useScanRoutes(courseId, assignmentId);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [result, setResult] = useState<{ done: number; blank: number } | null>(null);
  const stop = useRef(false);

  const add = useMutation({
    mutationFn: async (files: File[]) => {
      stop.current = false;
      setResult(null);
      let [done, blank] = [0, 0];
      try {
        for await (const r of readPages(files)) {
          if (stop.current) break;
          if (r.kind === "blank") blank++;
          else {
            const imageBase64 = await base64(r.read.image);
            await ok(await routes.$post({ param, json: { imageBase64, qr: r.read.qr ?? undefined } }));
            done++;
          }
          setProgress({ done, blank, file: r.file, page: r.page, pages: r.pages });
          if (done % 10 === 0) void refetch();
        }
      } finally {
        // Also after an error: the pages already added are kept, and it says how many.
        setProgress(null);
        setResult({ done, blank });
        await refetch();
      }
    },
  });

  return (
    <section className="rack" aria-labelledby="pile-h">
      <Plate title={<span id="pile-h">{empty === false ? "Add more pages" : "Add the pile"}</span>} />
      <div className="pad stack">
        {!add.isPending && (
          <FileDrop
            name="Scanned homework"
            button="Choose PDF or photos…"
            accept="application/pdf,.pdf,image/jpeg,image/png,image/webp"
            multiple
            hint="Scan the whole pile as one PDF, in any order, any way up. Pages printed from here are matched by their QR code, on this computer."
            onFiles={(files) => add.mutate(files)}
          />
        )}
        {add.isPending && (
          <div className="row">
            <p role="status" className="grow num">
              {progress
                ? `Reading ${progress.file}: page ${progress.page} of ${progress.pages}. ${plural(progress.done, "page")} added.`
                : "Reading the first page…"}
            </p>
            <button type="button" className="btn" onClick={() => (stop.current = true)}>Stop</button>
          </div>
        )}
        {add.isPending && <p className="hint">Keep this page open until it’s done.</p>}
        {add.error && <p className="error" role="alert">{add.error.message}</p>}
        {result && (
          <p role="status" className="num">
            <b>{plural(result.done, "page")} added.</b>
            {result.blank > 0 && ` ${plural(result.blank, "blank page")} left out. If one had faint writing on it, scan it darker and add it again.`}
          </p>
        )}
      </div>
    </section>
  );
}

const PROBLEM: Record<NonNullable<ScanPage["problem"]>, string> = {
  "no-code": "No QR code was found on this page.",
  "unknown-code": "Its QR code isn’t known here. It may be from another copy of Class Connect.",
  "other-assignment": "It’s from another Assignment",
  repeat: "This page is here twice. Delete one, or say whose it really is.",
};

/** The pages that need the Lecturer, first and big enough to read the name on. */
function ToSort({ courseId, assignmentId, scans, onOpen }: { courseId: string; assignmentId: string; scans: Scans; onOpen: (id: number) => void }) {
  const problems = scans.pages.filter((p) => p.problem !== null);
  if (problems.length === 0) return null;
  return (
    <section className="rack" aria-labelledby="sort-h">
      <Plate title={<span id="sort-h">Whose are these?</span>}>
        <span className="tag todo num">{plural(problems.length, "page")} to sort</span>
      </Plate>
      <ul className="scan-sort">
        {problems.map((p) => (
          <li key={p.id}>
            <button type="button" className="scan-thumb big" onClick={() => onOpen(p.id)}>
              <img src={scanUrl(courseId, assignmentId, p.id)} alt="" loading="lazy" />
              <span className="vh">Open this page</span>
            </button>
            <div className="stack">
              <p>
                {PROBLEM[p.problem!]}
                {p.otherAssignment && <>, <b dir="auto">{p.otherAssignment}</b></>}
                {p.problem === "other-assignment" && "."}
                {p.suggestedEntryId !== null && " It came right after the Student chosen here, so it may be the other side."}
              </p>
              <PlaceForm key={`${p.id}-${p.problem}`} courseId={courseId} assignmentId={assignmentId} scans={scans} page={p} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Whose page it is and which; or delete it. */
function PlaceForm(props: { courseId: string; assignmentId: string; scans: Scans; page: ScanPage; onDone?: () => void }) {
  const { page, scans } = props;
  const { routes, param, settle } = useScanRoutes(props.courseId, props.assignmentId);
  const confirm = useConfirm();
  const [student, setStudent] = useState(String(page.rosterEntryId ?? page.suggestedEntryId ?? ""));
  const nextMissing = (id: string) => scans.students.find((s) => String(s.rosterEntryId) === id)?.missing[0];
  const [number, setNumber] = useState(String(page.page ?? nextMissing(student) ?? 1));
  const scan = { ...param, scanId: String(page.id) };
  const done = (data: Scans) => {
    settle(data);
    props.onDone?.();
  };
  const place = useMutation({
    mutationFn: async () => ok(await routes[":scanId"].$patch({ param: scan, json: { rosterEntryId: Number(student), page: Number(number) } })),
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: async () => ok(await routes[":scanId"].$delete({ param: scan })), onSuccess: done });
  function submit(e: FormEvent) {
    e.preventDefault();
    if (student) place.mutate();
  }
  return (
    <form className="scan-place" noValidate onSubmit={submit}>
      <Field label="Student">
        {(a11y) => (
          <select
            {...a11y}
            value={student}
            onChange={(e) => {
              setStudent(e.target.value);
              if (page.page === null) setNumber(String(nextMissing(e.target.value) ?? 1));
            }}
          >
            <option value="">Choose a Student</option>
            {scans.students.map((s) => <option key={s.rosterEntryId} value={s.rosterEntryId}>{s.name}</option>)}
          </select>
        )}
      </Field>
      <Field label="Page">
        {(a11y) => (
          <select {...a11y} value={number} onChange={(e) => setNumber(e.target.value)}>
            {Array.from({ length: 10 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
          </select>
        )}
      </Field>
      <button type="submit" className="btn primary" disabled={!student || place.isPending}>Save</button>
      <button
        type="button"
        className="btn del"
        disabled={remove.isPending}
        onClick={async () => {
          if (await confirm({ title: "Delete this page?", body: "Only the scan is deleted. You can scan the paper again.", action: "Delete page" })) remove.mutate();
        }}
      >
        Delete page
      </button>
      {(place.error ?? remove.error) && <p className="error" role="alert">{(place.error ?? remove.error)!.message}</p>}
    </form>
  );
}

function Sorted(props: { courseId: string; assignmentId: string; scans: Scans; onOpen: (id: number) => void; back: string }) {
  const { scans } = props;
  const { routes, param, settle } = useScanRoutes(props.courseId, props.assignmentId);
  const confirm = useConfirm();
  const right = useMutation({ mutationFn: async () => ok(await routes.confirm.$post({ param })), onSuccess: settle });
  const clear = useMutation({ mutationFn: async () => ok(await routes.$delete({ param })), onSuccess: settle });
  const problems = scans.pages.filter((p) => p.problem !== null).length;
  const of = (id: number) => scans.pages.filter((p) => p.rosterEntryId === id).sort((a, b) => (a.page ?? 0) - (b.page ?? 0));
  const here = scans.students.filter((s) => of(s.rosterEntryId).length > 0);
  const absent = scans.students.filter((s) => of(s.rosterEntryId).length === 0);
  const gaps = here.filter((s) => s.missing.length > 0).length;

  return (
    <section className="rack" aria-labelledby="sorted-h">
      <Plate title={<span id="sorted-h">Sorted</span>}>
        <span className="meta num">{here.length} of {plural(scans.students.length, "Student")}</span>
      </Plate>
      <div className="pad stack">
        {absent.length > 0 && (
          <p><b className="num">Nothing from {absent.length}:</b> <span dir="auto">{absent.map((s) => s.name).join(", ")}</span></p>
        )}
        {gaps > 0 && <p className="num"><b>{plural(gaps, "Student has", "Students have")} a page missing.</b> You can go on without it.</p>}
        <ul className="scan-students">
          {here.map((s) => (
            <li key={s.rosterEntryId}>
              <h3 dir="auto">{s.name}</h3>
              <div className="scan-row">
                {of(s.rosterEntryId).map((p) => (
                  <button key={p.id} type="button" className="scan-thumb" onClick={() => props.onOpen(p.id)}>
                    <img src={scanUrl(props.courseId, props.assignmentId, p.id)} alt="" loading="lazy" />
                    <span className="num"><span className="vh">{s.name}, </span>Page {p.page}</span>
                  </button>
                ))}
                {s.missing.map((n) => <span key={n} className="tag todo num">Page {n} missing</span>)}
              </div>
            </li>
          ))}
        </ul>
        {(right.error ?? clear.error) && <p className="error" role="alert">{(right.error ?? clear.error)!.message}</p>}
        <Actions>
          <button
            type="button"
            className="btn del"
            disabled={clear.isPending}
            onClick={async () => {
              const yes = await confirm({
                title: `Delete all ${plural(scans.pages.length, "scanned page")}?`,
                body: "The pictures are deleted from the server. Work already typed in from them stays.",
                action: "Delete all scans",
              });
              if (yes) clear.mutate();
            }}
          >
            Delete all scans
          </button>
          {scans.confirmed ? (
            <>
              <Stamp>Confirmed</Stamp>
              <Link className="btn primary" to={props.back}>Back to the Assignment</Link>
            </>
          ) : (
            <button
              type="button"
              className="btn primary"
              disabled={problems > 0 || right.isPending}
              aria-describedby={problems > 0 ? "sort-first" : undefined}
              onClick={() => right.mutate()}
            >
              These are right
            </button>
          )}
        </Actions>
        {problems > 0 && <p id="sort-first" className="hint">Sort the {plural(problems, "page")} above first.</p>}
      </div>
    </section>
  );
}

/** A Student's confirmed pages beside their text, while it's typed in or reviewed. */
export function ScanStrip({ courseId, assignmentId, scans, rosterEntryId }: { courseId: string; assignmentId: number; scans: Scans | undefined; rosterEntryId: number }) {
  const pages = (scans?.pages ?? [])
    .filter((p) => p.confirmed && p.rosterEntryId === rosterEntryId)
    .sort((a, b) => (a.page ?? 0) - (b.page ?? 0));
  if (!pages.length) return null;
  return (
    <div className="scan-strip" tabIndex={0} role="region" aria-label="Scanned pages">
      {pages.map((p) => (
        <a key={p.id} href={scanUrl(courseId, assignmentId, p.id)} target="_blank" rel="noreferrer">
          <img src={scanUrl(courseId, assignmentId, p.id)} alt={`Page ${p.page}. Opens full size in a new tab`} />
        </a>
      ))}
    </div>
  );
}
