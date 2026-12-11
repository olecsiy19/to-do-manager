import type { TaskStatus } from "@/api/types";
import { Badge } from "@/components/ui/badge";

export type { TaskStatus };

const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "To Do",
  in_progress: "In Progress",
  done: "Done",
};

// Plain badge: outline variant with no border and the default background.
export function StatusBadge({ status }: { status: TaskStatus }) {
  return (
    <Badge variant="outline" className="border-transparent">
      {STATUS_LABELS[status]}
    </Badge>
  );
}
