import { CalendarDays, CircleAlert } from "lucide-react";
import type { Task, TaskStatus } from "@/api/types";
import { PriorityBadge } from "@/components/PriorityBadge";
import { StatusBadge } from "@/components/StatusBadge";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { type DueTone, dueLabel } from "@/lib/dates";
import { cn } from "@/lib/utils";

interface TaskRowProps {
  task: Task;
  /** "YYYY-MM-DD" in UTC. Passed in so due labels can be tested with a fixed day. */
  today: string;
  onStatusChange: (status: TaskStatus) => void;
}

const STATUS_OPTIONS: { value: TaskStatus; label: string }[] = [
  { value: "todo", label: "To Do" },
  { value: "in_progress", label: "In Progress" },
  { value: "done", label: "Done" },
];

// Tones per DESIGN.md. Color is never the only signal: each label has text and an icon.
const DUE_TONE_CLASSES: Record<DueTone, string> = {
  overdue: "font-medium text-destructive",
  today: "font-medium text-amber-800",
  soon: "text-amber-800",
  normal: "text-muted-foreground",
};

function isTaskStatus(value: unknown): value is TaskStatus {
  return STATUS_OPTIONS.some((option) => option.value === value);
}

/** One task in the list page: title and description, then meta, then the status control. */
export function TaskRow({ task, today, onStatusChange }: TaskRowProps) {
  const done = task.status === "done";
  const due = dueLabel(task.dueDate, task.status, today);
  const DueIcon = due?.tone === "overdue" ? CircleAlert : CalendarDays;

  return (
    <li className="flex flex-col gap-3 rounded-lg border border-border p-4 transition-colors hover:bg-muted/50 sm:flex-row sm:items-center sm:gap-4">
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            "text-sm font-medium break-words",
            done ? "text-muted-foreground line-through" : "text-foreground",
          )}
        >
          {task.title}
        </p>
        {task.description ? (
          <p className="mt-1 line-clamp-2 text-sm break-words text-muted-foreground">
            {task.description}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <PriorityBadge priority={task.priority} />
        {due ? (
          <span className={cn("inline-flex items-center gap-1 text-xs", DUE_TONE_CLASSES[due.tone])}>
            <DueIcon aria-hidden="true" className="size-3.5 shrink-0" />
            {due.text}
          </span>
        ) : null}
      </div>

      <Select
        value={task.status}
        onValueChange={(value) => {
          if (isTaskStatus(value) && value !== task.status) onStatusChange(value);
        }}
      >
        <SelectTrigger size="sm" aria-label={`Status of ${task.title}`} className="shrink-0">
          <StatusBadge status={task.status} />
        </SelectTrigger>
        <SelectContent>
          {STATUS_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </li>
  );
}
