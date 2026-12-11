import { StrictMode } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { ME_QUERY_KEY } from "@/hooks/useAuth";
import {
  NotificationsProvider,
  useNotifications,
  type NotificationsContextValue,
} from "@/lib/NotificationsProvider";
import { FakeWebSocket, sentMessages, sentOfType } from "@/test/FakeWebSocket";
import type { Notification } from "@/lib/wsMessages";

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

let latest: NotificationsContextValue | null = null;

function Probe() {
  latest = useNotifications();
  return <span data-testid="count">{latest.unreadCount}</span>;
}

function api(): NotificationsContextValue {
  if (!latest) throw new Error("Provider not rendered");
  return latest;
}

function renderProvider(options: { strict?: boolean } = {}) {
  const queryClient = new QueryClient();
  const tree = (
    <QueryClientProvider client={queryClient}>
      <NotificationsProvider>
        <Probe />
      </NotificationsProvider>
    </QueryClientProvider>
  );
  const result = render(options.strict ? <StrictMode>{tree}</StrictMode> : tree);
  return { queryClient, ...result };
}

function item(id: string, overrides: Partial<Notification> = {}): Notification {
  return {
    id,
    type: "overdue",
    taskId: 1,
    listId: 1,
    listName: "Home",
    title: `Task ${id}`,
    dueDate: "2026-12-07",
    daysUntilDue: -3,
    ...overrides,
  };
}

function batch(...items: Notification[]) {
  return { type: "notifications", sentAt: "2026-12-10T12:00:00.000Z", items };
}

const CONNECTED = { type: "connected", user: { id: "u1" } };

/** Opens the latest socket and completes the server handshake. */
function connect(ws: FakeWebSocket = FakeWebSocket.latest()): FakeWebSocket {
  act(() => {
    ws.emitOpen();
    ws.emitMessage(CONNECTED);
  });
  return ws;
}

function deliver(ws: FakeWebSocket, message: unknown): void {
  act(() => ws.emitMessage(message));
}

// Fake timers drive the reconnect backoff. Math.random at 0.5 makes each delay exact:
// 1s, 2s, 4s, ...
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  latest = null;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("NotificationsProvider: protocol", () => {
  it("sends subscribe with the current preferences once connected", () => {
    renderProvider();
    const ws = FakeWebSocket.latest();
    act(() => ws.emitOpen());
    expect(sentMessages(ws)).toEqual([]);

    act(() => ws.emitMessage(CONNECTED));
    expect(sentMessages(ws)).toEqual([
      { type: "subscribe", types: ["overdue", "due_soon"], intervalSec: 15 },
    ]);
  });

  it("renders the unread count from the first batch and reports connected", () => {
    renderProvider();
    const ws = connect();
    deliver(ws, batch(item("o1"), item("o2"), item("d1", { type: "due_soon", daysUntilDue: 2 })));

    expect(screen.getByTestId("count").textContent).toBe("3");
    expect(api().status).toBe("connected");
    expect(api().loaded).toBe(true);
  });

  it("sends the acked ids and the subscribe after a reconnect", () => {
    renderProvider();
    const first = connect();
    deliver(first, batch(item("o1"), item("o2")));
    act(() => api().ackIds(["o1"]));

    act(() => first.emitClose());
    act(() => vi.advanceTimersByTime(1000));

    const second = connect(FakeWebSocket.latest());
    expect(sentMessages(second)).toEqual([
      { type: "subscribe", types: ["overdue", "due_soon"], intervalSec: 15 },
      { type: "ack", ids: ["o1"] },
    ]);
  });

  it("sends nothing while the socket is not connected", () => {
    renderProvider();
    const ws = FakeWebSocket.latest();
    act(() => api().ackIds(["o1"]));
    act(() => api().refresh());
    expect(ws.send).not.toHaveBeenCalled();
  });
});

