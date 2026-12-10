import { useId, useState, type ChangeEvent, type FormEvent } from "react";
import type { TaskInput } from "@/api/tasks";
import { ApiError } from "@/api/client";
import type { Task, TaskPriority, TaskStatus } from "@/api/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCreateTask, useUpdateTask } from "@/hooks/useTasks";
import {
  DESCRIPTION_MAX_LENGTH,
  validateTaskForm,
  type TaskTextField,
  type TaskValidationErrors,
} from "@/lib/taskValidation";
import { cn } from "@/lib/utils";

export type TaskFormTarget = { mode: "create"; listId: number } | { mode: "edit"; task: Task };

interface FormValues {
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  /** "YYYY-MM-DD", or "" when there is no due date. */
  dueDate: string;
}

type FieldName = keyof FormValues;
type FieldErrors = TaskValidationErrors & { status?: string; priority?: string };

/** Focus order when several fields are invalid. */
const FIELD_ORDER: readonly FieldName[] = [
  "title",
  "description",
  "dueDate",
  "status",
  "priority",
];

interface Option<T extends string> {
  value: T;
  label: string;
}

const STATUS_OPTIONS: Option<TaskStatus>[] = [
  { value: "todo", label: "To Do" },
  { value: "in_progress", label: "In Progress" },
  { value: "done", label: "Done" },
];

const PRIORITY_OPTIONS: Option<TaskPriority>[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
];

function optionLabel<T extends string>(options: Option<T>[], value: T): string {
  return options.find((option) => option.value === value)?.label ?? value;
}

/** Returns the option's value when `value` is one of the options, otherwise undefined. */
function optionValue<T extends string>(options: Option<T>[], value: string | null): T | undefined {
  return options.find((option) => option.value === value)?.value;
}

function initialValues(target: TaskFormTarget): FormValues {
  if (target.mode === "edit") {
    const { task } = target;
    return {
      title: task.title,
      description: task.description ?? "",
      status: task.status,
      priority: task.priority,
      dueDate: task.dueDate ?? "",
    };
  }
  return { title: "", description: "", status: "todo", priority: "medium", dueDate: "" };
}

function buildCreateInput(values: FormValues): TaskInput {
  return {
    title: values.title.trim(),
    description: values.description,
    status: values.status,
    priority: values.priority,
    dueDate: values.dueDate === "" ? null : values.dueDate,
  };
}

/** Only the fields that differ from the saved task. */
function buildPatch(task: Task, values: FormValues): Partial<TaskInput> {
  const patch: Partial<TaskInput> = {};
  const title = values.title.trim();
  if (title !== task.title) patch.title = title;
  if (values.description !== (task.description ?? "")) patch.description = values.description;
  if (values.status !== task.status) patch.status = values.status;
  if (values.priority !== task.priority) patch.priority = values.priority;
  const dueDate = values.dueDate === "" ? null : values.dueDate;
  if (dueDate !== task.dueDate) patch.dueDate = dueDate;
  return patch;
}

/** Maps the fields of a server validation error onto the form. Unknown names are dropped. */
function fieldErrorsFrom(fields: Record<string, string>): FieldErrors {
  const errors: FieldErrors = {};
  for (const name of FIELD_ORDER) {
    const message = fields[name];
    if (message) errors[name] = message;
  }
  return errors;
}

interface TaskFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: TaskFormTarget;
}

/** Create and edit share this dialog. */
export function TaskFormDialog({ open, onOpenChange, target }: TaskFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-lg">
        {/* Popup content unmounts when closed, so every opening starts with fresh form state. */}
        <TaskForm target={target} onOpenChange={onOpenChange} />
      </DialogContent>
    </Dialog>
  );
}

interface TaskFormProps {
  target: TaskFormTarget;
  onOpenChange: (open: boolean) => void;
}

