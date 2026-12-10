import { ApiError, request } from "@/api/client";
import type { User } from "@/api/types";

/** Returns the signed-in user, or null when there is no session (401). Other errors are thrown. */
export async function fetchMe(): Promise<User | null> {
  try {
    return await request<User>("/api/me");
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export function logout(): Promise<void> {
  return request<void>("/api/logout", { method: "POST" });
}
