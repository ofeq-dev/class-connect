import { useLecturer } from "./queries";

/** The Lecturer's name, and their Lecturer ID when one is set: "Dr. Levi · ID 123456789". */
export function SignedInAs() {
  const me = useLecturer();
  if (!me.data) return null;
  return (
    <span className="muted small" aria-label="Signed in as">
      {me.data.name}
      {me.data.idNumber && <> · ID <span className="num">{me.data.idNumber}</span></>}
    </span>
  );
}
