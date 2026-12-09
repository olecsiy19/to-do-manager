import { describe, it, expect } from "vitest";
import { expectValidationFields, useHarness } from "../test/harness.js";

const TODAY = "2026-12-09";
const YESTERDAY = "2026-12-08";
const PLUS_7 = "2026-12-16";
const PLUS_8 = "2026-12-17";

interface TaskJson {
  id: number;
  listId: number;
  title: string;
  description: string;
  status: string;
  priority: string;
  dueDate: string | null;
}

// Fixed clock: the harness default is NOW = 2026-12-09T12:00Z, so TODAY above is "today".
const h = useHarness();

/** Builds a path with query params, encoding values (so "%" and "&" survive). */
function url(path: string, params: Record<string, string> = {}): string {
  const qs = new URLSearchParams(params).toString();
  return qs ? `${path}?${qs}` : path;
}

async function createTask(cookie: string, listId: number, body: object): Promise<TaskJson> {
  const res = await h.call("POST", `/api/lists/${listId}/tasks`, cookie, body);
  expect(res.statusCode).toBe(201);
  return res.json<TaskJson>();
}

function ids(res: { json(): unknown }): number[] {
  return (res.json() as TaskJson[]).map((t) => t.id);
}

describe("q search", () => {
  it("matches title or description", async () => {
    const list = await h.createList(h.cookieA, "Work");
    const byTitle = await createTask(h.cookieA, list.id, { title: "Buy MILK" });
    const byDesc = await createTask(h.cookieA, list.id, { title: "Groceries", description: "two litres of milk" });
    await createTask(h.cookieA, list.id, { title: "Unrelated", description: "nothing" });

    const res = await h.call("GET", url(`/api/lists/${list.id}/tasks`, { q: "milk" }), h.cookieA);
    expect(res.statusCode).toBe(200);
    expect(ids(res)).toEqual([byTitle.id, byDesc.id]);
  });

  it("is case-insensitive for Latin text", async () => {
    const list = await h.createList(h.cookieA, "Work");
    const task = await createTask(h.cookieA, list.id, { title: "Quarterly Report" });

    for (const q of ["REPORT", "rePoRt"]) {
      const res = await h.call("GET", url("/api/tasks", { q }), h.cookieA);
      expect(ids(res)).toEqual([task.id]);
    }
  });

  it("is case-insensitive for Cyrillic text, in title and description", async () => {
    const list = await h.createList(h.cookieA, "Работа");
    const title = await createTask(h.cookieA, list.id, { title: "Задача дня" });
    const desc = await createTask(h.cookieA, list.id, { title: "Покупки", description: "Купить Молоко" });

    expect(ids(await h.call("GET", url("/api/tasks", { q: "задача" }), h.cookieA))).toEqual([title.id]);
    expect(ids(await h.call("GET", url("/api/tasks", { q: "ЗАДАЧА" }), h.cookieA))).toEqual([title.id]);
    expect(ids(await h.call("GET", url("/api/tasks", { q: "молоко" }), h.cookieA))).toEqual([desc.id]);
  });

  it("treats % and _ literally, not as LIKE wildcards", async () => {
    const list = await h.createList(h.cookieA, "Work");
    const percent = await createTask(h.cookieA, list.id, { title: "50% off" });
    const underscore = await createTask(h.cookieA, list.id, { title: "snake_case" });
    await createTask(h.cookieA, list.id, { title: "snakeXcase" });
    await createTask(h.cookieA, list.id, { title: "plain" });

    expect(ids(await h.call("GET", url("/api/tasks", { q: "%" }), h.cookieA))).toEqual([percent.id]);
    expect(ids(await h.call("GET", url("/api/tasks", { q: "_" }), h.cookieA))).toEqual([underscore.id]);
    expect(ids(await h.call("GET", url("/api/tasks", { q: "%%" }), h.cookieA))).toEqual([]);
  });

  it("returns an empty array when nothing matches", async () => {
    const list = await h.createList(h.cookieA, "Work");
    await createTask(h.cookieA, list.id, { title: "Something" });

    const res = await h.call("GET", url("/api/tasks", { q: "zzz-nope" }), h.cookieA);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([]);
  });

  it("trims q and ignores an empty or whitespace-only q", async () => {
    const list = await h.createList(h.cookieA, "Work");
    const milk = await createTask(h.cookieA, list.id, { title: "milk" });
    const other = await createTask(h.cookieA, list.id, { title: "other" });

    expect(ids(await h.call("GET", url("/api/tasks", { q: "  milk  " }), h.cookieA))).toEqual([milk.id]);
    expect(ids(await h.call("GET", url("/api/tasks", { q: "   " }), h.cookieA))).toEqual([milk.id, other.id]);
    expect(ids(await h.call("GET", url("/api/tasks", { q: "" }), h.cookieA))).toEqual([milk.id, other.id]);
  });
});

