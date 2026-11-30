/*
 * Screens use GLOSSARY.md's words (#86): no UI text in src/client may use a word from an _Avoid_
 * list. "UI text" is JSX text plus string and template literals, except those that are clearly code:
 * imports, non-UI JSX attributes (className, href, …) and identifier-like strings (no capital letter
 * and no space, such as "waiting" or "student"). Comments are never scanned.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
const CLIENT = join(ROOT, "src", "client");

/**
 * _Avoid_ entries the scan skips, each with why. Entries with a "(as …)" qualifier are skipped
 * too: whether they are wrong depends on the sense, which a word search can't tell.
 */
const EXEMPT: Record<string, string> = {
  answer: "A Poll's choices are its answers (GLOSSARY: Poll); only a Vote or a Submission must not be called one.",
  upload: "The Lecturer uploads a Transcript (GLOSSARY: Transcript); only a Submission must not be called one.",
  mark: "Manual mark is a glossary term; only a Check-in or a Criterion's level must not be called a mark.",
  "sign-in": "The Lecturer signs in (GLOSSARY: Lecturer ID); only a Check-in must not be called a sign-in.",
  question: "A Poll is a question (GLOSSARY: Poll); only a Comment or a Criterion must not be called one.",
  reset: "The Lecturer resets a Claim (GLOSSARY: Claim reset); only a Poll's Restart must not be called a reset.",
  // #85 renames Release to Share reviews in the Assignment / Review screens; it drops these two.
  release: "#85",
  publish: "#85",
};

/** Glossary phrases that contain an _Avoid_ word but are fine as they are. */
const ALLOWED_PHRASES = [/\bQR codes?\b/gi, /\bClass Connect\b/g, /\bclass summary\b/gi];

/**
 * Hits that are code, or wording another issue owns: [file under src/client, _Avoid_ term, why].
 * The issue that rewrites a screen removes its rows.
 */
const ALLOWLIST: [string, string, string][] = [
  ["markdown/render.ts", "code", "CSS selectors for the <code> element"],
  ["lecturer/ReviewRun.tsx", "Feedback", "A Review has feedback per Criterion (GLOSSARY: Review)"],
  ["lecturer/ReviewRun.tsx", "waiting", "#85 owns the review run's wording"],
  ["lecturer/ReviewRun.tsx", "pairs", "#85: similar Submissions, not Help matches"],
  ["lecturer/ReleasePanel.tsx", "pairs", "#85 owns the Help match wording"],
  ["student/AssignmentPage.tsx", "pairs", "#85 owns the Help match wording"],
  ["student/AssignmentPage.tsx", "class", "#85 owns the Review wording"],
];

/** JSX attributes whose values are code, not words on screen. */
const CODE_ATTRIBUTES = new Set([
  "className", "key", "id", "href", "to", "type", "role", "name", "htmlFor", "rel", "target", "method",
  "autoComplete", "inputMode", "dir", "src", "path", "value", "form", "accept", "lang", "pattern", "format",
]);

interface AvoidTerm {
  term: string;
  pattern: RegExp;
}

export function avoidTerms(glossary: string): AvoidTerm[] {
  const terms = new Set<string>();
  for (const line of glossary.split("\n")) {
    const m = /^_Avoid_:\s*(.+)$/.exec(line.trim());
    if (!m) continue;
    for (const raw of m[1]!.split(",")) {
      const term = raw.trim().replace(/^"|"$/g, "");
      if (!term || term.includes("(")) continue;
      if (term.toLowerCase() in EXEMPT) continue;
      terms.add(term);
    }
  }
  return [...terms].map((term) => {
    // "Session 4" stands for any numbered Session.
    const body = term === "Session 4" ? "Session \\d+" : term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
    return { term, pattern: new RegExp(`\\b${body}(s|es)?\\b`, "i") };
  });
}

interface Text {
  file: string;
  line: number;
  text: string;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : [];
  });
}

const identifierLike = (s: string) => !/[A-Z\s]/.test(s);

/** Every piece of UI text in one source file. */
export function uiText(file: string, source: string): Text[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: Text[] = [];
  const add = (node: ts.Node, text: string) => {
    if (!text.trim() || identifierLike(text)) return;
    out.push({ file, line: sf.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: text.trim() });
  };
  const isCode = (node: ts.Node): boolean => {
    for (let p = node.parent; p; p = p.parent) {
      if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isExternalModuleReference(p)) return true;
      if (ts.isLiteralTypeNode(p)) return true;
      if (ts.isJsxAttribute(p)) {
        const name = p.name.getText(sf);
        return CODE_ATTRIBUTES.has(name) || name.startsWith("data-");
      }
      if (ts.isJsxExpression(p) || ts.isBlock(p)) return false;
    }
    return false;
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) add(node, node.text);
    else if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && !isCode(node)) add(node, node.text);
    else if (ts.isTemplateExpression(node) && !isCode(node)) {
      add(node, [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(" … "));
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

describe("UI text uses the glossary's words", () => {
  const terms = avoidTerms(readFileSync(join(ROOT, "GLOSSARY.md"), "utf8"));

  it("reads the _Avoid_ lists from GLOSSARY.md", () => {
    const names = terms.map((t) => t.term);
    expect(names).toEqual(expect.arrayContaining(["Held scan", "waiting", "message", "Session 4", "Teacher"]));
    expect(names).not.toContain("answer");
    expect(terms.find((t) => t.term === "Session 4")!.pattern.test("Session 12")).toBe(true);
  });

  it("finds an _Avoid_ word in JSX text and strings, but not in code or comments", () => {
    const found = uiText(
      "x.tsx",
      `// Held scan in a comment
       import { x } from "waiting";
       const a = <p className="message">Mine <b title="Held scan here">ok</b></p>;
       const b = { status: "waiting", label: "Waiting for approval" };`,
    ).map((t) => t.text);
    expect(found).toEqual(["Mine", "Held scan here", "Waiting for approval"]);
  });

  it("finds none in src/client", () => {
    const hits = sourceFiles(CLIENT).flatMap((path) =>
      uiText(path, readFileSync(path, "utf8")).flatMap(({ file, line, text }) => {
        const clean = ALLOWED_PHRASES.reduce((s, re) => s.replace(re, ""), text);
        const where = relative(CLIENT, file);
        return terms
          .filter((t) => t.pattern.test(clean))
          .filter((t) => !ALLOWLIST.some(([f, term]) => f === where && term.toLowerCase() === t.term.toLowerCase()))
          .map((t) => `${relative(ROOT, file)}:${line} "${t.term}" in “${text}”`);
      }),
    );
    expect(hits).toEqual([]);
  });
});
