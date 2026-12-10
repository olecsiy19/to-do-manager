import type { TaskStatus } from "@/api/types";
import { Badge } from "@/components/ui/badge";

export type { TaskStatus };

// Colors per DESIGN.md. The "!" modifier is needed because the outline variant
// would otherwise keep its own text color (cn does not merge conflicting classes).
const STATUS_STYLES: Record<TaskStatus, { label: string; tone: string }> = {
  todo: { label: "To Do", tone: "bg-zinc-100! text-zinc-700!" },
  in_progress: { label: "In Progress", tone: "bg-blue-100! text-blue-800!" },
  done: { label: "Done", tone: "bg-green-100! text-green-800!" },
};

export function StatusBadge({ status }: { status: TaskStatus }) {
  const { label, tone } = STATUS_STYLES[status];
  return (
    <Badge variant="outline" className={`border-transparent! ${tone}`}>
      {label}
    </Badge>
  );
}