describe("status, priority and combined filters", () => {
  it("filters by status", async () => {
    const list = await h.createList(h.cookieA, "Work");
    await createTask(h.cookieA, list.id, { title: "a", status: "todo" });
    const doing = await createTask(h.cookieA, list.id, { title: "b", status: "in_progress" });
    await createTask(h.cookieA, list.id, { title: "c", status: "done" });

    const res = await h.call("GET", url(`/api/lists/${list.id}/tasks`, { status: "in_progress" }), h.cookieA);
    expect(ids(res)).toEqual([doing.id]);
  });

  it("filters by priority", async () => {
    const list = await h.createList(h.cookieA, "Work");
    await createTask(h.cookieA, list.id, { title: "a", priority: "low" });
    const high = await createTask(h.cookieA, list.id, { title: "b", priority: "high" });

    const res = await h.call("GET", url("/api/tasks", { priority: "high" }), h.cookieA);
    expect(ids(res)).toEqual([high.id]);
  });

  it("combines q, status and priority with AND", async () => {
    const list = await h.createList(h.cookieA, "Work");
    const match = await createTask(h.cookieA, list.id, { title: "Report A", status: "todo", priority: "high" });
    await createTask(h.cookieA, list.id, { title: "Report B", status: "done", priority: "high" });
    await createTask(h.cookieA, list.id, { title: "Report C", status: "todo", priority: "low" });
    await createTask(h.cookieA, list.id, { title: "Unrelated", status: "todo", priority: "high" });

    const res = await h.call(
      "GET",
      url("/api/tasks", { q: "report", status: "todo", priority: "high" }),
      h.cookieA,
    );
    expect(ids(res)).toEqual([match.id]);
  });
});

