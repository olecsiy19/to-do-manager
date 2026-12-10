import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { createQueryClient } from "@/lib/queryClient";

vi.mock("sonner", () => ({
  // Callable like sonner's toast(message), with the error and success helpers.
  toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

// Fixed "today" (UTC). Only Date is faked so waitFor and query timers keep running.
const NOW = new Date("2026-12-10T12:00:00Z");

const USER = {
  id: "u1",
  provider: "github",
  email: "ada@example.com",
  displayName: "Ada Lovelace",
  avatarUrl: null,
};

interface TaskRowFixture {
  id: number;
  listId: number;
  title: string;
  description: string | null;
  status: "todo" | "in_progress" | "done";
  priority: "low" | "medium" | "high";
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
}

function task(overrides: Partial<TaskRowFixture> & Pick<TaskRowFixture, "id" | "title">): TaskRowFixture {
  return {
    listId: 1,
    description: null,
    status: "todo",
    priority: "medium",
    dueDate: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

const TASKS: TaskRowFixture[] = [
  task({ id: 1, title: "Buy milk", priority: "high", dueDate: "2026-12-07" }),
  task({
    id: 2,
    title: "Write report",
    description: "Quarterly numbers for the whole team, including the appendix and charts.",
    status: "in_progress",
    priority: "medium",
    dueDate: "2026-12-10",
  }),
  task({ id: 3, title: "Renew passport", status: "done", priority: "low", dueDate: "2026-12-01" }),
  task({ id: 4, title: "Call plumber", priority: "low" }),
];

function listRow(id: number, name: string, taskCount: number) {
  return { id, name, createdAt: "2026-01-01T00:00:00.000Z", taskCount };
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

type Handler = (init?: RequestInit) => Response | Promise<Response>;

/** Routes fetch by "METHOD /path". Any unlisted request fails the test loudly. */
function mockApi(routes: Record<string, Handler>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const key = `${init?.method ?? "GET"} ${String(input)}`;
    const handler = routes[key];
    if (!handler) return Promise.reject(new Error(`Unexpected fetch: ${key}`));
    return Promise.resolve(handler(init));
  });
}

const ME: Handler = () => jsonResponse(USER, 200);
const LISTS: Handler = () => jsonResponse([listRow(1, "Groceries", 4)], 200);

function renderAt(path: string) {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Opens the status select for a task and picks an option, as a user would. */
function chooseStatus(taskTitle: string, optionName: string) {
  const trigger = screen.getByRole("combobox", { name: `Status of ${taskTitle}` });
  fireEvent.mouseDown(trigger, { button: 0 });
  fireEvent.click(trigger);
  const option = screen.getByRole("option", { name: optionName });
  fireEvent.pointerDown(option, { button: 0 });
  fireEvent.mouseDown(option, { button: 0 });
  fireEvent.pointerUp(option, { button: 0 });
  fireEvent.mouseUp(option, { button: 0 });
  fireEvent.click(option);
}

function rowFor(title: string): HTMLElement {
  return screen.getByText(title).closest("li") as HTMLElement;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.mocked(toast).mockClear();
  vi.mocked(toast.error).mockClear();
  vi.mocked(toast.success).mockClear();
});

describe("list page: loading and rows", () => {
  it("shows skeleton rows while tasks load, then the rows with priority and due labels", async () => {
    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": LISTS,
      "GET /api/lists/1/tasks": () => new Promise<Response>(() => {}),
    });
    const { unmount } = renderAt("/lists/1");

    const loading = await screen.findByRole("status", { name: "Loading tasks" });
    expect(loading.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
    expect(within(loading).getAllByRole("listitem")).toHaveLength(5);
    unmount();

    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": LISTS,
      "GET /api/lists/1/tasks": () => jsonResponse(TASKS, 200),
    });
    renderAt("/lists/1");

    expect(await screen.findByText("Buy milk")).toBeTruthy();
    expect(screen.getByText("4 tasks")).toBeTruthy();
    expect(screen.queryByRole("status", { name: "Loading tasks" })).toBeNull();

    const milk = within(rowFor("Buy milk"));
    expect(milk.getByText("High")).toBeTruthy();
    expect(milk.getByText("Overdue by 3 days")).toBeTruthy();
    expect(within(rowFor("Write report")).getByText("Due today")).toBeTruthy();
  });

  it("shows the empty state when the list has no tasks", async () => {
    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": LISTS,
      "GET /api/lists/1/tasks": () => jsonResponse([], 200),
    });

    renderAt("/lists/1");

    expect(await screen.findByText("No tasks yet")).toBeTruthy();
    expect(screen.getByText("Tasks you add to this list will appear here")).toBeTruthy();
    expect(screen.getByText("0 tasks")).toBeTruthy();
  });

  it("shows an error with Retry that reloads the tasks", async () => {
    let attempt = 0;
    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": LISTS,
      "GET /api/lists/1/tasks": () => {
        attempt += 1;
        return attempt === 1
          ? jsonResponse({ error: { code: "server_error", message: "Boom" } }, 500)
          : jsonResponse(TASKS, 200);
      },
    });

    renderAt("/lists/1");

    expect(await screen.findByText("Couldn't load tasks")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("Buy milk")).toBeTruthy();
    expect(attempt).toBe(2);
  });

  it("shows 'List not found' when the server says the list is gone", async () => {
    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": LISTS,
      "GET /api/lists/1/tasks": () =>
        jsonResponse({ error: { code: "not_found", message: "Not found" } }, 404),
    });

    renderAt("/lists/1");

    expect(await screen.findByText("List not found")).toBeTruthy();
  });

  it("does not mark a done task with a past date as overdue, and shows no label without a date", async () => {
    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": LISTS,
      "GET /api/lists/1/tasks": () => jsonResponse(TASKS, 200),
    });

    renderAt("/lists/1");
    await screen.findByText("Renew passport");

    const passport = within(rowFor("Renew passport"));
    expect(passport.getByText("Dec 1, 2026")).toBeTruthy();
    expect(passport.queryByText(/Overdue/)).toBeNull();
    expect(rowFor("Renew passport").querySelector(".line-through")).not.toBeNull();

    const plumber = rowFor("Call plumber");
    expect(plumber.textContent).not.toMatch(/Overdue|Due|Dec|Jan/);
  });

  it("clamps a long description to two lines", async () => {
    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": LISTS,
      "GET /api/lists/1/tasks": () => jsonResponse(TASKS, 200),
    });

    renderAt("/lists/1");

    const description = await screen.findByText(/Quarterly numbers/);
    expect(description.classList.contains("line-clamp-2")).toBe(true);
  });
});

