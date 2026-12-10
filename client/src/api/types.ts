export type AuthProvider = "google" | "github";

export interface User {
  id: string;
  provider: AuthProvider;
  email: string;
  displayName: string;
  avatarUrl: string | null;
}
