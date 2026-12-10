import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskFilters } from "@/api/tasks";
import type { Task } from "@/api/types";
import { tasksQueryKey, useUpdateTaskStatus } from "@/hooks/useTasks";
import { createQueryClient } from "@/lib/queryClient";

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

const ALL: TaskFilters = { q: "", status: "all", priority: "all", due: "all" };
const TODO_ONLY: TaskFilters = { ...ALL, status: "todo" };
const WITH_SEARCH: TaskFilters = { ...ALL, q: "milk" };

function task(id: number, listId: number, status: Task["status"]): Task {
  return {
    id,
    listId,
    title: `Task ${id}`,
    description: null,
    status,
    priority: "medium",
    dueDate: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function wrapperFor(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

/** Seeds three filter variants of list 1 and one variant of list 2 in the cache. */
function seedCache(client: QueryClient) {
  client.setQueryData(
    [...tasksQueryKey(1), ALL],
    [task(10, 1, "todo"), task(11, 1, "done")],
  );
  client.setQueryData([...tasksQueryKey(1), TODO_ONLY], [task(10, 1, "todo")]);
  client.setQueryData([...tasksQueryKey(1), WITH_SEARCH], [task(10, 1, "todo")]);
  client.setQueryData([...tasksQueryKey(2), ALL], [task(20, 2, "todo")]);
}

function statusesOf(client: QueryClient, filters: TaskFilters, listId = 1): Task["status"][] | undefined {
  return client.getQueryData<Task[]>([...tasksQueryKey(listId), filters])?.map((row) => row.status);
}

let client: QueryClient;

beforeEach(() => {
  client = createQueryClient();
  seedCache(client);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(toast.error).mockClear();
});

describe("useUpdateTaskStatus with filter variants", () => {
  it("patches the task in every cached filter variant of the list, and not in other lists", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise<Response>(() => {}));
    const { result } = renderHook(() => useUpdateTaskStatus(1), { wrapper: wrapperFor(client) });

    act(() => {
      result.current.mutate({ id: 10, status: "done" });
    });

    await waitFor(() => expect(statusesOf(client, TODO_ONLY)).toEqual(["done"]));
    expect(statusesOf(client, ALL)).toEqual(["done", "done"]);
    expect(statusesOf(client, WITH_SEARCH)).toEqual(["done"]);
    expect(statusesOf(client, ALL, 2)).toEqual(["todo"]);
  });

  it("rolls the task back in every filter variant when the request fails", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.startsWith("/api/tasks/10")) {
        return Promise.resolve(jsonResponse({ error: { code: "server_error", message: "Boom" } }, 500));
      }
      return Promise.resolve(jsonResponse([], 200));
    });
    const { result } = renderHook(() => useUpdateTaskStatus(1), { wrapper: wrapperFor(client) });

    act(() => {
      result.current.mutate({ id: 10, status: "done" });
    });

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't update status"));
    await waitFor(() => expect(statusesOf(client, ALL)).toEqual(["todo", "done"]));
    expect(statusesOf(client, TODO_ONLY)).toEqual(["todo"]);
    expect(statusesOf(client, WITH_SEARCH)).toEqual(["todo"]);
  });
});