describe("list page: quick status change", () => {
  it("sends PATCH /api/tasks/:id with the new status and updates the row before the response", async () => {
    let current = TASKS.map((row) => ({ ...row }));
    let resolvePatch: ((response: Response) => void) | undefined;
    let patchBody: unknown;
    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": LISTS,
      "GET /api/lists/1/tasks": () => jsonResponse(current, 200),
      "PATCH /api/tasks/1": (init) => {
        patchBody = JSON.parse(String(init?.body));
        return new Promise<Response>((resolve) => {
          resolvePatch = resolve;
        });
      },
    });

    renderAt("/lists/1");
    await screen.findByText("Buy milk");

    chooseStatus("Buy milk", "Done");

    // The response has not arrived yet, but the select already shows the new status.
    await waitFor(() => {
      const trigger = screen.getByRole("combobox", { name: "Status of Buy milk" });
      expect(trigger.textContent).toContain("Done");
    });
    expect(patchBody).toEqual({ status: "done" });

    current = current.map((row) => (row.id === 1 ? { ...row, status: "done" } : row));
    resolvePatch?.(jsonResponse({ ...TASKS[0], status: "done" }, 200));
    await waitFor(() => expect(toast.error).not.toHaveBeenCalled());
  });

  it("rolls back the displayed status and shows an error toast when the PATCH fails", async () => {
    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": LISTS,
      "GET /api/lists/1/tasks": () => jsonResponse(TASKS, 200),
      "PATCH /api/tasks/1": () =>
        jsonResponse({ error: { code: "server_error", message: "Boom" } }, 500),
    });

    renderAt("/lists/1");
    await screen.findByText("Buy milk");

    chooseStatus("Buy milk", "Done");

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't update status"));
    const trigger = screen.getByRole("combobox", { name: "Status of Buy milk" });
    expect(trigger.textContent).toContain("To Do");
  });
});

