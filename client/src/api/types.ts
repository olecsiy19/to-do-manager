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
