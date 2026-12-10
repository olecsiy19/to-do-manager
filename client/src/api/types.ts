export type AuthProvider = "google" | "github";

export interface User {
  id: string;
  provider: AuthProvider;
  email: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface List {
  id: number;
  name: string;
  createdAt: string;
  taskCount: number;
}

export type TaskStatus = "todo" | "in_progress" | "done";
export type TaskPriority = "low" | "medium" | "high";

export interface Task {
  id: number;
  listId: number;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  /** "YYYY-MM-DD" or null when the task has no due date. */
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
}
