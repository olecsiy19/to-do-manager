import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { vi, describe, expect, it } from "vitest";
import { useDeleteList } from "@/hooks/useLists";
import { useCreateTask, useUpdateTaskStatus } from "@/hooks/useTasks";
import { NotificationsProvider } from "@/lib/NotificationsProvider";
import { FakeWebSocket, sentOfType } from "@/test/FakeWebSocket";

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

const TASK = {
  id: 1,
  listId: 1,
  title: "Write report",
  description: null,
  status: "todo",
  priority: "medium",
  dueDate: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Renders a mutation hook inside the notifications provider, with its socket connected. */
function setup<T>(useMutationHook: () => T) {
  const queryClient = new QueryClient();
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <NotificationsProvider>{children}</NotificationsProvider>
      </QueryClientProvider>
    );
  }
  const hook = renderHook(useMutationHook, { wrapper });
  const ws = FakeWebSocket.latest();
  act(() => {
    ws.emitOpen();
    ws.emitMessage({ type: "connected", user: { id: "u1" } });
  });
  // The subscribe sent on connect is the baseline. A refresh adds one more.
  const subscribeCount = () => sentOfType(ws, "subscribe").length;
  return { ...hook, subscribeCount };
}

describe("bell refresh after changes", () => {
  it("re-subscribes after a task is created", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(TASK, 201));
    const { result, subscribeCount } = setup(() => useCreateTask(1));
    const before = subscribeCount();

    await act(async () => {
      await result.current.mutateAsync({
        title: "Write report",
        description: "",
        status: "todo",
        priority: "medium",
        dueDate: null,
      });
    });

    expect(subscribeCount()).toBe(before + 1);
  });

  it("re-subscribes after a quick status change", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ ...TASK, status: "done" }, 200));
    const { result, subscribeCount } = setup(() => useUpdateTaskStatus(1));
    const before = subscribeCount();

    await act(async () => {
      await result.current.mutateAsync({ id: 1, status: "done" });
    });

    expect(subscribeCount()).toBe(before + 1);
  });

  it("re-subscribes after a list is deleted, since its tasks go too", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
    const { result, subscribeCount } = setup(() => useDeleteList());
    const before = subscribeCount();

    await act(async () => {
      await result.current.mutateAsync(5);
    });

    expect(subscribeCount()).toBe(before + 1);
  });

  it("does not re-subscribe when the list delete fails", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ error: { code: "server_error", message: "Boom" } }, 500),
    );
    const { result, subscribeCount } = setup(() => useDeleteList());
    const before = subscribeCount();

    await act(async () => {
      await result.current.mutateAsync(5).catch(() => undefined);
    });

    expect(subscribeCount()).toBe(before);
  });
});
