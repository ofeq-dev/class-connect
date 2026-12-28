import type { SubmissionInput } from "../homework";

/** A Submission in a JSON body: pasted text, or a PDF as base64. The module checks what's in it. */
export const submissionBody = (b: Record<string, unknown>) => ({
  text: typeof b.text === "string" ? b.text : undefined,
  pdfBase64: typeof b.pdfBase64 === "string" ? b.pdfBase64 : undefined,
  fileName: typeof b.fileName === "string" ? b.fileName : "",
});

export function submissionInput({ text, pdfBase64, fileName }: ReturnType<typeof submissionBody>): SubmissionInput {
  return pdfBase64 !== undefined
    ? { pdf: new Uint8Array(Buffer.from(pdfBase64, "base64")), fileName }
    : { text: text ?? "" };
}
