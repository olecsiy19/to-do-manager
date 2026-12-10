import type { TaskFilters } from "@/api/tasks";
import type { TaskPriority, TaskStatus } from "@/api/types";

/** The state with no search and no filters. A list with these filters shows every task. */
export const DEFAULT_FILTERS: TaskFilters = { q: "", status: "all", priority: "all", due: "all" };

function isStatus(value: string | null): value is TaskStatus {
  return value === "todo" || value === "in_progress" || value === "done";
}

function isPriority(value: string | null): value is TaskPriority {
  return value === "low" || value === "medium" || value === "high";
}

function isDue(value: string | null): value is Exclude<TaskFilters["due"], "all"> {
  return value === "overdue" || value === "today" || value === "next7";
}

/**
 * Reads the filters from the URL. Missing or invalid values fall back to the default,
 * so an invalid value is never sent to the API.
 */
export function parseFilters(searchParams: URLSearchParams): TaskFilters {
  const status = searchParams.get("status");
  const priority = searchParams.get("priority");
  const due = searchParams.get("due");
  return {
    q: (searchParams.get("q") ?? "").trim(),
    status: isStatus(status) ? status : "all",
    priority: isPriority(priority) ? priority : "all",
    due: isDue(due) ? due : "all",
  };
}

/** Writes only the non-default filters. The default state gives an empty query string. */
export function serializeFilters(filters: TaskFilters): URLSearchParams {
  const params = new URLSearchParams();
  const q = filters.q.trim();
  if (q) params.set("q", q);
  if (filters.status !== "all") params.set("status", filters.status);
  if (filters.priority !== "all") params.set("priority", filters.priority);
  if (filters.due !== "all") params.set("due", filters.due);
  return params;
}

export function hasActiveFilters(filters: TaskFilters): boolean {
  return (
    filters.q.trim() !== "" ||
    filters.status !== "all" ||
    filters.priority !== "all" ||
    filters.due !== "all"
  );
}