/** Opens a Select inside a form and picks an option, as a user would. */
function pickOption(trigger: HTMLElement, optionName: string) {
  fireEvent.mouseDown(trigger, { button: 0 });
  fireEvent.click(trigger);
  const option = screen.getByRole("option", { name: optionName });
  fireEvent.pointerDown(option, { button: 0 });
  fireEvent.mouseDown(option, { button: 0 });
  fireEvent.pointerUp(option, { button: 0 });
  fireEvent.mouseUp(option, { button: 0 });
  fireEvent.click(option);
}

/** Opens the row's actions menu and clicks an item. */
async function chooseRowAction(taskTitle: string, itemName: "Edit" | "Delete") {
  fireEvent.click(screen.getByRole("button", { name: `Actions for ${taskTitle}` }));
  fireEvent.click(await screen.findByRole("menuitem", { name: itemName }));
}

async function openDialog(): Promise<HTMLElement> {
  return screen.findByRole("dialog");
}

/** Records requests by "METHOD /path" and returns the bodies of the matching ones. */
function requestsFor(spy: ReturnType<typeof mockApi>, key: string): RequestInit[] {
  return spy.mock.calls
    .filter(([input, init]) => `${init?.method ?? "GET"} ${String(input)}` === key)
    .map(([, init]) => init as RequestInit);
}

