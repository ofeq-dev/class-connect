import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { ErrorPage, Page } from "../ui/Page";
import { Actions } from "../ui/Dialog";
import { Field } from "../ui/fields";
import { FileDrop } from "../ui/FileDrop";
import { Plate, Tag } from "../ui/marks";
import { applyFormat, FORMATS, type Format } from "../markdown/format";
import { api, ok } from "../api";
import { Time } from "../Time";
import { SummaryView } from "../markdown/SummaryView";
import { formatDate, SUMMARY_STATE_LABEL, useCourse, useCourseLive, useSummary } from "./queries";
import { useConfirm } from "../ui/confirm";
import { AccountMenu, CourseMenu } from "./menus";

/**
 * The Session summary screen (lavender), minimal: Transcript upload, Generate, the
 * "Summarising…" and failed states, the Markdown editor with a live preview, Save, and the
 * version list with Restore and Publish, and the published version's translations with a
 * language switcher, per-language status and an editor without history.
 */
export function SummaryPage() {
  const confirm = useConfirm();
  const { courseId = "", sessionId = "" } = useParams();
  useCourseLive(courseId);
  const course = useCourse(courseId);
  const summary = useSummary(courseId, sessionId);
  const client = useQueryClient();
  const routes = api.api.lecturer.courses[":courseId"].sessions[":sessionId"];
  const param = { courseId, sessionId };
  const session = useQuery({
    queryKey: ["session", Number(sessionId)],
    queryFn: async () => ok(await routes.$get({ param })),
  });
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ["summary", Number(sessionId)] }),
      client.invalidateQueries({ queryKey: ["summaries"] }),
    ]);

  const [warning, setWarning] = useState<string | null>(null);
  const [pasted, setPasted] = useState("");
  const upload = useMutation({
    mutationFn: async (input: { text: string; fileName: string | undefined }) =>
      ok(await routes.summary.transcript.$post({ param, json: input })),
    onSuccess: (r) => {
      setWarning(r.warning);
      setPasted("");
      return refresh();
    },
  });
  const generate = useMutation({
    mutationFn: async () => ok(await routes.summary.generate.$post({ param })),
    onSuccess: refresh,
  });
  const retry = useMutation({
    mutationFn: async () => ok(await routes.summary.retry.$post({ param })),
    onSuccess: refresh,
  });

  // The editor holds the newest version until the Lecturer types; null means "not edited".
  const [edited, setEdited] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async (markdown: string) => ok(await routes.summary.versions.$post({ param, json: { markdown } })),
    onSuccess: () => {
      setEdited(null);
      return refresh();
    },
  });
  const versionRoutes = routes.summary.versions[":versionId"];
  const restore = useMutation({
    mutationFn: async (versionId: number) =>
      ok(await versionRoutes.restore.$post({ param: { ...param, versionId: String(versionId) } })),
    onSuccess: () => {
      setEdited(null);
      return refresh();
    },
  });
  const publish = useMutation({
    mutationFn: async (versionId: number) =>
      ok(await versionRoutes.publish.$post({ param: { ...param, versionId: String(versionId) } })),
    onSuccess: refresh,
  });

  async function chooseFile(file: File | undefined) {
    if (file) upload.mutate({ text: await file.text(), fileName: file.name });
  }

  const data = summary.data;
  const latest = data?.versions[0];
  const missing = course.error ?? session.error;
  if (missing) {
    return course.error
      ? <ErrorPage error={course.error} backTo="/lecturer" backLabel="Your Courses" />
      : <ErrorPage error={missing} backTo={`/lecturer/courses/${courseId}`} backLabel={course.data?.name ?? "The Course"} />;
  }
  const busy = data?.state === "summarising";

  return (
    <Page title={["Session summary", session.data && `${formatDate(session.data.date)} ${session.data.start}`, course.data?.name]}>
      <header className="top">
        <div className="top-stack">
          <Link className="crumb" to={`/lecturer/courses/${courseId}`}>← {course.data?.name ?? "Course"}</Link>
          <div className="title-row">
            <h1 className="title">
              Session summary{session.data && ` · ${formatDate(session.data.date)} ${session.data.start}`}
            </h1>
            {data && <Tag todo={data.state === "draft"} go={data.state === "published"}>{SUMMARY_STATE_LABEL[data.state]}</Tag>}
          </div>
        </div>
        <CourseMenu courseId={courseId} />
        <AccountMenu />
      </header>
      {summary.error && <p className="error" role="alert">{summary.error.message}</p>}

      <div className="sum-layout">
        <div className="sum-main">
          <section className="rack" aria-labelledby="draft-h" aria-busy={summary.isPending || undefined}>
            <Plate title={<span id="draft-h">Draft</span>}>
              {/* Regenerating is offered only once a different Transcript is uploaded (canGenerate). */}
              {data?.canGenerate && data.state !== "failed" && (
                <button
                  className="btn primary"
                  disabled={generate.isPending}
                  onClick={async () => {
                    if (
                      !latest ||
                      (await confirm({
                        title: "Generate a new draft?",
                        body: "It's made from the new Transcript and added as a new version; nothing is lost.",
                        action: "Generate draft",
                        tone: "primary",
                      }))
                    ) {
                      generate.mutate();
                    }
                  }}
                >
                  {latest ? "Generate from the new Transcript" : "Generate"}
                </button>
              )}
            </Plate>
            <div className="pad stack">
            {data && !data.transcript && <p className="empty">Upload a Transcript to generate a summary.</p>}
            {busy && <p role="status"><b>Summarising…</b> <span className="muted">This can take a few minutes.</span></p>}
            {data?.state === "failed" && (
              <div className="report has-problems" role="alert">
                <b>The summary couldn't be made.</b>
                <span>{data.error}</span>
                <div className="row">
                  <button className="btn" disabled={retry.isPending} onClick={() => retry.mutate()}>Retry</button>
                </div>
              </div>
            )}
            {generate.error && <p className="error">{generate.error.message}</p>}
            {retry.error && <p className="error">{retry.error.message}</p>}
            {(latest || data?.transcript) && !busy && (
              <Editor
                markdown={edited ?? latest?.markdown ?? ""}
                onChange={setEdited}
                saving={save.isPending}
                dirty={edited !== null && edited !== (latest?.markdown ?? "")}
                onSave={() => edited !== null && save.mutate(edited)}
                onDiscard={() => setEdited(null)}
              />
            )}
            {save.error && <p className="error" role="alert">{save.error.message}</p>}
            </div>
          </section>

          {data && data.translations.length > 0 && (
            <Translations courseId={courseId} sessionId={sessionId} translations={data.translations} onChange={refresh} />
          )}
        </div>
        <aside className="sum-side">
          <section className="rack" aria-labelledby="transcript-h">
            <Plate title={<span id="transcript-h">Transcript</span>} />
            <div className="pad stack">
              <FileDrop
                name="Transcript file"
                button="Choose file…"
                accept=".vtt,.txt,text/vtt,text/plain"
                disabled={upload.isPending}
                hint="A Zoom .vtt or a .txt file. A new upload replaces the old one, and a different Transcript can be summarised again."
                sample="00:12:05.000 --> 00:12:09.000"
                onFile={(file) => void chooseFile(file)}
              />
              <Field label="Or paste it">
                {(a11y) => <textarea {...a11y} dir="auto" rows={4} value={pasted} onChange={(e) => setPasted(e.target.value)} />}
              </Field>
              <Actions start>
                <button
                  className="btn"
                  disabled={!pasted.trim() || upload.isPending}
                  onClick={() => upload.mutate({ text: pasted, fileName: undefined })}
                >
                  Use pasted text
                </button>
              </Actions>
              {upload.isPending && <p role="status">Uploading…</p>}
              {upload.error && <p className="error" role="alert">{upload.error.message}</p>}
              {warning && <p className="report has-problems" role="status">{warning}</p>}
              {data?.transcript && (
                <details className="transcript-box">
                  <summary className="meta">
                    {data.transcript.fileName ?? "Pasted text"} · {data.transcript.text.split("\n").length} lines
                    {!data.transcript.hasTimestamps && " · no timestamps"}
                  </summary>
                  <pre className="transcript" dir="auto" tabIndex={0} aria-label="Transcript">{data.transcript.text}</pre>
                </details>
              )}
            </div>
          </section>

          {data && data.versions.length > 0 && (
            <section className="rack" aria-labelledby="versions-h">
              <Plate title={<span id="versions-h">Versions</span>} />
              <div className="pad stack">
              <p className="meta">
                {data.publishedVersionId
                  ? "Students see the published version only, until you publish another."
                  : "Students see nothing until you publish a version."}
              </p>
              <ul className="versions" aria-label="Versions">
                {data.versions.map((v) => {
                  const isPublished = v.id === data.publishedVersionId;
                  return (
                    <li key={v.id}>
                      <span className="v-what">
                        <b className="num">Version {v.number}</b>
                        <span className="meta num">
                          {v.author === "ai" ? "AI" : "Lecturer"}, <Time at={v.createdAt} format="instant" />
                        </span>
                      </span>
                      {isPublished && <Tag go>Published</Tag>}
                      <span className="v-act">
                      {v.id !== latest?.id && (
                        <button
                          className="btn sm"
                          aria-label={`Restore version ${v.number}`}
                          disabled={restore.isPending}
                          onClick={async () => {
                            if (
                              edited === null ||
                              (await confirm({
                                title: `Restore version ${v.number}?`,
                                body: "Your unsaved edit is discarded.",
                                action: "Discard edit and restore",
                              }))
                            ) {
                              restore.mutate(v.id);
                            }
                          }}
                        >
                          Restore
                        </button>
                      )}
                      {!isPublished && (
                        <button
                          className="btn sm primary"
                          aria-label={`Publish version ${v.number}`}
                          disabled={publish.isPending}
                          onClick={async () => {
                            const yes = await confirm({
                              title: `Publish version ${v.number}?`,
                              body: data.translations.length
                                ? "Students will see it on their phones, and every translation is made again from it. Edits to the translations will be overwritten."
                                : "Students will see it on their phones.",
                              action: "Publish version",
                              tone: "primary",
                            });
                            if (yes) publish.mutate(v.id);
                          }}
                        >
                          Publish
                        </button>
                      )}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {restore.error && <p className="error" role="alert">{restore.error.message}</p>}
              {publish.error && <p className="error" role="alert">{publish.error.message}</p>}
              </div>
            </section>
          )}

        </aside>
      </div>
    </Page>
  );
}

/**
 * The Markdown source with a formatting toolbar, beside its live preview (rendered as Students
 * will see it; it scrolls, so it takes keyboard focus).
 */
function Editor(props: {
  markdown: string;
  onChange: (markdown: string) => void;
  saving: boolean;
  dirty: boolean;
  onSave: () => void;
  onDiscard: () => void;
  note?: string;
  /** Names the editor's fields when there are two on the screen ("Markdown, Hebrew"). */
  name?: string;
}) {
  const confirm = useConfirm();
  const area = useRef<HTMLTextAreaElement>(null);
  const suffix = props.name ? `, ${props.name}` : "";

  function format(kind: Format) {
    const el = area.current;
    if (!el) return;
    const next = applyFormat({ text: el.value, start: el.selectionStart, end: el.selectionEnd }, kind);
    props.onChange(next.text);
    // After React writes the new value, put the selection back where the change leaves it.
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(next.start, next.end);
    });
  }

  return (
    <>
      <div className="editor">
        <Field label={`Markdown${suffix}`}>
          {(a11y) => (
            <div className="md-box">
              <div className="md-tools" role="toolbar" aria-label={`Formatting${suffix}`} aria-controls={a11y.id}>
                {FORMATS.map((f) => (
                  <button key={f.kind} type="button" className={`md-tool md-${f.kind}`} onClick={() => format(f.kind)}>
                    {f.label}
                  </button>
                ))}
              </div>
              <textarea {...a11y} ref={area} dir="auto" rows={20} value={props.markdown} onChange={(e) => props.onChange(e.target.value)} />
            </div>
          )}
        </Field>
        <div className="field">
          <span aria-hidden="true">Preview</span>
          <div className="preview" tabIndex={0} role="region" aria-label={`Preview${suffix}`}>
            <SummaryView markdown={props.markdown} />
          </div>
        </div>
      </div>
      <div className="editor-foot">
        <span className="meta">{props.note ?? "Saving adds a new version; nothing is lost."}</span>
        <Actions>
          {props.dirty && (
            <button
              className="btn"
              onClick={async () => {
                const yes = await confirm({ title: "Discard your edit?", body: "Your unsaved changes are lost.", action: "Discard edit" });
                if (yes) props.onDiscard();
              }}
            >
              Discard edit
            </button>
          )}
          <button className="btn primary" disabled={!props.dirty || props.saving} onClick={props.onSave}>
            Save
          </button>
        </Actions>
      </div>
    </>
  );
}

const TRANSLATION_STATE_LABEL = { translating: "Translating…", failed: "Failed", done: "Ready" } as const;

type Translation = {
  language: string;
  state: keyof typeof TRANSLATION_STATE_LABEL;
  markdown: string | null;
  error: string | null;
  edited: boolean;
};

/** The published version's translations: a language switcher with each one's status, and its editor. */
function Translations(props: {
  courseId: string;
  sessionId: string;
  translations: Translation[];
  onChange: () => Promise<unknown>;
}) {
  const confirm = useConfirm();
  const [chosen, setChosen] = useState<string | null>(null);
  const current = props.translations.find((x) => x.language === chosen) ?? props.translations[0]!;
  const [edited, setEdited] = useState<string | null>(null);
  const routes = api.api.lecturer.courses[":courseId"].sessions[":sessionId"].summary.translations[":language"];
  const param = { courseId: props.courseId, sessionId: props.sessionId, language: current.language };
  const save = useMutation({
    mutationFn: async (markdown: string) => ok(await routes.$put({ param, json: { markdown } })),
    onSuccess: () => {
      setEdited(null);
      return props.onChange();
    },
  });
  const retry = useMutation({
    mutationFn: async () => ok(await routes.retry.$post({ param })),
    onSuccess: props.onChange,
  });

  async function choose(language: string) {
    if (
      edited === null ||
      (await confirm({ title: "Discard your edit?", body: "Your unsaved edit to this translation is lost.", action: "Discard edit" }))
    ) {
      setEdited(null);
      setChosen(language);
    }
  }

  return (
    <section className="rack" aria-labelledby="translations-h">
      <Plate title={<span id="translations-h">Translations</span>} />
      <div className="pad stack">
      <p className="meta">Made from the published version. Publishing again makes them afresh.</p>
      <div className="segs" role="group" aria-label="Translation language">
        {props.translations.map((x) => (
          <button key={x.language} type="button" aria-pressed={x.language === current.language} onClick={() => choose(x.language)}>
            {x.language} · {TRANSLATION_STATE_LABEL[x.state]}
            {x.edited && " · edited"}
          </button>
        ))}
      </div>
      {current.state === "translating" && <p role="status"><b>Translating…</b></p>}
      {current.state === "failed" && (
        <div className="report has-problems" role="alert">
          <b>This translation couldn't be made.</b>
          <span>{current.error}</span>
          <div className="row">
            <button className="btn" disabled={retry.isPending} onClick={() => retry.mutate()}>Retry</button>
          </div>
        </div>
      )}
      {current.markdown !== null && (
        <Editor
          key={current.language}
          markdown={edited ?? current.markdown}
          onChange={setEdited}
          saving={save.isPending}
          dirty={edited !== null && edited !== current.markdown}
          onSave={() => edited !== null && save.mutate(edited)}
          onDiscard={() => setEdited(null)}
          note="Saving replaces this translation; there is no history."
          name={current.language}
        />
      )}
      {save.error && <p className="error" role="alert">{save.error.message}</p>}
      {retry.error && <p className="error" role="alert">{retry.error.message}</p>}
      </div>
    </section>
  );
}