describe("NotificationsProvider: toasts", () => {
  it("shows one summary toast for the first batch and none for an identical second batch", () => {
    renderProvider();
    const ws = connect();
    const payload = batch(item("o1"), item("o2"), item("d1", { type: "due_soon", daysUntilDue: 2 }));

    deliver(ws, payload);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(
      "You have 2 overdue and 1 due soon tasks",
      expect.objectContaining({ id: "notifications-first-batch" }),
    );

    deliver(ws, payload);
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("toasts a new item from a later batch once", () => {
    renderProvider();
    const ws = connect();
    deliver(ws, batch(item("o1")));
    expect(toast).toHaveBeenCalledTimes(1);

    const next = batch(item("o1"), item("d2", { type: "due_soon", daysUntilDue: 2 }));
    deliver(ws, next);
    expect(toast).toHaveBeenCalledTimes(2);
    expect(toast).toHaveBeenLastCalledWith(
      "Task d2",
      expect.objectContaining({ id: "notification-d2", description: "Due in 2 days" }),
    );

    deliver(ws, next);
    expect(toast).toHaveBeenCalledTimes(2);
  });

  it("does not toast on reconnect for items already seen in this session", () => {
    renderProvider();
    const first = connect();
    deliver(first, batch(item("o1")));
    expect(toast).toHaveBeenCalledTimes(1);

    act(() => first.emitClose());
    act(() => vi.advanceTimersByTime(1000));
    const second = connect(FakeWebSocket.latest());
    deliver(second, batch(item("o1")));

    expect(toast).toHaveBeenCalledTimes(1);
  });
});

describe("NotificationsProvider: acking", () => {
  it("removes an item at once and sends the ack, and it stays gone when the server repeats it", () => {
    renderProvider();
    const ws = connect();
    deliver(ws, batch(item("o1"), item("o2")));

    act(() => api().ackIds(["o1"]));
    expect(api().unreadCount).toBe(1);
    expect(sentOfType(ws, "ack")).toEqual([{ type: "ack", ids: ["o1"] }]);

    deliver(ws, batch(item("o1"), item("o2")));
    expect(api().unreadCount).toBe(1);
    expect(api().items.map((entry) => entry.id)).toEqual(["o2"]);
  });

  it("acks everything in chunks of 100", () => {
    renderProvider();
    const ws = connect();
    const many = Array.from({ length: 150 }, (_, i) => item(`n${i}`));
    deliver(ws, batch(...many));

    act(() => api().ackAll());

    const chunkSizes = sentOfType(ws, "ack").map((message) => (message as { ids: string[] }).ids.length);
    expect(chunkSizes).toEqual([100, 50]);
    expect(api().unreadCount).toBe(0);
  });
});

describe("NotificationsProvider: pending acks", () => {
  it("keeps an ack in localStorage until the server confirms it with acked", () => {
    renderProvider();
    const ws = connect();
    deliver(ws, batch(item("o1"), item("o2")));

    act(() => api().ackIds(["o1"]));
    expect(JSON.parse(localStorage.getItem("notifications.pendingAcks") ?? "[]")).toEqual(["o1"]);

    deliver(ws, { type: "acked", ids: ["o1"] });
    expect(JSON.parse(localStorage.getItem("notifications.pendingAcks") ?? "[]")).toEqual([]);
  });

  it("an ack clicked while the socket is down is sent on the next connect", () => {
    renderProvider();
    const first = connect();
    deliver(first, batch(item("o1"), item("o2")));
    act(() => first.emitClose());

    act(() => api().ackIds(["o1"]));
    act(() => vi.advanceTimersByTime(1000));
    const second = connect(FakeWebSocket.latest());

    expect(sentOfType(second, "ack")).toEqual([{ type: "ack", ids: ["o1"] }]);
  });

  it("an ack survives a page refresh: the new page sends it on connect", () => {
    renderProvider();
    const first = connect();
    deliver(first, batch(item("o1"), item("o2")));
    act(() => first.emitClose());
    act(() => api().ackIds(["o1"]));
    cleanup();

    renderProvider();
    const reloaded = connect(FakeWebSocket.latest());

    expect(sentOfType(reloaded, "ack")).toEqual([{ type: "ack", ids: ["o1"] }]);
  });

  it("after a refresh, the first batch does not show an item acked before the refresh", () => {
    renderProvider();
    const first = connect();
    deliver(first, batch(item("o1"), item("o2")));
    act(() => api().ackIds(["o1"]));
    act(() => first.emitClose());
    cleanup();

    renderProvider();
    const reloaded = connect(FakeWebSocket.latest());
    // The server sends its batch before it has read the ack, so it still contains o1.
    deliver(reloaded, batch(item("o1"), item("o2")));

    expect(api().items.map((entry) => entry.id)).toEqual(["o2"]);
  });
});

describe("NotificationsProvider: preferences", () => {
  it("sends the matching subscribe when the types or the interval change", () => {
    renderProvider();
    const ws = connect();

    act(() => api().setPreferences({ types: ["due_soon"] }));
    expect(sentOfType(ws, "subscribe")).toContainEqual({
      type: "subscribe",
      types: ["due_soon"],
      intervalSec: 15,
    });

    act(() => api().setPreferences({ intervalSec: 300 }));
    expect(sentOfType(ws, "subscribe")).toContainEqual({
      type: "subscribe",
      types: ["due_soon"],
      intervalSec: 300,
    });
  });

  it("refresh re-sends subscribe with the current preferences", () => {
    renderProvider();
    const ws = connect();
    const before = sentOfType(ws, "subscribe").length;

    act(() => api().refresh());

    expect(sentOfType(ws, "subscribe")).toHaveLength(before + 1);
  });
});

describe("NotificationsProvider: reconnect", () => {
  it("reports reconnecting on close and opens a new socket after the backoff delay", () => {
    renderProvider();
    const ws = connect();

    act(() => ws.emitClose());
    expect(api().status).toBe("reconnecting");

    act(() => vi.advanceTimersByTime(999));
    expect(FakeWebSocket.instances).toHaveLength(1);

    act(() => vi.advanceTimersByTime(1));
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it("counts an error followed by a close as one failure", () => {
    renderProvider();
    const ws = connect();

    act(() => ws.emitError());
    act(() => ws.emitClose());
    act(() => vi.advanceTimersByTime(1000));

    // A second failure would have doubled the delay, so no third socket yet either way.
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it("invalidates the me query once after 3 failed attempts", () => {
    const { queryClient } = renderProvider();
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");

    const first = connect();
    act(() => first.emitClose());
    act(() => vi.advanceTimersByTime(1000));
    const second = FakeWebSocket.latest();
    act(() => second.emitClose());
    act(() => vi.advanceTimersByTime(2000));
    const third = FakeWebSocket.latest();
    act(() => third.emitClose());

    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ME_QUERY_KEY });

    act(() => vi.advanceTimersByTime(4000));
    act(() => FakeWebSocket.latest().emitClose());
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it("unmount closes the socket and opens no new one", () => {
    const { unmount } = renderProvider();
    const ws = connect();

    unmount();
    expect(ws.close).toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(60_000));
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it("StrictMode double mount leaves exactly one live socket", () => {
    renderProvider({ strict: true });

    expect(FakeWebSocket.instances).toHaveLength(2);
    const [closed, live] = FakeWebSocket.instances;
    expect(closed?.close).not.toHaveBeenCalled();
    expect(live?.close).not.toHaveBeenCalled();

    // The discarded socket closes once its handshake finishes, not while it is connecting.
    act(() => closed?.emitOpen());
    expect(closed?.close).toHaveBeenCalledTimes(1);
    expect(live?.close).not.toHaveBeenCalled();
  });
});