describe("list page: create task", () => {
  it("'New task' opens an empty create dialog with the defaults", async () => {
    mockApi({ "GET /api/me": ME, "GET /api/lists": LISTS, "GET /api/lists/1/tasks": () => jsonResponse(TASKS, 200) });
    renderAt("/lists/1");
    await screen.findByText("Buy milk");

    fireEvent.click(screen.getByRole("button", { name: "New task" }));
    const dialog = await openDialog();

    expect(within(dialog).getByText("New task")).toBeTruthy();
    expect((within(dialog).getByLabelText("Title") as HTMLInputElement).value).toBe("");
    expect(within(dialog).getByRole("combobox", { name: "Status" }).textContent).toContain("To Do");
    expect(within(dialog).getByRole("combobox", { name: "Priority" }).textContent).toContain("Medium");
    expect((within(dialog).getByLabelText("Due date") as HTMLInputElement).value).toBe("");
    expect(within(dialog).queryByRole("button", { name: "Clear" })).toBeNull();
    expect(within(dialog).getByText("0 / 2000")).toBeTruthy();
  });

  it("submitting an empty title shows 'Title is required', focuses it, and sends nothing", async () => {
    const api = mockApi({
      "GET /api/me": ME,
      "GET /api/lists": LISTS,
      "GET /api/lists/1/tasks": () => jsonResponse(TASKS, 200),
    });
    renderAt("/lists/1");
    await screen.findByText("Buy milk");
    fireEvent.click(screen.getByRole("button", { name: "New task" }));
    const dialog = await openDialog();

    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(within(dialog).getByText("Title is required")).toBeTruthy();
    const title = within(dialog).getByLabelText("Title");
    expect(title.getAttribute("aria-invalid")).toBe("true");
    expect(title.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.activeElement).toBe(title);
    expect(requestsFor(api, "POST /api/lists/1/tasks")).toHaveLength(0);
  });

  it("re-validates a field on blur only after the first submit attempt", async () => {
    mockApi({ "GET /api/me": ME, "GET /api/lists": LISTS, "GET /api/lists/1/tasks": () => jsonResponse(TASKS, 200) });
    renderAt("/lists/1");
    await screen.findByText("Buy milk");
    fireEvent.click(screen.getByRole("button", { name: "New task" }));
    const dialog = await openDialog();
    const title = within(dialog).getByLabelText("Title");

    fireEvent.blur(title);
    expect(within(dialog).queryByText("Title is required")).toBeNull();

    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("Title is required")).toBeTruthy();

    fireEvent.change(title, { target: { value: "x" } });
    expect(within(dialog).queryByText("Title is required")).toBeNull();

    fireEvent.change(title, { target: { value: "   " } });
    fireEvent.blur(title);
    expect(within(dialog).getByText("Title is required")).toBeTruthy();
  });

  it("sends a trimmed title with the defaults and a null dueDate, then shows the new task", async () => {
    let current = TASKS.map((row) => ({ ...row }));
    const api = mockApi({
      "GET /api/me": ME,
      "GET /api/lists": LISTS,
      "GET /api/lists/1/tasks": () => jsonResponse(current, 200),
      "POST /api/lists/1/tasks": () => {
        const created = task({ id: 9, listId: 1, title: "Plan trip" });
        current = [...current, created];
        return jsonResponse(created, 201);
      },
    });
    renderAt("/lists/1");
    await screen.findByText("Buy milk");
    fireEvent.click(screen.getByRole("button", { name: "New task" }));
    const dialog = await openDialog();

    fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "  Plan trip  " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const [post] = requestsFor(api, "POST /api/lists/1/tasks");
    expect(JSON.parse(String(post.body))).toEqual({
      title: "Plan trip",
      description: "",
      status: "todo",
      priority: "medium",
      dueDate: null,
    });
    expect(await screen.findByText("Plan trip")).toBeTruthy();
    expect(toast.success).toHaveBeenCalledWith("Task created");
  });

  it("sends every field the user chose", async () => {
    const api = mockApi({
      "GET /api/me": ME,
      "GET /api/lists": LISTS,
      "GET /api/lists/1/tasks": () => jsonResponse(TASKS, 200),
      "POST /api/lists/1/tasks": () => jsonResponse(task({ id: 9, title: "Plan trip" }), 201),
    });
    renderAt("/lists/1");
    await screen.findByText("Buy milk");
    fireEvent.click(screen.getByRole("button", { name: "New task" }));
    const dialog = await openDialog();

    fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "Plan trip" } });
    fireEvent.change(within(dialog).getByLabelText("Description"), {
      target: { value: "Pack bags" },
    });
    pickOption(within(dialog).getByRole("combobox", { name: "Status" }), "In Progress");
    pickOption(within(dialog).getByRole("combobox", { name: "Priority" }), "High");
    fireEvent.change(within(dialog).getByLabelText("Due date"), { target: { value: "2026-12-20" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(requestsFor(api, "POST /api/lists/1/tasks")).toHaveLength(1));
    expect(JSON.parse(String(requestsFor(api, "POST /api/lists/1/tasks")[0].body))).toEqual({
      title: "Plan trip",
      description: "Pack bags",
      status: "in_progress",
      priority: "high",
      dueDate: "2026-12-20",
    });
  });

  it("shows a server title error under the field and keeps the dialog open", async () => {
    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": LISTS,
      "GET /api/lists/1/tasks": () => jsonResponse(TASKS, 200),
      "POST /api/lists/1/tasks": () =>
        jsonResponse(
          { error: { code: "validation_error", message: "Invalid", fields: { title: "Title is taken" } } },
          400,
        ),
    });
    renderAt("/lists/1");
    await screen.findByText("Buy milk");
    fireEvent.click(screen.getByRole("button", { name: "New task" }));
    const dialog = await openDialog();

    fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "Dup" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await within(dialog).findByText("Title is taken")).toBeTruthy();
    expect(within(dialog).getByLabelText("Title").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("disables Save and shows 'Saving...' while the request is pending", async () => {
    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": LISTS,
      "GET /api/lists/1/tasks": () => jsonResponse(TASKS, 200),
      "POST /api/lists/1/tasks": () => new Promise<Response>(() => {}),
    });
    renderAt("/lists/1");
    await screen.findByText("Buy milk");
    fireEvent.click(screen.getByRole("button", { name: "New task" }));
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "Plan trip" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    const saving = await within(dialog).findByRole("button", { name: "Saving..." });
    expect((saving as HTMLButtonElement).disabled).toBe(true);
  });

  it("the empty state's 'New task' button opens the same dialog", async () => {
    mockApi({ "GET /api/me": ME, "GET /api/lists": LISTS, "GET /api/lists/1/tasks": () => jsonResponse([], 200) });
    renderAt("/lists/1");
    await screen.findByText("No tasks yet");

    const buttons = screen.getAllByRole("button", { name: "New task" });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[1]);
    expect(within(await openDialog()).getByText("New task")).toBeTruthy();
  });
});

