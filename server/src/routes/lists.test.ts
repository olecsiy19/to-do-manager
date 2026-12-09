import { describe, it, expect } from "vitest";
import { NOW, useHarness } from "../test/harness.js";

const h = useHarness();

/** Lists tests insert tasks via SQL so they do not depend on the tasks routes. */
function insertTasks(listId: number, userId: number, count: number) {
  const stmt = h.db.prepare(
    "INSERT INTO tasks (list_id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
  );
  for (let i = 0; i < count; i++) {
    stmt.run(listId, userId, `task ${i}`, NOW, NOW);
  }
}

function countTasks(listId: number): number {
  return (
    h.db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE list_id = ?").get(listId) as { n: number }
  ).n;
}

describe("authentication", () => {
  it.each([
    ["GET", "/api/lists", undefined],
    ["POST", "/api/lists", { name: "x" }],
    ["PATCH", "/api/lists/1", { name: "x" }],
    ["DELETE", "/api/lists/1", undefined],
  ] as const)("%s %s returns 401 without a session", async (method, url, payload) => {
    const res = await h.call(method, url, undefined, payload);
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({
      error: { code: "unauthorized", message: "Authentication required" },
    });
  });
});

describe("GET /api/lists", () => {
  it("returns only the current user's lists with taskCount 0 for a new list", async () => {
    const listA = await h.createList(h.cookieA, "Groceries");

    const resA = await h.call("GET", "/api/lists", h.cookieA);
    expect(resA.statusCode).toBe(200);
    expect(resA.json()).toEqual([
      { id: listA.id, name: "Groceries", createdAt: NOW, taskCount: 0 },
    ]);

    const resB = await h.call("GET", "/api/lists", h.cookieB);
    expect(resB.json()).toEqual([]);
  });

  it("orders lists by created_at ASC, then id ASC", async () => {
    const first = await h.createList(h.cookieA, "First");
    const second = await h.createList(h.cookieA, "Second");

    const res = await h.call("GET", "/api/lists", h.cookieA);
    expect(res.json().map((l: { id: number }) => l.id)).toEqual([first.id, second.id]);
  });

  it("returns the correct taskCount for lists with tasks inserted via SQL", async () => {
    const withTasks = await h.createList(h.cookieA, "Work");
    const empty = await h.createList(h.cookieA, "Home");
    insertTasks(withTasks.id, h.userAId, 3);

    const res = await h.call("GET", "/api/lists", h.cookieA);
    const byId = new Map(res.json().map((l: { id: number; taskCount: number }) => [l.id, l.taskCount]));
    expect(byId.get(withTasks.id)).toBe(3);
    expect(byId.get(empty.id)).toBe(0);
  });
});

describe("POST /api/lists", () => {
  it("creates a list with a trimmed name and returns 201", async () => {
    const res = await h.call("POST", "/api/lists", h.cookieA, { name: "  Errands  " });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({
      id: expect.any(Number),
      name: "Errands",
      createdAt: NOW,
      taskCount: 0,
    });
  });

  it.each([
    ["empty", ""],
    ["whitespace-only", "   "],
    ["101 characters", "a".repeat(101)],
  ])("rejects a %s name with 400", async (_label, name) => {
    const res = await h.call("POST", "/api/lists", h.cookieA, { name });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("validation_error");
    expect(res.json().error.fields).toHaveProperty("name");
  });
});

describe("PATCH /api/lists/:id", () => {
  it("renames the list for its owner", async () => {
    const list = await h.createList(h.cookieA, "Old");

    const res = await h.call("PATCH", `/api/lists/${list.id}`, h.cookieA, { name: "New" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ id: list.id, name: "New", createdAt: NOW, taskCount: 0 });
  });

  it.each([
    ["empty", ""],
    ["whitespace-only", "   "],
    ["101 characters", "a".repeat(101)],
  ])("rejects a %s name with 400 and fields.name", async (_label, name) => {
    const list = await h.createList(h.cookieA, "Keep");

    const res = await h.call("PATCH", `/api/lists/${list.id}`, h.cookieA, { name });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({
      error: {
        code: "validation_error",
        message: "Invalid input",
        fields: { name: expect.any(String) },
      },
    });
  });

  it("returns 404 for another user's list and leaves it unchanged", async () => {
    const list = await h.createList(h.cookieA, "Private");

    const res = await h.call("PATCH", `/api/lists/${list.id}`, h.cookieB, { name: "Hijacked" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: "not_found", message: "List not found" } });

    const row = h.db.prepare("SELECT name FROM lists WHERE id = ?").get(list.id) as { name: string };
    expect(row.name).toBe("Private");
  });
});

describe("DELETE /api/lists/:id", () => {
  it("returns 404 for another user's list and does not delete it", async () => {
    const list = await h.createList(h.cookieA, "Private");
    insertTasks(list.id, h.userAId, 2);

    const res = await h.call("DELETE", `/api/lists/${list.id}`, h.cookieB);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: "not_found", message: "List not found" } });

    expect(countTasks(list.id)).toBe(2);
    const still = await h.call("GET", "/api/lists", h.cookieA);
    expect(still.json()).toEqual([expect.objectContaining({ id: list.id, taskCount: 2 })]);
  });

  it("removes the list and cascades to its tasks, leaving other lists' tasks intact", async () => {
    const doomed = await h.createList(h.cookieA, "Doomed");
    const kept = await h.createList(h.cookieA, "Kept");
    insertTasks(doomed.id, h.userAId, 3);
    insertTasks(kept.id, h.userAId, 2);

    const res = await h.call("DELETE", `/api/lists/${doomed.id}`, h.cookieA);
    expect(res.statusCode).toBe(204);

    expect(countTasks(doomed.id)).toBe(0);
    expect(countTasks(kept.id)).toBe(2);

    const remaining = await h.call("GET", "/api/lists", h.cookieA);
    expect(remaining.json()).toEqual([expect.objectContaining({ id: kept.id, taskCount: 2 })]);
  });
});

describe("unknown and invalid ids", () => {
  it.each([
    ["PATCH", { name: "x" }],
    ["DELETE", undefined],
  ] as const)("%s with an unknown id returns 404", async (method, payload) => {
    const res = await h.call(method, "/api/lists/999999", h.cookieA, payload);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: "not_found", message: "List not found" } });
  });

  it.each([
    ["PATCH", { name: "x" }],
    ["DELETE", undefined],
  ] as const)("%s with a non-numeric id returns 400 with fields.id", async (method, payload) => {
    const res = await h.call(method, "/api/lists/abc", h.cookieA, payload);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({
      error: {
        code: "validation_error",
        message: "Invalid input",
        fields: { id: expect.any(String) },
      },
    });
  });
});