function TaskForm({ target, onOpenChange }: TaskFormProps) {
  const listId = target.mode === "create" ? target.listId : target.task.listId;
  const [values, setValues] = useState<FormValues>(() => initialValues(target));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  // Blur re-validation starts only after the first submit attempt.
  const [submitted, setSubmitted] = useState(false);
  const baseId = useId();
  const createTask = useCreateTask(listId);
  const updateTask = useUpdateTask(listId);
  const pending = createTask.isPending || updateTask.isPending;

  const fieldId = (name: FieldName) => `${baseId}-${name}`;
  const errorId = (name: FieldName) => `${baseId}-${name}-error`;
  const countId = `${baseId}-description-count`;

  function update<K extends FieldName>(field: K, value: FormValues[K]) {
    setValues((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  }

  function revalidate(field: TaskTextField) {
    if (!submitted) return;
    const result = validateTaskForm(values);
    setErrors((prev) => ({ ...prev, [field]: result.errors[field] }));
  }

  function focusFirstInvalid(fieldErrors: FieldErrors) {
    const first = FIELD_ORDER.find((name) => fieldErrors[name]);
    if (first) document.getElementById(fieldId(first))?.focus();
  }

  function handleSaveError(error: unknown) {
    // Other errors are already toasted by the hook. Validation errors belong under the fields.
    if (!(error instanceof ApiError)) return;
    if (target.mode === "edit" && error.status === 404) {
      // The task was deleted elsewhere. The hook refreshed the tasks and showed a toast.
      onOpenChange(false);
      return;
    }
    if (error.code !== "validation_error") return;

    const fieldErrors = fieldErrorsFrom(error.fields ?? {});
    if (Object.keys(fieldErrors).length === 0) {
      setFormError(error.message);
      return;
    }
    setErrors(fieldErrors);
    focusFirstInvalid(fieldErrors);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setSubmitted(true);
    setFormError(null);

    const result = validateTaskForm(values);
    setErrors(result.errors);
    if (!result.ok) {
      focusFirstInvalid(result.errors);
      return;
    }

    try {
      if (target.mode === "create") {
        await createTask.mutateAsync(buildCreateInput(values));
      } else {
        const patch = buildPatch(target.task, values);
        if (Object.keys(patch).length === 0) {
          onOpenChange(false);
          return;
        }
        await updateTask.mutateAsync({ id: target.task.id, patch });
      }
    } catch (error) {
      handleSaveError(error);
      return;
    }
    onOpenChange(false);
  }

  const errorText = (name: FieldName) =>
    errors[name] ? (
      <p id={errorId(name)} className="text-xs text-destructive">
        {errors[name]}
      </p>
    ) : null;

  const descriptionCount = values.description.length;
  const descriptionOverLimit = descriptionCount > DESCRIPTION_MAX_LENGTH;

  return (
    <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{target.mode === "create" ? "New task" : "Edit task"}</DialogTitle>
      </DialogHeader>

      {/* Only the fields scroll, so the footer stays in view on short screens and at 320px. */}
      <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1 py-0.5">
        <div className="flex flex-col gap-2">
          <Label htmlFor={fieldId("title")}>Title</Label>
          <Input
            id={fieldId("title")}
            value={values.title}
            autoFocus
            onChange={(event: ChangeEvent<HTMLInputElement>) => update("title", event.target.value)}
            onBlur={() => revalidate("title")}
            aria-invalid={errors.title ? true : undefined}
            aria-describedby={errors.title ? errorId("title") : undefined}
          />
          {errorText("title")}
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor={fieldId("description")}>Description</Label>
            <span
              id={countId}
              className={cn(
                "text-xs text-muted-foreground",
                descriptionOverLimit && "text-destructive",
              )}
            >
              {`${descriptionCount} / ${DESCRIPTION_MAX_LENGTH}`}
            </span>
          </div>
          <Textarea
            id={fieldId("description")}
            rows={4}
            value={values.description}
            onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
              update("description", event.target.value)
            }
            onBlur={() => revalidate("description")}
            aria-invalid={errors.description ? true : undefined}
            aria-describedby={
              errors.description ? `${countId} ${errorId("description")}` : countId
            }
          />
          {errorText("description")}
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor={fieldId("status")}>Status</Label>
          <Select
            value={values.status}
            onValueChange={(value) => {
              const next = optionValue(STATUS_OPTIONS, value);
              if (next) update("status", next);
            }}
          >
            <SelectTrigger id={fieldId("status")} className="w-full">
              <span>{optionLabel(STATUS_OPTIONS, values.status)}</span>
            </SelectTrigger>
            <SelectContent>
              {STATUS_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor={fieldId("priority")}>Priority</Label>
          <Select
            value={values.priority}
            onValueChange={(value) => {
              const next = optionValue(PRIORITY_OPTIONS, value);
              if (next) update("priority", next);
            }}
          >
            <SelectTrigger id={fieldId("priority")} className="w-full">
              <span>{optionLabel(PRIORITY_OPTIONS, values.priority)}</span>
            </SelectTrigger>
            <SelectContent>
              {PRIORITY_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor={fieldId("dueDate")}>Due date</Label>
          <div className="flex items-center gap-2">
            <Input
              id={fieldId("dueDate")}
              type="date"
              className="flex-1"
              value={values.dueDate}
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
                update("dueDate", event.target.value)
              }
              onBlur={() => revalidate("dueDate")}
              aria-invalid={errors.dueDate ? true : undefined}
              aria-describedby={errors.dueDate ? errorId("dueDate") : undefined}
            />
            {values.dueDate !== "" ? (
              <Button type="button" variant="ghost" onClick={() => update("dueDate", "")}>
                Clear
              </Button>
            ) : null}
          </div>
          {errorText("dueDate")}
        </div>

        {formError ? (
          <p role="alert" className="text-xs text-destructive">
            {formError}
          </p>
        ) : null}
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving..." : "Save"}
        </Button>
      </DialogFooter>
    </form>
  );
}
