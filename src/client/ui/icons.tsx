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
