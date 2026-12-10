import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { createQueryClient } from "@/lib/queryClient";
import { FakeWebSocket } from "@/test/FakeWebSocket";

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

// Reconnects happen on the next macrotask, so the test does not wait out real backoff delays.
vi.mock("@/lib/backoff", () => ({ nextDelay: () => 0 }));

const USER = {
  id: "u1",
  provider: "github",
  email: "ada@example.com",
  displayName: "Ada Lovelace",
  avatarUrl: null,
};

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("ProtectedRoute and the notifications socket", () => {
  it("keeps the app and the reconnecting socket when the session check fails with a network error", async () => {
    let meCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      if (input === "/api/me") {
        meCalls += 1;
        return meCalls === 1
          ? Promise.resolve(jsonResponse(USER, 200))
          : Promise.reject(new TypeError("Failed to fetch"));
      }
      if (input === "/api/lists") return Promise.resolve(jsonResponse([], 200));
      return Promise.reject(new Error(`Unexpected fetch: ${String(input)}`));
    });

    render(
      <QueryClientProvider client={createQueryClient()}>
        <MemoryRouter initialEntries={["/"]}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));

    const first = FakeWebSocket.latest();
    act(() => {
      first.emitOpen();
      first.emitMessage({ type: "connected", user: { id: "u1" } });
    });

    // Three failed connection attempts in a row: the provider refetches "me" on the third.
    act(() => first.emitClose());
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(2));
    act(() => FakeWebSocket.latest().emitClose());
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(3));
    act(() => FakeWebSocket.latest().emitClose());

    // The refetch fails, but the user is still known, so nothing is torn down.
    await waitFor(() => expect(meCalls).toBe(2));
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(4));

    expect(screen.queryByText("Can't reach the server")).toBeNull();
    expect(screen.getByText("Ada Lovelace")).toBeTruthy();
  });
});
