import { isValidYmd } from "@/lib/dates";

export const TITLE_MAX_LENGTH = 200;
export const DESCRIPTION_MAX_LENGTH = 2000;

/** The text-bearing fields that are checked on the client. */
export interface TaskTextValues {
  title: string;
  description: string;
  /** "YYYY-MM-DD", or "" when the task has no due date. */
  dueDate: string;
}

export type TaskTextField = keyof TaskTextValues;
export type TaskValidationErrors = Partial<Record<TaskTextField, string>>;

export interface TaskValidationResult {
  ok: boolean;
  errors: TaskValidationErrors;
}

/** Client-side rules that mirror the server. Only the fields that fail have an entry. */
export function validateTaskForm(values: TaskTextValues): TaskValidationResult {
  const errors: TaskValidationErrors = {};

  const title = values.title.trim();
  if (title.length === 0) {
    errors.title = "Title is required";
  } else if (title.length > TITLE_MAX_LENGTH) {
    errors.title = `Title must be at most ${TITLE_MAX_LENGTH} characters`;
  }

  if (values.description.length > DESCRIPTION_MAX_LENGTH) {
    errors.description = `Description must be at most ${DESCRIPTION_MAX_LENGTH} characters`;
  }

  if (values.dueDate !== "" && !isValidYmd(values.dueDate)) {
    errors.dueDate = "Enter a valid date";
  }

  return { ok: Object.keys(errors).length === 0, errors };
}
