import { afterEach, beforeEach, describe, it, expect } from "vitest";
import type { FastifyInstance } from "fastify";
import type Database from "better-sqlite3";
import { buildApp } from "../app.js";
import { fixedClock, type Clock } from "../clock.js";
import { openDb } from "../db/db.js";
import { createTestSession } from "../auth/testing.js";
import { upsertUser } from "../auth/users.js";

const SECRET = "test-secret";
const NOW = "2026-12-09T12:00:00.000Z";

let db: Database.Database;
let clock: Clock;
let app: FastifyInstance;
let cookieA: string;
let cookieB: string;
let userAId: number;

beforeEach(async () => {
  db = openDb(":memory:");
  clock = fixedClock(NOW);
  app = buildApp({ db, clock, sessionSecret: SECRET });
  await app.ready();

  const userA = upsertUser(db, clock, {
    provider: "github",
    providerUserId: "gh-a",
    email: "a@example.com",
    displayName: "User A",
    avatarUrl: null,
  });
  const userB = upsertUser(db, clock, {
    provider: "google",
    providerUserId: "g-b",
    email: "b@example.com",
    displayName: "User B",
    avatarUrl: null,
  });
  userAId = userA.id;
  cookieA = createTestSession(app, db, clock, userA.id).cookie;
  cookieB = createTestSession(app, db, clock, userB.id).cookie;
});

afterEach(async () => {
  await app.close();
  db.close();
});

function call(method: "GET" | "POST" | "PATCH" | "DELETE", url: string, cookie?: string, payload?: unknown) {
  return app.inject({
    method,
    url,
    headers: cookie ? { cookie } : undefined,
    payload: payload as object | undefined,
  });
}

async function createList(cookie: string, name: string) {
  const res = await call("POST", "/api/lists", cookie, { name });
  expect(res.statusCode).toBe(201);
  return res.json() as { id: number; name: string; createdAt: string; taskCount: number };
}

/** Tasks API does not exist yet, so rows are inserted directly. */
function insertTasks(listId: number, userId: number, count: number) {
  const stmt = db.prepare(
    "INSERT INTO tasks (list_id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
  );
  for (let i = 0; i < count; i++) {
    stmt.run(listId, userId, `task ${i}`, NOW, NOW);
  }
}

function countTasks(listId: number): number {
  return (
    db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE list_id = ?").get(listId) as { n: number }
  ).n;
}

describe("authentication", () => {
  it.each([
    ["GET", "/api/lists", undefined],
    ["POST", "/api/lists", { name: "x" }],
    ["PATCH", "/api/lists/1", { name: "x" }],
    ["DELETE", "/api/lists/1", undefined],
  ] as const)("%s %s returns 401 without a session", async (method, url, payload) => {
    const res = await call(method, url, undefined, payload);
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({
      error: { code: "unauthorized", message: "Authentication required" },
    });
  });
});

describe("GET /api/lists", () => {
  it("returns only the current user's lists with taskCount 0 for a new list", async () => {
    const listA = await createList(cookieA, "Groceries");

    const resA = await call("GET", "/api/lists", cookieA);
    expect(resA.statusCode).toBe(200);
    expect(resA.json()).toEqual([
      { id: listA.id, name: "Groceries", createdAt: NOW, taskCount: 0 },
    ]);

    const resB = await call("GET", "/api/lists", cookieB);
    expect(resB.json()).toEqual([]);
  });

  it("orders lists by created_at ASC, then id ASC", async () => {
    const first = await createList(cookieA, "First");
    const second = await createList(cookieA, "Second");

    const res = await call("GET", "/api/lists", cookieA);
    expect(res.json().map((l: { id: number }) => l.id)).toEqual([first.id, second.id]);
  });

  it("returns the correct taskCount for lists with tasks inserted via SQL", async () => {
    const withTasks = await createList(cookieA, "Work");
    const empty = await createList(cookieA, "Home");
    insertTasks(withTasks.id, userAId, 3);

    const res = await call("GET", "/api/lists", cookieA);
    const byId = new Map(res.json().map((l: { id: number; taskCount: number }) => [l.id, l.taskCount]));
    expect(byId.get(withTasks.id)).toBe(3);
    expect(byId.get(empty.id)).toBe(0);
  });
});

describe("POST /api/lists", () => {
  it("creates a list with a trimmed name and returns 201", async () => {
    const res = await call("POST", "/api/lists", cookieA, { name: "  Errands  " });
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
    const res = await call("POST", "/api/lists", cookieA, { name });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("validation_error");
    expect(res.json().error.fields).toHaveProperty("name");
  });
});

describe("PATCH /api/lists/:id", () => {
  it("renames the list for its owner", async () => {
    const list = await createList(cookieA, "Old");

    const res = await call("PATCH", `/api/lists/${list.id}`, cookieA, { name: "New" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ id: list.id, name: "New", createdAt: NOW, taskCount: 0 });
  });

  it.each([
    ["empty", ""],
    ["whitespace-only", "   "],
    ["101 characters", "a".repeat(101)],
  ])("rejects a %s name with 400 and fields.name", async (_label, name) => {
    const list = await createList(cookieA, "Keep");

    const res = await call("PATCH", `/api/lists/${list.id}`, cookieA, { name });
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
    const list = await createList(cookieA, "Private");

    const res = await call("PATCH", `/api/lists/${list.id}`, cookieB, { name: "Hijacked" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: "not_found", message: "List not found" } });

    const row = db.prepare("SELECT name FROM lists WHERE id = ?").get(list.id) as { name: string };
    expect(row.name).toBe("Private");
  });
});

describe("DELETE /api/lists/:id", () => {
  it("returns 404 for another user's list and does not delete it", async () => {
    const list = await createList(cookieA, "Private");
    insertTasks(list.id, userAId, 2);

    const res = await call("DELETE", `/api/lists/${list.id}`, cookieB);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: "not_found", message: "List not found" } });

    expect(countTasks(list.id)).toBe(2);
    const still = await call("GET", "/api/lists", cookieA);
    expect(still.json()).toEqual([expect.objectContaining({ id: list.id, taskCount: 2 })]);
  });

  it("removes the list and cascades to its tasks, leaving other lists' tasks intact", async () => {
    const doomed = await createList(cookieA, "Doomed");
    const kept = await createList(cookieA, "Kept");
    insertTasks(doomed.id, userAId, 3);
    insertTasks(kept.id, userAId, 2);

    const res = await call("DELETE", `/api/lists/${doomed.id}`, cookieA);
    expect(res.statusCode).toBe(204);

    expect(countTasks(doomed.id)).toBe(0);
    expect(countTasks(kept.id)).toBe(2);

    const remaining = await call("GET", "/api/lists", cookieA);
    expect(remaining.json()).toEqual([expect.objectContaining({ id: kept.id, taskCount: 2 })]);
  });
});

describe("unknown and invalid ids", () => {
  it.each([
    ["PATCH", { name: "x" }],
    ["DELETE", undefined],
  ] as const)("%s with an unknown id returns 404", async (method, payload) => {
    const res = await call(method, "/api/lists/999999", cookieA, payload);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: "not_found", message: "List not found" } });
  });

  it.each([
    ["PATCH", { name: "x" }],
    ["DELETE", undefined],
  ] as const)("%s with a non-numeric id returns 400 with fields.id", async (method, payload) => {
    const res = await call(method, "/api/lists/abc", cookieA, payload);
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
