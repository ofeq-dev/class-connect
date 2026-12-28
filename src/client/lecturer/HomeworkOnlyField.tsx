import { useId } from "react";

/** The Homework only setting, in New Course and Course settings. */
export function HomeworkOnlyField({ checked, onChange }: { checked: boolean; onChange: (on: boolean) => void }) {
  const hint = useId();
  return (
    <div className="field checks">
      <label className="check-row">
        <input type="checkbox" checked={checked} aria-describedby={hint} onChange={(e) => onChange(e.target.checked)} />
        <span>Homework only</span>
      </label>
      <small className="hint" id={hint}>
        For teaching without phones. You add the names and the work, check the draft Reviews and print them. You can change
        this later, and nothing is deleted.
      </small>
    </div>
  );
}
