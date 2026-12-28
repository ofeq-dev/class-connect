/** A printed homework sheet's QR code: which Student's sheet, and which page of it (#132). */

/** No I, L, O or U, so a code read out or typed isn't misread. */
export const SHEET_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const SHEET_CODE_LENGTH = 12;
export const MAX_SHEET_PAGES = 10;

const PAYLOAD = new RegExp(`^CC-([${SHEET_ALPHABET}]{${SHEET_CODE_LENGTH}})-([1-9]\\d?)$`);

/**
 * What the QR code says. It isn't a link and names nobody: a phone that scans it shows only this.
 * Capitals, digits and hyphens keep the QR code small, so its squares print large.
 */
export const sheetPayload = (code: string, page: number) => `CC-${code}-${page}`;

/** The code and page in a scanned QR code, or null when it isn't one of these. */
export function readSheetPayload(text: string): { code: string; page: number } | null {
  const m = PAYLOAD.exec(text.trim());
  return m ? { code: m[1]!, page: Number(m[2]) } : null;
}
