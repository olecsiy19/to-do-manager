import { beforeEach, describe, it, expect } from "vitest";
import type { LightMyRequestResponse } from "fastify";
import type { Clock } from "../clock.js";
import { NOW, useHarness } from "../test/harness.js";

const LATER = "2026-12-10T08:30:00.000Z";

interface TaskJson {
  id: number;
  listId: number;
  title: string;
  description: string;
  status: string;
  priority: string;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
}

// Clock whose time the tests can move forward, so updated_at changes are observable.
let nowIso = NOW;
const clock: Clock = {
  now: () => new Date(nowIso),
  todayUtc: () => nowIso.slice(0, 10),
};

beforeEach(() => {
  nowIso = NOW;
});

const h = useHarness(clock);

async function createTask(cookie: string, listId: number, body: object): Promise<TaskJson> {
  const res = await h.call("POST", `/api/lists/${listId}/tasks`, cookie, body);
  expect(res.statusCode).toBe(201);
  return res.json<TaskJson>();
}

/** Asserts a 400 validation_error whose fields object has exactly these keys. */
function expectValidationFields(res: LightMyRequestResponse, keys: string[]) {
  expect(res.statusCode).toBe(400);
  const body = res.json();
  expect(body.error.code).toBe("validation_error");
  expect(body.error.message).toBe("Invalid input");
  expect(Object.keys(body.error.fields).sort()).toEqual([...keys].sort());
}

function taskRow(id: number) {
  return h.db.prepare("SELECT * FROM tasks WHERE id = ?").get(id) as Record<string, unknown> | undefined;
}

describe("authentication", () => {
  it.each([
    ["GET", "/api/lists/1/tasks", undefined],
    ["POST", "/api/lists/1/tasks", { title: "x" }],
    ["GET", "/api/tasks/1", undefined],
    ["PATCH", "/api/tasks/1", { title: "x" }],
    ["DELETE", "/api/tasks/1", undefined],
  ] as const)("%s %s returns 401 without a session", async (method, url, payload) => {
    const res = await h.call(method, url, undefined, payload);
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({
      error: { code: "unauthorized", message: "Authentication required" },
    });
  });
});

describe("POST /api/lists/:listId/tasks", () => {
  it("creates a task with defaults, the list id, and clock timestamps", async () => {
    const list = await h.createList(h.cookieA, "Work");

    const res = await h.call("POST", `/api/lists/${list.id}/tasks`, h.cookieA, { title: "  Ship it  " });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({
      id: expect.any(Number),
      listId: list.id,
      title: "Ship it",
      description: "",
      status: "todo",
      priority: "medium",
      dueDate: null,
      createdAt: NOW,
      updatedAt: NOW,
    });
  });

  it("stores the session user as owner, ignoring any other user in the body", async () => {
    const list = await h.createList(h.cookieA, "Work");

    const res = await h.call("POST", `/api/lists/${list.id}/tasks`, h.cookieA, {
      title: "Mine",
      userId: h.userBId,
    });
    expectValidationFields(res, ["userId"]);

    const ok = await createTask(h.cookieA, list.id, { title: "Mine" });
    expect((taskRow(ok.id) as { user_id: number }).user_id).toBe(h.userAId);
  });

  it("accepts all fields when provided", async () => {
    const list = await h.createList(h.cookieA, "Work");

    const task = await createTask(h.cookieA, list.id, {
      title: "Report",
      description: "Q4 numbers",
      status: "in_progress",
      priority: "high",
      dueDate: "2026-12-31",
    });
    expect(task).toMatchObject({
      title: "Report",
      description: "Q4 numbers",
      status: "in_progress",
      priority: "high",
      dueDate: "2026-12-31",
    });
  });

  it("accepts a 200-character title and rejects 201", async () => {
    const list = await h.createList(h.cookieA, "Work");

    const ok = await h.call("POST", `/api/lists/${list.id}/tasks`, h.cookieA, { title: "a".repeat(200) });
    expect(ok.statusCode).toBe(201);

    const tooLong = await h.call("POST", `/api/lists/${list.id}/tasks`, h.cookieA, { title: "a".repeat(201) });
    expectValidationFields(tooLong, ["title"]);
  });

  it("returns 404 for a non-existent list without inserting anything", async () => {
    const res = await h.call("POST", "/api/lists/999999/tasks", h.cookieA, { title: "Orphan" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: "not_found", message: "List not found" } });

    const count = h.db.prepare("SELECT COUNT(*) AS n FROM tasks").get() as { n: number };
    expect(count.n).toBe(0);
  });
});