describe("due filter", () => {
  /** One task per interesting case, all on the list "Dates". */
  async function seedDates() {
    const list = await h.createList(h.cookieA, "Dates");
    return {
      overdueOpen: await createTask(h.cookieA, list.id, { title: "open late", dueDate: YESTERDAY }),
      overdueDone: await createTask(h.cookieA, list.id, { title: "done late", dueDate: YESTERDAY, status: "done" }),
      today: await createTask(h.cookieA, list.id, { title: "today", dueDate: TODAY }),
      plus7: await createTask(h.cookieA, list.id, { title: "plus 7", dueDate: PLUS_7 }),
      plus8: await createTask(h.cookieA, list.id, { title: "plus 8", dueDate: PLUS_8 }),
      undated: await createTask(h.cookieA, list.id, { title: "no date" }),
    };
  }

  it("overdue excludes done tasks and tasks without a date", async () => {
    const t = await seedDates();
    const res = await h.call("GET", url("/api/tasks", { due: "overdue" }), h.cookieA);
    expect(ids(res)).toEqual([t.overdueOpen.id]);
  });

  it("boundary: a task due yesterday is overdue, a task due today is not", async () => {
    const list = await h.createList(h.cookieA, "Boundary");
    const yesterday = await createTask(h.cookieA, list.id, { title: "y", dueDate: YESTERDAY });
    const today = await createTask(h.cookieA, list.id, { title: "t", dueDate: TODAY });

    const overdue = ids(await h.call("GET", url("/api/tasks", { due: "overdue" }), h.cookieA));
    expect(overdue).toContain(yesterday.id);
    expect(overdue).not.toContain(today.id);
  });

  it("today matches only tasks due today", async () => {
    const t = await seedDates();
    const res = await h.call("GET", url("/api/tasks", { due: "today" }), h.cookieA);
    expect(ids(res)).toEqual([t.today.id]);
  });

  it("next7 includes today and today+7, excludes today+8 and yesterday", async () => {
    const t = await seedDates();
    const res = await h.call("GET", url("/api/tasks", { due: "next7" }), h.cookieA);
    expect(ids(res)).toEqual([t.today.id, t.plus7.id]);
    expect(ids(res)).not.toContain(t.plus8.id);
    expect(ids(res)).not.toContain(t.overdueOpen.id);
  });

  it("all (the default) includes tasks without a date, last", async () => {
    const t = await seedDates();
    const explicit = await h.call("GET", url("/api/tasks", { due: "all" }), h.cookieA);
    const implicit = await h.call("GET", "/api/tasks", h.cookieA);
    const expected = [t.overdueOpen, t.overdueDone, t.today, t.plus7, t.plus8, t.undated].map((x) => x.id);
    expect(ids(explicit)).toEqual(expected);
    expect(ids(implicit)).toEqual(expected);
  });
});

describe("validation of filter params", () => {
  it.each([
    ["bad status", { status: "started" }, ["status"]],
    ["empty status", { status: "" }, ["status"]],
    ["bad priority", { priority: "urgent" }, ["priority"]],
    ["bad due", { due: "week" }, ["due"]],
    ["several bad values", { due: "week", status: "nope" }, ["due", "status"]],
    ["unknown param", { sort: "asc" }, ["sort"]],
  ])("GET /api/tasks rejects %s with fields", async (_label, params, keys) => {
    expectValidationFields(await h.call("GET", url("/api/tasks", params), h.cookieA), keys);
  });

  it("the same filter validation applies to the list endpoint", async () => {
    const list = await h.createList(h.cookieA, "Work");
    expectValidationFields(
      await h.call("GET", url(`/api/lists/${list.id}/tasks`, { status: "nope" }), h.cookieA),
      ["status"],
    );
  });

  it("rejects listId on the list endpoint (it is only for GET /api/tasks)", async () => {
    const list = await h.createList(h.cookieA, "Work");
    expectValidationFields(
      await h.call("GET", url(`/api/lists/${list.id}/tasks`, { listId: String(list.id) }), h.cookieA),
      ["listId"],
    );
  });

  it.each([
    ["non-numeric", "abc"],
    ["zero", "0"],
    ["negative", "-1"],
  ])("rejects a %s listId on GET /api/tasks", async (_label, listId) => {
    expectValidationFields(await h.call("GET", url("/api/tasks", { listId }), h.cookieA), ["listId"]);
  });
});

