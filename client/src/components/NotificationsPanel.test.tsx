import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { NotificationBell } from "@/components/NotificationBell";
import { NotificationsPanel } from "@/components/NotificationsPanel";
import { TooltipProvider } from "@/components/ui/tooltip";
import { NotificationsProvider } from "@/lib/NotificationsProvider";
import type { Notification } from "@/lib/wsMessages";
import { FakeWebSocket, sentOfType } from "@/test/FakeWebSocket";

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{location.pathname}</p>;
}

function renderBellAndPanel() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <MemoryRouter initialEntries={["/"]}>
          <NotificationsProvider>
            <NotificationBell />
            <NotificationsPanel />
          </NotificationsProvider>
          <LocationProbe />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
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

/** Renders, opens the socket, and delivers one batch. */
function connectWith(...items: Notification[]): FakeWebSocket {
  renderBellAndPanel();
  const ws = FakeWebSocket.latest();
  act(() => {
    ws.emitOpen();
    ws.emitMessage({ type: "connected", user: { id: "u1" } });
    ws.emitMessage({ type: "notifications", sentAt: "2026-12-10T12:00:00.000Z", items });
  });
  return ws;
}

function bellButton(unread: number): HTMLElement {
  return screen.getByRole("button", { name: `Notifications, ${unread} unread` });
}

async function openPanel(unread: number): Promise<HTMLElement> {
  fireEvent.click(bellButton(unread));
  return screen.findByRole("dialog");
}

describe("NotificationBell", () => {
  it("shows the unread count and says live notifications are on", () => {
    connectWith(item("o1"), item("o2"));

    const bell = bellButton(2);
    expect(bell.textContent).toContain("2");
    expect(screen.getByText("Live notifications on")).toBeTruthy();
  });

  it("caps the badge at 99+", () => {
    const many = Array.from({ length: 120 }, (_, i) => item(`n${i}`));
    connectWith(...many);

    expect(bellButton(120).textContent).toContain("99+");
  });

  it("says reconnecting when the socket drops", () => {
    const ws = connectWith(item("o1"));
    act(() => ws.emitClose());

    expect(screen.getByText("Reconnecting...")).toBeTruthy();
  });
});

describe("NotificationsPanel", () => {
  it("groups overdue items before due-soon items", async () => {
    connectWith(item("o1"), item("d1", { type: "due_soon", daysUntilDue: 2, title: "Write report" }));
    const dialog = await openPanel(2);

    const headings = within(dialog).getAllByRole("heading", { level: 3 });
    expect(headings.map((heading) => heading.textContent)).toEqual(["Overdue", "Due soon"]);
    expect(within(dialog).getByText("Overdue by 3 days")).toBeTruthy();
    expect(within(dialog).getByText("Due in 2 days")).toBeTruthy();
  });

  it("shows the caught-up empty state when nothing is pending", async () => {
    connectWith();
    const dialog = await openPanel(0);

    expect(within(dialog).getByText("You're all caught up")).toBeTruthy();
    expect(within(dialog).getByText("Overdue and due-soon tasks will show up here")).toBeTruthy();
  });

  it("explains when every notification type is switched off", async () => {
    connectWith(item("o1"));
    const dialog = await openPanel(1);

    fireEvent.click(within(dialog).getByRole("button", { name: "Overdue" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Due soon" }));

    expect(within(dialog).getByRole("button", { name: "Overdue" }).getAttribute("aria-pressed")).toBe("false");
    expect(within(dialog).getByRole("button", { name: "Due soon" }).getAttribute("aria-pressed")).toBe("false");
    expect(within(dialog).getByText("All notification types are turned off")).toBeTruthy();
  });

  it("shows both types on and a 1 min interval by default", async () => {
    connectWith(item("o1"));
    const dialog = await openPanel(1);

    expect(within(dialog).getByRole("button", { name: "Overdue" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(dialog).getByRole("button", { name: "Due soon" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(dialog).getByRole("combobox").textContent).toContain("1 min");
  });

  it("shows skeleton rows until the first batch arrives", async () => {
    renderBellAndPanel();
    const dialog = await openPanel(0);

    expect(within(dialog).getByRole("status", { name: "Loading notifications" })).toBeTruthy();
  });

  it("keeps the last items visible under a Reconnecting notice", async () => {
    const ws = connectWith(item("o1"));
    act(() => ws.emitClose());
    const dialog = await openPanel(1);

    expect(within(dialog).getByText("Reconnecting...")).toBeTruthy();
    expect(within(dialog).getByText("Task o1")).toBeTruthy();
  });

  it("marks one item as read and sends the ack", async () => {
    const ws = connectWith(item("o1"), item("o2"));
    const dialog = await openPanel(2);

    fireEvent.click(within(dialog).getByRole("button", { name: "Mark Task o1 as read" }));

    expect(within(dialog).queryByRole("link", { name: /Task o1/ })).toBeNull();
    expect(within(dialog).getByRole("link", { name: /Task o2/ })).toBeTruthy();
    expect(sentOfType(ws, "ack")).toEqual([{ type: "ack", ids: ["o1"] }]);
  });

  it("marks everything as read", async () => {
    connectWith(item("o1"), item("d1", { type: "due_soon", daysUntilDue: 1 }));
    const dialog = await openPanel(2);

    fireEvent.click(within(dialog).getByRole("button", { name: "Mark all as read" }));

    expect(within(dialog).getByText("You're all caught up")).toBeTruthy();
  });

  it("navigates to the list and closes when an item is clicked", async () => {
    connectWith(item("o1", { listId: 7 }));
    const dialog = await openPanel(1);

    fireEvent.click(within(dialog).getByRole("link", { name: /Task o1/ }));

    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/lists/7"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("closes on Escape", async () => {
    connectWith(item("o1"));
    const dialog = await openPanel(1);

    fireEvent.keyDown(dialog, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
