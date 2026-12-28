/** How typed questions become printed pages: what gets ruled lines to write on, and where pages break. */

export interface SheetBlock {
  text: string;
  /** Ruled lines under it for the answer. */
  lines: number;
}

const QUESTION = /^\s*\d+\s*[.)]/;
/** "a) a cat", "ב. חתול": choices to circle, so the question needs no lines. */
const CHOICE = /^\s*[a-hA-Hא-ח]\s*[.)]/;
/** Longer text than this is split, so that no block is taller than a page. */
const MAX_BLOCK = 600;

function split(text: string): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > MAX_BLOCK) {
    const space = rest.lastIndexOf(" ", MAX_BLOCK);
    const at = space > 0 ? space : MAX_BLOCK;
    out.push(rest.slice(0, at));
    rest = rest.slice(at).trimStart();
  }
  return [...out, rest];
}

/**
 * The text as blocks that stay whole on a page. A numbered question takes the lines after it up to
 * the next question or empty line, and gets `lines` ruled lines unless it has choices to circle.
 */
export function sheetBlocks(text: string, lines: number): SheetBlock[] {
  const blocks: SheetBlock[] = [];
  let question: string[] | null = null;
  const endQuestion = () => {
    if (!question) return;
    const choices = question.filter((l) => CHOICE.test(l)).length >= 2;
    const parts = split(question.join("\n"));
    parts.forEach((p, i) => blocks.push({ text: p, lines: i === parts.length - 1 && !choices ? lines : 0 }));
    question = null;
  };
  for (const line of text.split(/\r?\n/)) {
    if (QUESTION.test(line)) {
      endQuestion();
      question = [line.trim()];
    } else if (!line.trim()) endQuestion();
    else if (question) question.push(line.trim());
    else blocks.push(...split(line.trim()).map((p) => ({ text: p, lines: 0 })));
  }
  endQuestion();
  return blocks;
}

/** Whether to rule the rest of the last page: when nothing in the text is a numbered question. */
export const isFreeWriting = (text: string) => !text.split(/\r?\n/).some((l) => QUESTION.test(l));

/** Which blocks go on each page, given each one's height. There is always at least one page. */
export function paginate(heights: readonly number[], pageHeight: number): number[][] {
  const pages: number[][] = [[]];
  let used = 0;
  heights.forEach((h, i) => {
    if (used + h > pageHeight && pages.at(-1)!.length > 0) {
      pages.push([]);
      used = 0;
    }
    pages.at(-1)!.push(i);
    used += h;
  });
  return pages;
}