describe("GET /api/tasks", () => {
  it("returns tasks across all of the user's lists, in one ordering", async () => {
    const work = await h.createList(h.cookieA, "Work");
    const home = await h.createList(h.cookieA, "Home");
    const undatedWork = await createTask(h.cookieA, work.id, { title: "undated work" });
    const laterHome = await createTask(h.cookieA, home.id, { title: "later home", dueDate: PLUS_7 });
    const todayWork = await createTask(h.cookieA, work.id, { title: "today work", dueDate: TODAY });

    const res = await h.call("GET", "/api/tasks", h.cookieA);
    expect(res.statusCode).toBe(200);
    expect(ids(res)).toEqual([todayWork.id, laterHome.id, undatedWork.id]);
  });

  it("listId narrows the results to that list", async () => {
    const work = await h.createList(h.cookieA, "Work");
    const home = await h.createList(h.cookieA, "Home");
    const inWork = await createTask(h.cookieA, work.id, { title: "in work" });
    await createTask(h.cookieA, home.id, { title: "in home" });

    const res = await h.call("GET", url("/api/tasks", { listId: String(work.id) }), h.cookieA);
    expect(ids(res)).toEqual([inWork.id]);
  });

  it("combines listId with the other filters", async () => {
    const work = await h.createList(h.cookieA, "Work");
    const home = await h.createList(h.cookieA, "Home");
    const match = await createTask(h.cookieA, work.id, { title: "plan", status: "todo" });
    await createTask(h.cookieA, work.id, { title: "plan done", status: "done" });
    await createTask(h.cookieA, home.id, { title: "plan home", status: "todo" });

    const res = await h.call(
      "GET",
      url("/api/tasks", { listId: String(work.id), q: "plan", status: "todo" }),
      h.cookieA,
    );
    expect(ids(res)).toEqual([match.id]);
  });

  it("returns 404 'List not found' for a foreign or non-existent listId", async () => {
    const aList = await h.createList(h.cookieA, "A's list");
    await createTask(h.cookieA, aList.id, { title: "secret" });

    const foreign = await h.call("GET", url("/api/tasks", { listId: String(aList.id) }), h.cookieB);
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json()).toEqual({ error: { code: "not_found", message: "List not found" } });

    const missing = await h.call("GET", url("/api/tasks", { listId: "999999" }), h.cookieA);
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: { code: "not_found", message: "List not found" } });
  });

  it("returns 401 without a session", async () => {
    const res = await h.call("GET", "/api/tasks");
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: { code: "unauthorized", message: "Authentication required" } });
  });
});

describe("user isolation across filters", () => {
  it("B never sees A's tasks through any filter combination or GET /api/tasks", async () => {
    const aList = await h.createList(h.cookieA, "A list");
    const bList = await h.createList(h.cookieB, "B list");

    // Same words and dates on both sides, so a leak would be visible.
    const aIds = new Set<number>();
    const bIds = new Set<number>();
    for (const [cookie, list, owned] of [
      [h.cookieA, aList, aIds],
      [h.cookieB, bList, bIds],
    ] as const) {
      owned.add((await createTask(cookie, list.id, { title: "milk", status: "todo", priority: "high", dueDate: TODAY })).id);
      owned.add((await createTask(cookie, list.id, { title: "x", description: "Milk too", dueDate: YESTERDAY })).id);
      owned.add((await createTask(cookie, list.id, { title: "plain", status: "done", priority: "low" })).id);
    }

    const combos: Record<string, string>[] = [
      {},
      { q: "milk" },
      { status: "todo" },
      { priority: "high" },
      { due: "overdue" },
      { due: "today" },
      { due: "next7" },
      { due: "all" },
      { q: "MILK", status: "todo", priority: "high", due: "next7" },
    ];

    for (const params of combos) {
      const asB = ids(await h.call("GET", url("/api/tasks", params), h.cookieB));
      const asA = ids(await h.call("GET", url("/api/tasks", params), h.cookieA));
      expect(asB.every((id) => bIds.has(id))).toBe(true);
      expect(asA.every((id) => aIds.has(id))).toBe(true);
      expect(asB.some((id) => aIds.has(id))).toBe(false);
    }

    const bAll = ids(await h.call("GET", "/api/tasks", h.cookieB));
    expect(bAll.length).toBe(3);
    expect(bAll.every((id) => bIds.has(id))).toBe(true);
  });

  it("B gets 404 for A's list through both list endpoints, with filters applied", async () => {
    const aList = await h.createList(h.cookieA, "A list");
    await createTask(h.cookieA, aList.id, { title: "milk" });

    const viaList = await h.call("GET", url(`/api/lists/${aList.id}/tasks`, { q: "milk" }), h.cookieB);
    expect(viaList.statusCode).toBe(404);

    const viaTasks = await h.call("GET", url("/api/tasks", { listId: String(aList.id), q: "milk" }), h.cookieB);
    expect(viaTasks.statusCode).toBe(404);
  });
});
