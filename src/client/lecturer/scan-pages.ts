/**
 * Reads a pile of scanned homework in the browser (#128): splits PDFs into pages, reads each page's
 * QR code, turns the page upright and leaves out blank backs. Nothing here goes to a server.
 */
import { readSheetPayload } from "../../shared/sheet";

/** Enough to read handwriting; most scanners make 200 or 300 dpi. */
const DPI = 200;
const MAX_SIDE = 2400;

export interface ReadPage {
  image: Blob;
  /** What its QR code says, if one of ours was found. */
  qr: string | null;
}

export type PageResult = { file: string; page: number; pages: number } & ({ kind: "page"; read: ReadPage } | { kind: "blank" });

/** How far the page is turned, from where the QR code's top edge points: 0 when upright, in radians. */
export const tilt = (left: { x: number; y: number }, right: { x: number; y: number }) => Math.atan2(right.y - left.y, right.x - left.x);

/**
 * Whether a page has nothing on it, from its grey levels (0 black to 255 white). It looks for marks
 * clearly darker than the paper, away from the edges where scanners leave shadows, and calls a page
 * blank only when there is next to nothing: a single written word is enough to keep it.
 */
export function isBlank(grey: Uint8Array, width: number, height: number): boolean {
  const histogram = new Array<number>(256).fill(0);
  const [mx, my] = [Math.round(width * 0.05), Math.round(height * 0.05)];
  let total = 0;
  for (let y = my; y < height - my; y++) {
    for (let x = mx; x < width - mx; x++) {
      histogram[grey[y * width + x]!]!++;
      total++;
    }
  }
  if (total === 0) return true;
  // The paper is the most common shade.
  const paper = histogram.indexOf(Math.max(...histogram));
  const marks = histogram.slice(0, Math.max(0, paper - 40)).reduce((a, b) => a + b, 0);
  return marks / total < 0.0002;
}

type Canvas = HTMLCanvasElement;
function canvasOf(width: number, height: number): [Canvas, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  return [canvas, context];
}

async function* canvases(file: File): AsyncGenerator<{ canvas: Canvas; page: number; pages: number }> {
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    const { getDocumentProxy } = await import("unpdf");
    const doc = await getDocumentProxy(new Uint8Array(await file.arrayBuffer())).catch(() => {
      throw new Error(`${file.name} isn’t a PDF we can read.`);
    });
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(DPI / 72, MAX_SIDE / Math.max(size.width, size.height)) });
      const [canvas, context] = canvasOf(viewport.width, viewport.height);
      await page.render({ canvas, canvasContext: context, viewport }).promise;
      page.cleanup();
      yield { canvas, page: n, pages: doc.numPages };
    }
    return;
  }
  const picture = await createImageBitmap(file).catch(() => {
    throw new Error(`${file.name} isn’t a picture this browser can open. Use PDF, JPEG or PNG.`);
  });
  const scale = Math.min(1, MAX_SIDE / Math.max(picture.width, picture.height));
  const [canvas, context] = canvasOf(picture.width * scale, picture.height * scale);
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  yield { canvas, page: 1, pages: 1 };
}

type Found = { text: string; angle: number };

/** The QR code on the page: the whole page first, then each corner enlarged, for a small or faint one. */
async function findQr(canvas: Canvas): Promise<Found | null> {
  const { default: jsQR } = await import("jsqr");
  const read = (c: Canvas): Found | null => {
    const { data, width, height } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
    const code = jsQR(data, width, height);
    if (!code || !readSheetPayload(code.data)) return null;
    return { text: code.data, angle: tilt(code.location.topLeftCorner, code.location.topRightCorner) };
  };
  const whole = read(canvas);
  if (whole) return whole;
  const [w, h] = [canvas.width * 0.4, canvas.height * 0.25];
  for (const [x, y] of [[1, 0], [0, 1], [0, 0], [1, 1]] as const) {
    const [corner, context] = canvasOf(w * 2, h * 2);
    context.drawImage(canvas, x * (canvas.width - w), y * (canvas.height - h), w, h, 0, 0, corner.width, corner.height);
    const found = read(corner);
    if (found) return found;
  }
  return null;
}

/** Turned so the QR code is upright, on a page of the same shape (sideways pages stand up). */
function upright(canvas: Canvas, angle: number): Canvas {
  if (Math.abs(angle) < 0.003) return canvas;
  const sideways = Math.abs(Math.sin(angle)) > Math.SQRT1_2;
  const [out, context] = canvasOf(sideways ? canvas.height : canvas.width, sideways ? canvas.width : canvas.height);
  context.translate(out.width / 2, out.height / 2);
  context.rotate(-angle);
  context.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return out;
}

function greyOf(canvas: Canvas): Uint8Array {
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  const grey = new Uint8Array(data.length / 4);
  for (let i = 0; i < grey.length; i++) grey[i] = (data[i * 4]! * 3 + data[i * 4 + 1]! * 6 + data[i * 4 + 2]!) / 10;
  return grey;
}

/** Each page of the files in order. One at a time, so a big pile doesn't fill the memory. */
export async function* readPages(files: File[]): AsyncGenerator<PageResult> {
  for (const file of files) {
    for await (const { canvas, page, pages } of canvases(file)) {
      const at = { file: file.name, page, pages };
      const qr = await findQr(canvas);
      if (!qr && isBlank(greyOf(canvas), canvas.width, canvas.height)) {
        yield { ...at, kind: "blank" };
        continue;
      }
      const straight = qr ? upright(canvas, qr.angle) : canvas;
      const image = await new Promise<Blob | null>((done) => straight.toBlob(done, "image/jpeg", 0.8));
      if (!image) throw new Error(`Page ${page} of ${file.name} couldn’t be read.`);
      yield { ...at, kind: "page", read: { image, qr: qr?.text ?? null } };
    }
  }
}
