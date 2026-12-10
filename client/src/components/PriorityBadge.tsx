import type { TaskPriority } from "@/api/types";
import { Badge } from "@/components/ui/badge";

export type { TaskPriority };

// Colors per DESIGN.md. See StatusBadge for why "!" is used.
const PRIORITY_STYLES: Record<TaskPriority, { label: string; tone: string }> = {
  low: { label: "Low", tone: "bg-zinc-100! text-zinc-700!" },
  medium: { label: "Medium", tone: "bg-amber-100! text-amber-800!" },
  high: { label: "High", tone: "bg-red-100! text-red-800!" },
};

export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  const { label, tone } = PRIORITY_STYLES[priority];
  return (
    <Badge variant="outline" className={`border-transparent! ${tone}`}>
      {label}
    </Badge>
  );
}