describe("GET /api/lists/:listId/tasks", () => {
  it("returns the list's tasks", async () => {
    const list = await h.createList(h.cookieA, "Work");
    const task = await createTask(h.cookieA, list.id, { title: "One" });

    const res = await h.call("GET", `/api/lists/${list.id}/tasks`, h.cookieA);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([task]);
  });

  it("orders dated tasks first by due date, then undated, ties by id", async () => {
    const list = await h.createList(h.cookieA, "Work");
    const undatedFirst = await createTask(h.cookieA, list.id, { title: "undated 1" });
    const late = await createTask(h.cookieA, list.id, { title: "late", dueDate: "2026-12-20" });
    const early = await createTask(h.cookieA, list.id, { title: "early", dueDate: "2026-12-10" });
    const undatedSecond = await createTask(h.cookieA, list.id, { title: "undated 2" });
    const tieSameDay = await createTask(h.cookieA, list.id, { title: "tie", dueDate: "2026-12-10" });

    const res = await h.call("GET", `/api/lists/${list.id}/tasks`, h.cookieA);
    expect(res.json().map((t: TaskJson) => t.id)).toEqual([
      early.id,
      tieSameDay.id,
      late.id,
      undatedFirst.id,
      undatedSecond.id,
    ]);
  });

  it("returns 404 for another user's list and for a non-existent list", async () => {
    const list = await h.createList(h.cookieA, "Private");

    const other = await h.call("GET", `/api/lists/${list.id}/tasks`, h.cookieB);
    expect(other.statusCode).toBe(404);
    expect(other.json()).toEqual({ error: { code: "not_found", message: "List not found" } });

    const missing = await h.call("GET", "/api/lists/999999/tasks", h.cookieA);
    expect(missing.statusCode).toBe(404);
  });
});

describe("GET /api/tasks/:id", () => {
  it("returns the task for its owner", async () => {
    const list = await h.createList(h.cookieA, "Work");
    const task = await createTask(h.cookieA, list.id, { title: "Solo" });

    const res = await h.call("GET", `/api/tasks/${task.id}`, h.cookieA);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(task);
  });
});

describe("PATCH /api/tasks/:id", () => {
  async function baseTask() {
    const list = await h.createList(h.cookieA, "Work");
    return createTask(h.cookieA, list.id, {
      title: "Base",
      description: "original",
      status: "todo",
      priority: "medium",
      dueDate: "2026-12-20",
    });
  }

  it.each([
    ["title", { title: "New title" }],
    ["description", { description: "New notes" }],
    ["status", { status: "in_progress" }],
    ["priority", { priority: "high" }],
    ["dueDate", { dueDate: "2027-01-15" }],
    ["dueDate to null", { dueDate: null }],
  ])("updates %s and bumps updatedAt, keeping other fields", async (_label, patch) => {
    const base = await baseTask();
    nowIso = LATER;

    const res = await h.call("PATCH", `/api/tasks/${base.id}`, h.cookieA, patch);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ...base, ...patch, updatedAt: LATER });
  });

  it("quick status change with only { status: 'done' }", async () => {
    const base = await baseTask();
    nowIso = LATER;

    const res = await h.call("PATCH", `/api/tasks/${base.id}`, h.cookieA, { status: "done" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ...base, status: "done", updatedAt: LATER });
  });

  it("returns 404 for another user's task and leaves it unchanged", async () => {
    const base = await baseTask();

    const res = await h.call("PATCH", `/api/tasks/${base.id}`, h.cookieB, { title: "Hijacked" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: "not_found", message: "Task not found" } });

    const after = await h.call("GET", `/api/tasks/${base.id}`, h.cookieA);
    expect(after.json()).toEqual(base);
  });

  it("requires at least one field (empty object or no body)", async () => {
    const base = await baseTask();

    expectValidationFields(await h.call("PATCH", `/api/tasks/${base.id}`, h.cookieA, {}), ["body"]);
    expectValidationFields(await h.call("PATCH", `/api/tasks/${base.id}`, h.cookieA), ["body"]);
  });

  it.each([
    ["unknown field", { titel: "typo" }, ["titel"]],
    ["listId (cannot move a task)", { listId: 2 }, ["listId"]],
    ["userId", { userId: 2 }, ["userId"]],
  ])("rejects %s with 400", async (_label, patch, keys) => {
    const base = await baseTask();
    expectValidationFields(await h.call("PATCH", `/api/tasks/${base.id}`, h.cookieA, patch), keys);
  });

  it.each([
    ["empty title", { title: "" }],
    ["whitespace title", { title: "   " }],
    ["201-character title", { title: "a".repeat(201) }],
    ["bad status", { status: "started" }],
    ["bad priority", { priority: "urgent" }],
    ["impossible date", { dueDate: "2026-02-30" }],
    ["non-date string", { dueDate: "tomorrow" }],
  ])("rejects %s with fields", async (_label, patch) => {
    const base = await baseTask();
    const key = Object.keys(patch)[0];
    expectValidationFields(await h.call("PATCH", `/api/tasks/${base.id}`, h.cookieA, patch), [key]);
  });

  it("returns 404 for an unknown task id", async () => {
    const res = await h.call("PATCH", "/api/tasks/999999", h.cookieA, { title: "x" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: "not_found", message: "Task not found" } });
  });
});

