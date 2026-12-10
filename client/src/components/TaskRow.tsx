import { CalendarDays, CircleAlert, Ellipsis, Pencil, Trash2 } from "lucide-react";
import type { Task, TaskStatus } from "@/api/types";
import { PriorityBadge } from "@/components/PriorityBadge";
import { StatusBadge } from "@/components/StatusBadge";
import { buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { type DueTone, dueLabel } from "@/lib/dates";
import { cn } from "@/lib/utils";

interface TaskRowProps {
  task: Task;
  /** "YYYY-MM-DD" in UTC. Passed in so due labels can be tested with a fixed day. */
  today: string;
  onStatusChange: (status: TaskStatus) => void;
  onEdit: () => void;
  onDelete: () => void;
}

const STATUS_OPTIONS: { value: TaskStatus; label: string }[] = [
  { value: "todo", label: "To Do" },
  { value: "in_progress", label: "In Progress" },
  { value: "done", label: "Done" },
];

// Tones per DESIGN.md. Color is never the only signal: each label has text and an icon.
export const DUE_TONE_CLASSES: Record<DueTone, string> = {
  overdue: "font-medium text-destructive",
  today: "font-medium text-amber-800",
  soon: "text-amber-800",
  normal: "text-muted-foreground",
};

function isTaskStatus(value: unknown): value is TaskStatus {
  return STATUS_OPTIONS.some((option) => option.value === value);
}

/** One task in the list page: title and description, then meta, then the status control and actions. */
export function TaskRow({ task, today, onStatusChange, onEdit, onDelete }: TaskRowProps) {
  const done = task.status === "done";
  const due = dueLabel(task.dueDate, task.status, today);
  const DueIcon = due?.tone === "overdue" ? CircleAlert : CalendarDays;

  return (
    <li className="flex flex-col gap-3 rounded-lg border border-border p-4 transition-colors hover:bg-muted/50 sm:flex-row sm:items-center sm:gap-4">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium break-words text-foreground">
          <button
            type="button"
            onClick={onEdit}
            className={cn(
              "rounded-sm text-left break-words outline-none hover:underline focus-visible:ring-2 focus-visible:ring-indigo-500",
              done && "text-muted-foreground line-through",
            )}
          >
            {task.title}
          </button>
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

      <div className="flex shrink-0 items-center gap-2">
        <Select
          value={task.status}
          onValueChange={(value) => {
            if (isTaskStatus(value) && value !== task.status) onStatusChange(value);
          }}
        >
          <SelectTrigger size="sm" aria-label={`Status of ${task.title}`}>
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

        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`Actions for ${task.title}`}
            className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
          >
            <Ellipsis aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={onEdit}>
              <Pencil aria-hidden="true" />
              Edit
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onClick={onDelete}>
              <Trash2 aria-hidden="true" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
}
