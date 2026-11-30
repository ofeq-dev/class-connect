import { Stamp, Tag } from "../ui/marks";
import { ASSIGNMENT_STATE_LABEL, type AssignmentState } from "./queries";

/**
 * An Assignment's state: Open and Past due as plain tags, Ready to share as the yellow "waiting on
 * you" tag, Reviews shared as a stamp. The Course page and the Assignment page both use it.
 */
export function AssignmentStateTag({ state }: { state: AssignmentState }) {
  if (state === "shared") return <Stamp>{ASSIGNMENT_STATE_LABEL.shared}</Stamp>;
  return <Tag todo={state === "ready-to-share"}>{ASSIGNMENT_STATE_LABEL[state]}</Tag>;
}
