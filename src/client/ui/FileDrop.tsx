import { useId, useState, type ReactNode } from "react";

/**
 * A file picker styled as a drop zone: a "Choose …" button (the real file input, visually hidden,
 * keeps the keyboard and screen-reader behaviour) and a dashed area a file can be dropped on.
 */
export function FileDrop({
  name,
  button,
  accept,
  hint,
  sample,
  disabled,
  onFile,
}: {
  /** The input's accessible name: "Roster CSV file". */
  name: string;
  /** The button's words: "Choose CSV…". */
  button: string;
  accept: string;
  hint?: ReactNode;
  /** An example line of the file, shown in code type. */
  sample?: string;
  disabled?: boolean;
  onFile: (file: File) => void;
}) {
  const id = useId();
  const [over, setOver] = useState(false);
  return (
    <div
      className={`drop${over ? " over" : ""}${disabled ? " off" : ""}`}
      onDragOver={(e) => {
        if (disabled) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const file = e.dataTransfer.files[0];
        if (file && !disabled) onFile(file);
      }}
    >
      <input
        id={id}
        className="vh"
        type="file"
        accept={accept}
        aria-label={name}
        aria-describedby={hint ? `${id}-hint` : undefined}
        disabled={disabled}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
      <label htmlFor={id} className="btn" aria-hidden="true">
        {button}
      </label>
      <span className="drop-or">or drop the file here</span>
      {hint && (
        <small className="hint" id={`${id}-hint`}>
          {hint}
        </small>
      )}
      {sample && (
        <span className="drop-sample">
          <span className="hint">For example</span>
          <code dir="ltr">{sample}</code>
        </span>
      )}
    </div>
  );
}
