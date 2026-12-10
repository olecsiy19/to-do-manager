import { request } from "@/api/client";
import type { List } from "@/api/types";

export function fetchLists(): Promise<List[]> {
  return request<List[]>("/api/lists");
}

export function createList(name: string): Promise<List> {
  return request<List>("/api/lists", { method: "POST", body: { name } });
}

export function renameList(id: number, name: string): Promise<List> {
  return request<List>(`/api/lists/${id}`, { method: "PATCH", body: { name } });
}

export function deleteList(id: number): Promise<void> {
  return request<void>(`/api/lists/${id}`, { method: "DELETE" });
}