describe("DELETE /api/tasks/:id", () => {
  it("removes the task, updates taskCount, and returns 404 on the second call", async () => {
    const list = await h.createList(h.cookieA, "Work");
    const task = await createTask(h.cookieA, list.id, { title: "Bye" });

    const before = await h.call("GET", "/api/lists", h.cookieA);
    expect(before.json()).toEqual([expect.objectContaining({ id: list.id, taskCount: 1 })]);

    const res = await h.call("DELETE", `/api/tasks/${task.id}`, h.cookieA);
    expect(res.statusCode).toBe(204);

    const again = await h.call("DELETE", `/api/tasks/${task.id}`, h.cookieA);
    expect(again.statusCode).toBe(404);
    expect(again.json()).toEqual({ error: { code: "not_found", message: "Task not found" } });

    const after = await h.call("GET", "/api/lists", h.cookieA);
    expect(after.json()).toEqual([expect.objectContaining({ id: list.id, taskCount: 0 })]);
  });

  it("returns 404 for another user's task and does not delete it", async () => {
    const list = await h.createList(h.cookieA, "Work");
    const task = await createTask(h.cookieA, list.id, { title: "Keep" });

    const res = await h.call("DELETE", `/api/tasks/${task.id}`, h.cookieB);
    expect(res.statusCode).toBe(404);
    expect(taskRow(task.id)).toBeDefined();
  });
});

describe("cross-user access to lists", () => {
  it("returns 404 when B lists or creates tasks in A's list, and creates nothing", async () => {
    const list = await h.createList(h.cookieA, "Private");
    const task = await createTask(h.cookieA, list.id, { title: "Mine" });

    const get = await h.call("GET", `/api/lists/${list.id}/tasks`, h.cookieB);
    expect(get.statusCode).toBe(404);

    const post = await h.call("POST", `/api/lists/${list.id}/tasks`, h.cookieB, { title: "Intrusion" });
    expect(post.statusCode).toBe(404);
    expect(post.json()).toEqual({ error: { code: "not_found", message: "List not found" } });

    const remaining = await h.call("GET", `/api/lists/${list.id}/tasks`, h.cookieA);
    expect(remaining.json()).toEqual([task]);
  });
});

describe("validation of create and id params", () => {
  it.each([
    ["empty title", { title: "" }, ["title"]],
    ["bad status", { title: "x", status: "nope" }, ["status"]],
    ["bad priority", { title: "x", priority: "urgent" }, ["priority"]],
    ["impossible date", { title: "x", dueDate: "2026-02-30" }, ["dueDate"]],
    ["non-date string", { title: "x", dueDate: "tomorrow" }, ["dueDate"]],
    ["description over 2000 chars", { title: "x", description: "d".repeat(2001) }, ["description"]],
    ["typo field", { title: "x", statuss: "done" }, ["statuss"]],
    ["missing title", { status: "done" }, ["title"]],
  ])("rejects %s with 400", async (_label, body, keys) => {
    const list = await h.createList(h.cookieA, "Work");
    expectValidationFields(await h.call("POST", `/api/lists/${list.id}/tasks`, h.cookieA, body), keys);
  });

  it("accepts a leap-day due date", async () => {
    const list = await h.createList(h.cookieA, "Work");
    const task = await createTask(h.cookieA, list.id, { title: "x", dueDate: "2028-02-29" });
    expect(task.dueDate).toBe("2028-02-29");
  });

  it("returns 400 with fields.id for a non-numeric task id, and fields.listId for a bad list id", async () => {
    expectValidationFields(await h.call("GET", "/api/tasks/abc", h.cookieA), ["id"]);
    expectValidationFields(await h.call("DELETE", "/api/tasks/0", h.cookieA), ["id"]);
    expectValidationFields(await h.call("GET", "/api/lists/abc/tasks", h.cookieA), ["listId"]);
    expectValidationFields(await h.call("POST", "/api/lists/-1/tasks", h.cookieA, { title: "x" }), ["listId"]);
  });
});
