import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { sheetPayload } from "../../shared/sheet";
import { api, ApiError, ok } from "../api";
import { Field } from "../ui/fields";
import { ErrorPage, Page } from "../ui/Page";
import { qrModules } from "../ui/qr";
import { useAssignment, useCourse } from "./queries";
import { isFreeWriting, paginate, sheetBlocks } from "./sheet-layout";

/**
 * Prints the homework: a copy for each Student with their name, the page number and a QR code that
 * says whose it is when it's scanned back in (#132). The page is the Lecturer's own PDF, shrunk to
 * leave a strip at the top, or the instructions typeset with lines to write on. On screen it shows
 * the first Student's copy; the rest are there for the printer.
 */
export function SheetsPage() {
  const { courseId = "", assignmentId = "" } = useParams();
  const course = useCourse(courseId);
  const assignment = useAssignment(courseId, assignmentId);
  const param = { courseId, assignmentId };
  const codes = useQuery({
    queryKey: ["sheet-codes", Number(assignmentId)],
    queryFn: async () => ok(await api.api.lecturer.courses[":courseId"].assignments[":assignmentId"]["sheet-codes"].$post({ param })),
    // The Roster may have changed since the last print.
    staleTime: 0,
  });
  const [who, setWho] = useState("all");
  const [lines, setLines] = useState(3);
  const data = assignment.data;
  const pdf = usePdfPages(data?.sheet ? `/api/lecturer/courses/${courseId}/assignments/${assignmentId}/sheet` : null);
  const typed = useTypedPages(data && !data.sheet ? data.instructions : null, lines);
  const back = `/lecturer/courses/${courseId}/assignments/${assignmentId}`;
  if (assignment.error) return <ErrorPage error={assignment.error} backTo={back} backLabel="Assignment" />;

  const pages = data?.sheet ? pdf.pages : typed.pages;
  const students = (codes.data ?? []).filter((s) => who === "all" || String(s.rosterEntryId) === who);
  const error = codes.error ?? pdf.error;
  const nothing = data && !data.sheet && !data.instructions.trim();
  const ready = !!pages && !!codes.data && students.length > 0 && !nothing;

  return (
    <Page title={["Print homework", data?.title]}>
      <header className="top no-print">
        <div className="top-stack">
          <Link className="crumb" to={back}>← {data?.title ?? "Assignment"}</Link>
          <h1 className="title">Print homework</h1>
          {ready && (
            <p className="meta num" role="status">
              {students.length} {students.length === 1 ? "Student" : "Students"}, {pages.length} {pages.length === 1 ? "page" : "pages"} each.
            </p>
          )}
        </div>
        <button type="button" className="btn primary" disabled={!ready} onClick={() => window.print()}>Print</button>
      </header>
      <section className="rack no-print" aria-busy={(!ready && !error && !nothing && codes.data?.length !== 0) || undefined}>
        <div className="pad stack">
          {error && <p className="error" role="alert">{error.message}</p>}
          {nothing && <p className="empty">Nothing to print yet: write the questions, or add a PDF, in Edit Assignment.</p>}
          {codes.data?.length === 0 && <p className="empty">No Students yet: add their names first.</p>}
          <div className="sheet-options">
            <Field label="Print for">
              {(a11y) => (
                <select {...a11y} value={who} onChange={(e) => setWho(e.target.value)}>
                  <option value="all">Everyone</option>
                  {codes.data?.map((s) => <option key={s.rosterEntryId} value={s.rosterEntryId}>{s.name}</option>)}
                </select>
              )}
            </Field>
            {data && !data.sheet && !isFreeWriting(data.instructions) && (
              <Field label="Lines after each question">
                {(a11y) => (
                  <select {...a11y} value={lines} onChange={(e) => setLines(Number(e.target.value))}>
                    {[0, 1, 2, 3, 4, 6, 8, 10].map((n) => <option key={n} value={n}>{n === 0 ? "None" : n}</option>)}
                  </select>
                )}
              </Field>
            )}
          </div>
          <p className="hint">
            Print on A4 at 100%, not “fit to page”. The QR code says whose sheet it is when you scan it back in, so keep it
            clean. It has no name or details in it.
          </p>
        </div>
      </section>
      {typed.measure}
      {ready && (
        <div className="sheets" tabIndex={0} role="region" aria-label="Preview">
          {students.map((s) => (
            <div className="sheet-set" key={s.rosterEntryId}>
              {pages.map((content, i) => (
                <article className="sheet-page" key={i}>
                  <header>
                    <div>
                      <b dir="auto">{s.name}</b>
                      <span dir="auto">{course.data?.name} · {data!.title}</span>
                      <span className="num">Page {i + 1} of {pages.length}</span>
                    </div>
                    <SheetQr text={sheetPayload(s.code, i + 1)} />
                  </header>
                  {content}
                </article>
              ))}
            </div>
          ))}
        </div>
      )}
    </Page>
  );
}

