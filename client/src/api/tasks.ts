import { request } from "@/api/client";
import type { Task, TaskStatus } from "@/api/types";

export function fetchTasks(listId: number): Promise<Task[]> {
  return request<Task[]>(`/api/lists/${listId}/tasks`);
}

export function updateTaskStatus(id: number, status: TaskStatus): Promise<Task> {
  return request<Task>(`/api/tasks/${id}`, { method: "PATCH", body: { status } });
}