describe("list page: edit task", () => {
  it("clicking the title opens the dialog pre-filled with the task", async () => {
    mockApi({ "GET /api/me": ME, "GET /api/lists": LISTS, "GET /api/lists/1/tasks": () => jsonResponse(TASKS, 200) });
    renderAt("/lists/1");
    await screen.findByText("Buy milk");

    fireEvent.click(screen.getByRole("button", { name: "Buy milk" }));
    const dialog = await openDialog();

    expect(within(dialog).getByText("Edit task")).toBeTruthy();
    expect((within(dialog).getByLabelText("Title") as HTMLInputElement).value).toBe("Buy milk");
    expect(within(dialog).getByRole("combobox", { name: "Priority" }).textContent).toContain("High");
    expect((within(dialog).getByLabelText("Due date") as HTMLInputElement).value).toBe("2026-12-07");
  });

  it("changing only the priority sends a PATCH with only { priority }", async () => {
    let current = TASKS.map((row) => ({ ...row }));
    const api = mockApi({
      "GET /api/me": ME,
      "GET /api/lists": LISTS,
      "GET /api/lists/1/tasks": () => jsonResponse(current, 200),
      "PATCH /api/tasks/1": () => {
        current = current.map((row) => (row.id === 1 ? { ...row, priority: "low" } : row));
        return jsonResponse(current[0], 200);
      },
    });
    renderAt("/lists/1");
    await screen.findByText("Buy milk");
    fireEvent.click(screen.getByRole("button", { name: "Buy milk" }));
    const dialog = await openDialog();

    pickOption(within(dialog).getByRole("combobox", { name: "Priority" }), "Low");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(requestsFor(api, "PATCH /api/tasks/1")).toHaveLength(1));
    expect(JSON.parse(String(requestsFor(api, "PATCH /api/tasks/1")[0].body))).toEqual({
      priority: "low",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(toast.success).toHaveBeenCalledWith("Task updated");
  });

  it("with no changes, Save closes the dialog and sends no request", async () => {
    const api = mockApi({ "GET /api/me": ME, "GET /api/lists": LISTS, "GET /api/lists/1/tasks": () => jsonResponse(TASKS, 200) });
    renderAt("/lists/1");
    await screen.findByText("Buy milk");
    fireEvent.click(screen.getByRole("button", { name: "Buy milk" }));
    const dialog = await openDialog();

    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(requestsFor(api, "PATCH /api/tasks/1")).toHaveLength(0);
  });

  it("clearing the due date sends { dueDate: null }", async () => {
    const api = mockApi({
      "GET /api/me": ME,
      "GET /api/lists": LISTS,
      "GET /api/lists/1/tasks": () => jsonResponse(TASKS, 200),
      "PATCH /api/tasks/1": () => jsonResponse(task({ id: 1, title: "Buy milk" }), 200),
    });
    renderAt("/lists/1");
    await screen.findByText("Buy milk");
    fireEvent.click(screen.getByRole("button", { name: "Buy milk" }));
    const dialog = await openDialog();

    fireEvent.click(within(dialog).getByRole("button", { name: "Clear" }));
    expect((within(dialog).getByLabelText("Due date") as HTMLInputElement).value).toBe("");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(requestsFor(api, "PATCH /api/tasks/1")).toHaveLength(1));
    expect(JSON.parse(String(requestsFor(api, "PATCH /api/tasks/1")[0].body))).toEqual({
      dueDate: null,
    });
  });

  it("reopening for another task starts from that task's values", async () => {
    mockApi({ "GET /api/me": ME, "GET /api/lists": LISTS, "GET /api/lists/1/tasks": () => jsonResponse(TASKS, 200) });
    renderAt("/lists/1");
    await screen.findByText("Buy milk");

    fireEvent.click(screen.getByRole("button", { name: "Buy milk" }));
    let dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "Half typed" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Write report" }));
    dialog = await openDialog();
    expect((within(dialog).getByLabelText("Title") as HTMLInputElement).value).toBe("Write report");
  });

  it("a server title error on save is shown under the field", async () => {
    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": LISTS,
      "GET /api/lists/1/tasks": () => jsonResponse(TASKS, 200),
      "PATCH /api/tasks/1": () =>
        jsonResponse(
          { error: { code: "validation_error", message: "Invalid", fields: { title: "Too long" } } },
          400,
        ),
    });
    renderAt("/lists/1");
    await screen.findByText("Buy milk");
    fireEvent.click(screen.getByRole("button", { name: "Buy milk" }));
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "Renamed" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await within(dialog).findByText("Too long")).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});

