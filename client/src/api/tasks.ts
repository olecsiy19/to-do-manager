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

export function fetchTasks(listId: number): Promise<Task[]> {
  return request<Task[]>(`/api/lists/${listId}/tasks`);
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
