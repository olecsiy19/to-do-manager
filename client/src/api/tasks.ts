import { request } from "@/api/client";
import type { Task, TaskPriority, TaskStatus } from "@/api/types";

/** Fields the create and edit forms send. dueDate null means no due date. */
export interface TaskInput {
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
}

/** Search and filter state for one list. "all" and an empty q mean "no filter". */
export interface TaskFilters {
  q: string;
  status: TaskStatus | "all";
  priority: TaskPriority | "all";
  due: "all" | "overdue" | "today" | "next7";
}

/** Only non-default filters are sent, so an unfiltered list uses the plain URL. */
export function fetchTasks(listId: number, filters: TaskFilters): Promise<Task[]> {
  const params = new URLSearchParams();
  const q = filters.q.trim();
  if (q) params.set("q", q);
  if (filters.status !== "all") params.set("status", filters.status);
  if (filters.priority !== "all") params.set("priority", filters.priority);
  if (filters.due !== "all") params.set("due", filters.due);

  const query = params.toString();
  return request<Task[]>(`/api/lists/${listId}/tasks${query ? `?${query}` : ""}`);
}

export function createTask(listId: number, input: TaskInput): Promise<Task> {
  return request<Task>(`/api/lists/${listId}/tasks`, { method: "POST", body: input });
}

/** Partial update. Only the fields in `patch` are sent. */
export function updateTask(id: number, patch: Partial<TaskInput>): Promise<Task> {
  return request<Task>(`/api/tasks/${id}`, { method: "PATCH", body: patch });
}

export function updateTaskStatus(id: number, status: TaskStatus): Promise<Task> {
  return request<Task>(`/api/tasks/${id}`, { method: "PATCH", body: { status } });
}

export function deleteTask(id: number): Promise<void> {
  return request<void>(`/api/tasks/${id}`, { method: "DELETE" });
}