function SheetQr({ text }: { text: string }) {
  const { size, path } = useMemo(() => qrModules(text), [text]);
  return (
    <svg className="sheet-qr" viewBox={`-4 -4 ${size + 8} ${size + 8}`} shapeRendering="crispEdges" role="img" aria-label="QR code for this sheet">
      <path d={path} fill="#000" />
    </svg>
  );
}

/** Sharp enough for print, without making a page of a few MB. */
const PRINT_DPI = 200;

/** Each page of the Lecturer's PDF as a picture. The PDF reader is loaded only here. */
function usePdfPages(url: string | null): { pages: ReactNode[] | null; error: Error | null } {
  const query = useQuery({
    queryKey: ["sheet-pdf", url],
    enabled: url !== null,
    // A new PDF at the same address is read afresh.
    staleTime: 0,
    gcTime: 0,
    queryFn: async () => {
      const res = await fetch(url!);
      if (!res.ok) throw new ApiError(res.status, "sheet", "Couldn’t open the PDF. Try again.");
      const { getDocumentProxy } = await import("unpdf");
      const doc = await getDocumentProxy(new Uint8Array(await res.arrayBuffer()));
      const images: string[] = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        const viewport = page.getViewport({ scale: PRINT_DPI / 72 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport }).promise;
        const image = canvas.toDataURL("image/png");
        // Decoded now, so Print can't run before the picture is there.
        await Object.assign(new Image(), { src: image }).decode();
        images.push(image);
      }
      return images;
    },
  });
  const pages = useMemo(
    () => query.data?.map((src, i) => <img key={i} className="sheet-pdf" src={src} alt={`Page ${i + 1} of your PDF`} />) ?? null,
    [query.data],
  );
  return { pages, error: query.error };
}

function Block({ text, lines }: { text: string; lines: number }) {
  return (
    <div className="sheet-block">
      <p dir="auto">{text}</p>
      {Array.from({ length: lines }, (_, i) => <i key={i} className="sheet-line" />)}
    </div>
  );
}

/** The instructions typeset as pages: every block is measured off screen, then put on a page whole. */
function useTypedPages(text: string | null, lines: number): { pages: ReactNode[] | null; measure: ReactNode } {
  const blocks = useMemo(() => (text === null ? [] : sheetBlocks(text, lines)), [text, lines]);
  const box = useRef<HTMLDivElement>(null);
  const [fonts, setFonts] = useState(false);
  const [breaks, setBreaks] = useState<{ blocks: typeof blocks; pages: number[][] } | null>(null);
  // Measured in the fonts it prints in.
  useEffect(() => {
    void document.fonts.ready.then(() => setFonts(true));
  }, []);
  useLayoutEffect(() => {
    if (!fonts || text === null || !box.current) return;
    const heights = [...box.current.querySelectorAll<HTMLElement>(".sheet-block")].map((b) => b.getBoundingClientRect().height);
    setBreaks({ blocks, pages: paginate(heights, box.current.getBoundingClientRect().height) });
  }, [fonts, blocks, text]);

  const free = text !== null && isFreeWriting(text);
  const pages =
    breaks && breaks.blocks === blocks
      ? breaks.pages.map((ids, p) => (
          <div className="sheet-body" key={p}>
            {ids.map((i) => <Block key={i} {...blocks[i]!} />)}
            {free && p === breaks.pages.length - 1 && <div className="sheet-rest" />}
          </div>
        ))
      : null;
  return {
    pages,
    measure: text !== null && (
      <div className="sheet-measure no-print" aria-hidden="true">
        <div className="sheet-body" ref={box}>{blocks.map((b, i) => <Block key={i} {...b} />)}</div>
      </div>
    ),
  };
}
