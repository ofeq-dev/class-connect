import { useEffect, useRef, useState } from "react";
import { Actions, Dialog } from "../ui/Dialog";

/** What a scanned QR code says, if it is one of ours: the path to open on this site. */
export function scannedPath(text: string, origin: string): string | null {
  let url: URL;
  try {
    url = new URL(text.trim(), origin);
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  return /^\/(s\/[^/]+|[a-z]+-[a-z]+-[a-z]+)\/?$/.test(url.pathname) ? url.pathname + url.search : null;
}

type Detector = { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> };
declare global {
  interface Window {
    BarcodeDetector?: new (options: { formats: string[] }) => Detector;
  }
}

/** Reads QR codes from video frames: the browser's own detector where there is one, else jsQR. */
async function makeReader(): Promise<(video: HTMLVideoElement, canvas: HTMLCanvasElement) => Promise<string | null>> {
  if (window.BarcodeDetector) {
    try {
      const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
      return async (video) => (await detector.detect(video))[0]?.rawValue ?? null;
    } catch {
      // Constructed but QR isn't supported: fall through to jsQR.
    }
  }
  const { default: jsQR } = await import("jsqr");
  return async (video, canvas) => {
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) return null;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, w, h);
    return jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" })?.data ?? null;
  };
}

/**
 * Scan the QR code on the board from inside the app, for phones whose camera app doesn't open
 * links. A code of ours opens its page (a full load, as the camera app would); anything else says so.
 */
export function QrScanner({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Scan the QR code">
      {open && <Camera onClose={onClose} />}
    </Dialog>
  );
}

function Camera({ onClose }: { onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const canvas = document.createElement("canvas");

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setProblem("This browser can’t use the camera here. Use your camera app, or type the words under the QR code.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      } catch {
        setProblem("The camera isn’t available. Allow camera access for this site, or type the words under the QR code.");
        return;
      }
      if (stopped || !video.current) return stream.getTracks().forEach((t) => t.stop());
      video.current.srcObject = stream;
      await video.current.play().catch(() => undefined);
      const read = await makeReader();
      let warned = false;
      const tick = async () => {
        if (stopped || !video.current) return;
        const text = await read(video.current, canvas).catch(() => null);
        if (text) {
          const path = scannedPath(text, window.location.origin);
          if (path) {
            stopped = true;
            window.location.assign(path);
            return;
          }
          if (!warned) setProblem("That QR code isn’t from Class Connect. Scan the one your Lecturer shows.");
          warned = true;
        }
        timer = setTimeout(() => void tick(), 200);
      };
      void tick();
    }
    void start();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="scan">
      <div className="scan-view">
        <video ref={video} muted playsInline aria-label="Camera view" />
        <span className="scan-frame" aria-hidden="true" />
      </div>
      <p className={problem ? "err" : "meta"} role={problem ? "alert" : undefined}>
        {problem ?? "Point your camera at the QR code on the board."}
      </p>
      <Actions>
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
      </Actions>
    </div>
  );
}
