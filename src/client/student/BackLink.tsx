import { Link } from "react-router";
import { BackIcon } from "../ui/icons";

/** Back to Today: an arrow that mirrors under dir="rtl", on a 44px target. */
export function BackLink() {
  return (
    <Link className="st-back" to="/">
      <BackIcon /> Today
    </Link>
  );
}
