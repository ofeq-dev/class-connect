import { setDiagnostics, useDiagnostics } from "./diagnostics";

/** The menu's Diagnostics toggle: shows network blocks, IP addresses and device IDs while on. */
export function DiagnosticsItem() {
  const on = useDiagnostics();
  return (
    <button type="button" aria-pressed={on} className="menu-check" onClick={() => setDiagnostics(!on)}>
      <span className="grow">Diagnostics</span>
      <span className={on ? "chip c-go" : "chip c-mute"} aria-hidden="true">{on ? "On" : "Off"}</span>
    </button>
  );
}
