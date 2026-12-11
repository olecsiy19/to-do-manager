import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import type { Task } from "@/api/types";
import { createQueryClient } from "@/lib/queryClient";

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

const USER = {
  id: "u1",
  provider: "github",
  email: "ada@example.com",
  displayName: "Ada Lovelace",
  avatarUrl: null,
};

function task(id: number, title: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    listId: 1,
    title,
    description: null,
    status: "todo",
    priority: "medium",
    dueDate: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

const TASKS: Task[] = [
  task(1, "Buy milk", { priority: "high" }),
  task(2, "Write report", { status: "in_progress" }),
  task(3, "Renew passport", { status: "done", priority: "low" }),
  task(4, "Call plumber"),
];

const LIST_TASK_COUNT = 4;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

type TasksHandler = (params: URLSearchParams) => Response | Promise<Response>;

/** Unfiltered requests get every task. Any filter gets no rows, which is what the empty states need. */
const EMPTY_WHEN_FILTERED: TasksHandler = (params) =>
  jsonResponse(params.size === 0 ? TASKS : []);

/** Serves /api/me, /api/lists and /api/lists/1/tasks. Any other request fails the test. */
function mockServer(tasks: TasksHandler = EMPTY_WHEN_FILTERED) {
  return vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const url = new URL(String(input), "http://localhost");
    const method = init?.method ?? "GET";
    if (method === "GET" && url.pathname === "/api/me") return Promise.resolve(jsonResponse(USER));
    if (method === "GET" && url.pathname === "/api/lists") {
      return Promise.resolve(
        jsonResponse([{ id: 1, name: "Groceries", createdAt: "2026-01-01T00:00:00.000Z", taskCount: LIST_TASK_COUNT }]),
      );
    }
    if (method === "GET" && url.pathname === "/api/lists/1/tasks") {
      return Promise.resolve(tasks(url.searchParams));
    }
    return Promise.reject(new Error(`Unexpected fetch: ${method} ${url.pathname}`));
  });
}

/** The URL search string of the current location, updated on every render. */
let currentSearch = "";
function LocationProbe() {
  currentSearch = useLocation().search;
  return null;
}

