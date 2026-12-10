import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { App } from "@/App";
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

interface ListRow {
  id: number;
  name: string;
  createdAt: string;
  taskCount: number;
}

function listRow(id: number, name: string, taskCount: number): ListRow {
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

function renderAt(path: string) {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("lists sidebar", () => {
  it("renders lists with task counts and marks the open list as current", async () => {
    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": () =>
        jsonResponse([listRow(1, "Groceries", 3), listRow(2, "Work", 0)], 200),
    });

    renderAt("/lists/1");

    const groceries = await screen.findByRole("link", { name: /Groceries/ });
    expect(groceries.getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: /Work/ }).getAttribute("aria-current")).toBeNull();
    expect(within(groceries).getByText("3")).toBeTruthy();
  });

  it("shows skeleton rows while the lists load", async () => {
    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": () => new Promise<Response>(() => {}),
    });

    renderAt("/");

    expect(await screen.findByRole("status", { name: "Loading lists" })).toBeTruthy();
  });

  it("shows the empty state when there are no lists", async () => {
    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": () => jsonResponse([], 200),
    });

    renderAt("/");

    // One empty state in the sidebar and one in the main area.
    expect(await screen.findAllByText("No lists yet")).toHaveLength(2);
  });

  it("shows an error with Retry that reloads the lists", async () => {
    let attempt = 0;
    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": () => {
        attempt += 1;
        return attempt === 1
          ? jsonResponse({ error: { code: "server_error", message: "Boom" } }, 500)
          : jsonResponse([listRow(2, "Work", 0)], 200);
      },
    });

    renderAt("/");

    const sidebar = within(await screen.findByRole("complementary"));
    expect(await sidebar.findByText("Couldn't load lists")).toBeTruthy();
    fireEvent.click(sidebar.getByRole("button", { name: "Retry" }));

    expect(await sidebar.findByRole("link", { name: /Work/ })).toBeTruthy();
  });
});

describe("creating a list", () => {
  it("shows a validation message for an empty name and sends nothing", async () => {
    const api = mockApi({
      "GET /api/me": ME,
      "GET /api/lists": () => jsonResponse([], 200),
    });

    renderAt("/");

    fireEvent.click((await screen.findAllByRole("button", { name: "New list" }))[0]);
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));

    expect(await dialog.findByText("Name is required")).toBeTruthy();
    expect(api.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it("creates the list with POST /api/lists and opens it", async () => {
    let lists: ListRow[] = [];
    let postBody: unknown;
    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": () => jsonResponse(lists, 200),
      "POST /api/lists": (init) => {
        postBody = JSON.parse(String(init?.body));
        lists = [listRow(7, "Errands", 0)];
        return jsonResponse(listRow(7, "Errands", 0), 201);
      },
    });

    renderAt("/");

    fireEvent.click((await screen.findAllByRole("button", { name: "New list" }))[0]);
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "  Errands  " } });
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Errands" })).toBeTruthy();
    expect(postBody).toEqual({ name: "Errands" });
  });

  it("shows a server fields.name error under the input", async () => {
    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": () => jsonResponse([], 200),
      "POST /api/lists": () =>
        jsonResponse(
          {
            error: {
              code: "validation_error",
              message: "Invalid name",
              fields: { name: "Name is already used" },
            },
          },
          400,
        ),
    });

    renderAt("/");

    fireEvent.click((await screen.findAllByRole("button", { name: "New list" }))[0]);
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "Groceries" } });
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));

    const message = await dialog.findByText("Name is already used");
    const input = dialog.getByLabelText("Name");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe(message.id);
  });
});

describe("renaming and deleting a list", () => {
  it("renames a list with PATCH /api/lists/:id", async () => {
    let lists = [listRow(1, "Groceries", 3)];
    let patchBody: unknown;
    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": () => jsonResponse(lists, 200),
      "PATCH /api/lists/1": (init) => {
        patchBody = JSON.parse(String(init?.body));
        lists = [listRow(1, "Food", 3)];
        return jsonResponse(listRow(1, "Food", 3), 200);
      },
    });

    renderAt("/lists/1");

    fireEvent.click(await screen.findByRole("button", { name: "Actions for Groceries" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));
    const dialog = within(await screen.findByRole("dialog"));
    const input = dialog.getByLabelText("Name") as HTMLInputElement;
    expect(input.value).toBe("Groceries");
    fireEvent.change(input, { target: { value: "Food" } });
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("link", { name: /Food/ })).toBeTruthy();
    expect(patchBody).toEqual({ name: "Food" });
  });

  it("warns about the task count, deletes, and goes to / when the open list is deleted", async () => {
    let lists = [listRow(1, "Groceries", 2)];
    let deleted = false;
    mockApi({
      "GET /api/me": ME,
      "GET /api/lists": () => jsonResponse(lists, 200),
      "DELETE /api/lists/1": () => {
        deleted = true;
        lists = [];
        return new Response(null, { status: 204 });
      },
    });

    renderAt("/lists/1");

    fireEvent.click(await screen.findByRole("button", { name: "Actions for Groceries" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText('Delete "Groceries"?')).toBeTruthy();
    expect(dialog.getByText("This will also permanently delete 2 tasks in this list.")).toBeTruthy();

    fireEvent.click(dialog.getByRole("button", { name: "Delete" }));

    // Back on "/": the sidebar and the main area both show the no-lists state.
    await waitFor(() => expect(screen.getAllByText("No lists yet")).toHaveLength(2));
    expect(deleted).toBe(true);
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });
});
