/* The reference design's icons: square line caps, 2px strokes, 20px in a 24px box. */
const props = { className: "i", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "square", "aria-hidden": true } as const;

export const CalendarIcon = () => (
  <svg {...props}><path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" /></svg>
);
export const DownIcon = () => (
  <svg {...props} strokeWidth={2.4}><path d="M6 9l6 6 6-6" /></svg>
);
export const TickIcon = () => (
  <svg {...props} strokeWidth={2.6}><path d="M5 12l5 5 9-10" /></svg>
);
export const ClockIcon = () => (
  <svg {...props}><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 3" /></svg>
);
export const HourglassIcon = () => (
  <svg {...props}><path d="M6 3h12M6 21h12M7 3v3l5 6-5 6v3M17 3v3l-5 6 5 6v3" /></svg>
);
export const QrIcon = () => (
  <svg {...props}><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2" /></svg>
);
export const StopIcon = () => (
  <svg {...props}><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v6M12 16v1" /></svg>
);
/** Points back (to the start edge); add `flip` so it mirrors under dir="rtl". */
export const BackIcon = () => (
  <svg {...props} className="i flip"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
);
export const NextIcon = () => (
  <svg {...props} className="i flip"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
);
