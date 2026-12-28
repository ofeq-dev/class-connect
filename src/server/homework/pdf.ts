import { extractText, getDocumentProxy } from "unpdf";

/** The text of every page and how many there are, or null when the bytes aren't a PDF it can read. */
export async function readPdf(bytes: Uint8Array): Promise<{ text: string; pages: number } | null> {
  try {
    // pdf.js may take ownership of the buffer it's given, so it gets a copy.
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const { text, totalPages } = await extractText(pdf, { mergePages: true });
    return { text, pages: totalPages };
  } catch {
    return null;
  }
}