describe("list page: delete task", () => {
  it("asks for confirmation, sends DELETE, and removes the row after the refetch", async () => {
    let current = TASKS.map((row) => ({ ...row }));
    const api = mockApi({
      "GET /api/me": ME,
      "GET /api/lists": LISTS,
      "GET /api/lists/1/tasks": () => jsonResponse(current, 200),
      "DELETE /api/tasks/1": () => {
        current = current.filter((row) => row.id !== 1);
        return new Response(null, { status: 204 });
      },
    });
    renderAt("/lists/1");
    await screen.findByText("Buy milk");

    await chooseRowAction("Buy milk", "Delete");
    const dialog = await openDialog();
    expect(within(dialog).getByText('Delete "Buy milk"?')).toBeTruthy();
    expect(within(dialog).getByText("This can't be undone.")).toBeTruthy();
    expect(requestsFor(api, "DELETE /api/tasks/1")).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(screen.queryByText("Buy milk")).toBeNull());
    expect(requestsFor(api, "DELETE /api/tasks/1")).toHaveLength(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(toast.success).toHaveBeenCalledWith("Task deleted");
  });

  it("Cancel closes the confirmation without deleting", async () => {
    const api = mockApi({ "GET /api/me": ME, "GET /api/lists": LISTS, "GET /api/lists/1/tasks": () => jsonResponse(TASKS, 200) });
    renderAt("/lists/1");
    await screen.findByText("Buy milk");

    await chooseRowAction("Buy milk", "Delete");
    fireEvent.click(within(await openDialog()).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(requestsFor(api, "DELETE /api/tasks/1")).toHaveLength(0);
  });

  it("a 404 shows the neutral toast, refreshes the tasks, and closes the dialog", async () => {
    let taskFetches = 0;
    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": LISTS,
      "GET /api/lists/1/tasks": () => {
        taskFetches += 1;
        return jsonResponse(TASKS, 200);
      },
      "DELETE /api/tasks/1": () =>
        jsonResponse({ error: { code: "not_found", message: "Not found" } }, 404),
    });
    renderAt("/lists/1");
    await screen.findByText("Buy milk");
    const fetchesBefore = taskFetches;

    await chooseRowAction("Buy milk", "Delete");
    fireEvent.click(within(await openDialog()).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith("Task no longer exists"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(taskFetches).toBeGreaterThan(fetchesBefore);
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("list page: row status select and actions", () => {
  it("changing a row's status does not open the edit dialog", async () => {
    const api = mockApi({
      "GET /api/me": ME,
      "GET /api/lists": LISTS,
      "GET /api/lists/1/tasks": () => jsonResponse(TASKS, 200),
      "PATCH /api/tasks/1": () => jsonResponse({ ...TASKS[0], status: "done" }, 200),
    });
    renderAt("/lists/1");
    await screen.findByText("Buy milk");

    chooseStatus("Buy milk", "Done");

    await waitFor(() => expect(requestsFor(api, "PATCH /api/tasks/1")).toHaveLength(1));
    await waitFor(() => expect(toast.error).not.toHaveBeenCalled());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the actions menu offers Edit and Delete", async () => {
    mockApi({ "GET /api/me": ME, "GET /api/lists": LISTS, "GET /api/lists/1/tasks": () => jsonResponse(TASKS, 200) });
    renderAt("/lists/1");
    await screen.findByText("Buy milk");

    fireEvent.click(screen.getByRole("button", { name: "Actions for Buy milk" }));
    expect(await screen.findByRole("menuitem", { name: "Edit" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Delete" })).toBeTruthy();
  });
});