function renderAt(path: string) {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <App />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Query strings of the GET requests for list 1's tasks, in the order they were sent. */
function taskRequests(spy: ReturnType<typeof mockServer>): string[] {
  return spy.mock.calls
    .map(([input, init]) => ({ url: new URL(String(input), "http://localhost"), method: init?.method ?? "GET" }))
    .filter(({ url, method }) => method === "GET" && url.pathname === "/api/lists/1/tasks")
    .map(({ url }) => url.searchParams.toString());
}

function lastTaskRequest(spy: ReturnType<typeof mockServer>): string | undefined {
  const requests = taskRequests(spy);
  return requests[requests.length - 1];
}

function searchBox(): HTMLInputElement {
  return screen.getByRole("searchbox", { name: "Search tasks" }) as HTMLInputElement;
}

// The filter bar's icon button. The empty state has its own "Clear filters" button.
function headerClearButton(): HTMLButtonElement {
  return screen.getAllByRole("button", { name: "Clear filters" })[0] as HTMLButtonElement;
}

/** Opens a filter select and picks an option, as a user would. */
function pickFilter(label: string, optionName: string) {
  const trigger = screen.getByRole("combobox", { name: label });
  fireEvent.mouseDown(trigger, { button: 0 });
  fireEvent.click(trigger);
  const option = screen.getByRole("option", { name: optionName });
  fireEvent.pointerDown(option, { button: 0 });
  fireEvent.mouseDown(option, { button: 0 });
  fireEvent.pointerUp(option, { button: 0 });
  fireEvent.mouseUp(option, { button: 0 });
  fireEvent.click(option);
}

function selectText(label: string): string | null {
  return screen.getByRole("combobox", { name: label }).textContent;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("list filters: URL and requests", () => {
  it("restores the filters from the URL, sends them, and shows them in the controls", async () => {
    const spy = mockServer();
    renderAt("/lists/1?q=%20milk%20&status=done&due=overdue&priority=bogus");

    await waitFor(() => expect(lastTaskRequest(spy)).toBe("q=milk&status=done&due=overdue"));
    expect(searchBox().value).toBe("milk");
    expect(selectText("Filter by status")).toContain("Done");
    expect(selectText("Filter by due date")).toContain("Overdue");
    // "bogus" is not a priority, so the select shows the default and nothing is sent.
    expect(selectText("Filter by priority")).toContain("All priorities");
  });

  it("ignores invalid values in the URL and sends no filter params", async () => {
    const spy = mockServer();
    renderAt("/lists/1?status=blocked&priority=HIGH&due=next30");

    expect(await screen.findByText("Buy milk")).toBeTruthy();
    expect(lastTaskRequest(spy)).toBe("");
    expect(selectText("Filter by status")).toContain("All statuses");
    expect(headerClearButton().disabled).toBe(true);
  });

  it("each select adds its own param, combinations are sent together, and 'All' removes the param", async () => {
    const spy = mockServer();
    renderAt("/lists/1");
    expect(await screen.findByText("Buy milk")).toBeTruthy();

    pickFilter("Filter by status", "Done");
    await waitFor(() => expect(lastTaskRequest(spy)).toBe("status=done"));

    pickFilter("Filter by priority", "High");
    await waitFor(() => expect(lastTaskRequest(spy)).toBe("status=done&priority=high"));

    pickFilter("Filter by due date", "Today");
    await waitFor(() => expect(lastTaskRequest(spy)).toBe("status=done&priority=high&due=today"));
    expect(currentSearch).toBe("?status=done&priority=high&due=today");

    pickFilter("Filter by status", "All statuses");
    await waitFor(() => expect(lastTaskRequest(spy)).toBe("priority=high&due=today"));
    expect(currentSearch).toBe("?priority=high&due=today");
  });

  it("'Clear filters' resets the controls and the URL and refetches without params", async () => {
    const spy = mockServer();
    renderAt("/lists/1?q=milk&status=done");
    await waitFor(() => expect(lastTaskRequest(spy)).toBe("q=milk&status=done"));

    // The header button is enabled while filters are active.
    expect(headerClearButton().disabled).toBe(false);
    fireEvent.click(headerClearButton());

    expect(await screen.findByText("Buy milk")).toBeTruthy();
    expect(lastTaskRequest(spy)).toBe("");
    expect(currentSearch).toBe("");
    expect(searchBox().value).toBe("");
    expect(selectText("Filter by status")).toContain("All statuses");
    expect(headerClearButton().disabled).toBe(true);
  });

  it("keeps the rows on screen while a new filter loads instead of showing skeletons", async () => {
    const spy = mockServer((params) =>
      params.has("status") ? new Promise<Response>(() => {}) : jsonResponse(TASKS),
    );
    renderAt("/lists/1");
    expect(await screen.findByText("Buy milk")).toBeTruthy();

    pickFilter("Filter by status", "Done");
    await waitFor(() => expect(lastTaskRequest(spy)).toBe("status=done"));

    expect(screen.queryByRole("status", { name: "Loading tasks" })).toBeNull();
    expect(screen.getByText("Buy milk")).toBeTruthy();
  });

  it("the header shows 'N of M tasks' with filters and 'N tasks' without", async () => {
    const spy = mockServer((params) =>
      params.has("status") ? jsonResponse([TASKS[2]]) : jsonResponse(TASKS),
    );
    renderAt("/lists/1");
    expect(await screen.findByText("4 tasks")).toBeTruthy();

    pickFilter("Filter by status", "Done");
    await waitFor(() => expect(lastTaskRequest(spy)).toBe("status=done"));
    expect(await screen.findByText("1 of 4 tasks")).toBeTruthy();

    fireEvent.click(headerClearButton());
    await waitFor(() => expect(lastTaskRequest(spy)).toBe(""));
    expect(await screen.findByText("4 tasks")).toBeTruthy();
  });
});

describe("list filters: empty states", () => {
  it("zero results with active filters show 'No matching tasks', and its button restores the list", async () => {
    const spy = mockServer();
    renderAt("/lists/1?status=done");

    expect(await screen.findByText("No matching tasks")).toBeTruthy();
    expect(screen.getByText("Try a different search or clear the filters")).toBeTruthy();
    expect(screen.queryByText("No tasks yet")).toBeNull();

    const empty = screen.getByText("No matching tasks").parentElement as HTMLElement;
    fireEvent.click(within(empty).getByRole("button", { name: "Clear filters" }));

    expect(await screen.findByText("Buy milk")).toBeTruthy();
    expect(lastTaskRequest(spy)).toBe("");
    expect(currentSearch).toBe("");
    expect(selectText("Filter by status")).toContain("All statuses");
    expect(screen.queryByText("No matching tasks")).toBeNull();
  });

  it("a list with no tasks and no filters still shows 'No tasks yet', not the search state", async () => {
    mockServer(() => jsonResponse([]));
    renderAt("/lists/1");

    expect(await screen.findByText("No tasks yet")).toBeTruthy();
    expect(screen.queryByText("No matching tasks")).toBeNull();
    expect(headerClearButton().disabled).toBe(true);
    // The header button and the empty state's button both open the create dialog.
    expect(screen.getAllByRole("button", { name: "New task" })).toHaveLength(2);
  });

  it("'New task' still opens the create dialog while filters are active", async () => {
    mockServer();
    renderAt("/lists/1?status=done");
    expect(await screen.findByText("No matching tasks")).toBeTruthy();

    fireEvent.click(screen.getAllByRole("button", { name: "New task" })[0]);
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });
});

describe("list filters: search box", () => {
  describe("with fake timers", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    it("sends ONE request with q after the pause in typing, updates the URL, and keeps focus", async () => {
      const spy = mockServer();
      renderAt("/lists/1");
      await vi.waitFor(() => expect(screen.getByText("Buy milk")).toBeTruthy());

      const input = searchBox();
      input.focus();
      fireEvent.change(input, { target: { value: "m" } });
      fireEvent.change(input, { target: { value: "mi" } });
      fireEvent.change(input, { target: { value: "milk" } });

      act(() => {
        vi.advanceTimersByTime(299);
      });
      expect(taskRequests(spy)).toEqual([""]);

      act(() => {
        vi.advanceTimersByTime(1);
      });
      await vi.waitFor(() => expect(currentSearch).toBe("?q=milk"));

      expect(taskRequests(spy)).toEqual(["", "q=milk"]);
      expect(document.activeElement).toBe(input);
      expect(input.value).toBe("milk");
    });

    it("trims the search text in the request and in the URL", async () => {
      const spy = mockServer();
      renderAt("/lists/1");
      await vi.waitFor(() => expect(screen.getByText("Buy milk")).toBeTruthy());

      fireEvent.change(searchBox(), { target: { value: "  milk  " } });
      act(() => {
        vi.advanceTimersByTime(300);
      });

      await vi.waitFor(() => expect(currentSearch).toBe("?q=milk"));
      expect(lastTaskRequest(spy)).toBe("q=milk");
    });
  });

  it("the X button and Escape clear the text", async () => {
    mockServer();
    renderAt("/lists/1");
    expect(await screen.findByText("Buy milk")).toBeTruthy();
    const input = searchBox();

    fireEvent.change(input, { target: { value: "milk" } });
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(input.value).toBe("");
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: "abc" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("");
  });
});
