import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import type { InjectOptions } from "fastify";
import { buildApp } from "../app.js";
import { fixedClock } from "../clock.js";
import { openDb } from "../db/db.js";
import { createTestSession } from "../auth/testing.js";
import { SESSION_COOKIE } from "../auth/sessions.js";
import { UNAUTHORIZED_BODY } from "../auth/requireAuth.js";
import { NOW, SECRET, expectValidationFields, useHarness } from "../test/harness.js";

// Systematic authorization matrix. Fixture (fresh per test):
//   user A: list A (task A), list A2 (task A2)
//   user B: list B (task B)
//   anonymous: no cookie
// Every test that touches A's data also checks that A's data is unchanged afterwards.

const TODAY = "2026-12-09"; // NOW's UTC date
const MISSING = 999999;

interface TaskJson {
  id: number;
  listId: number;
  title: string;
}

const h = useHarness();

let S: { listA: number; listA2: number; listB: number; taskA: number; taskA2: number; taskB: number };

async function createTask(cookie: string, listId: number, body: object): Promise<TaskJson> {
  const res = await h.call("POST", `/api/lists/${listId}/tasks`, cookie, body);
  expect(res.statusCode).toBe(201);
  return res.json<TaskJson>();
}

/** Replaces {listA} / {taskA} style placeholders in a URL template. */
function fill(template: string, ids: Record<string, number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(ids[key]));
}

/** Everything user A can see, plus global row counts (catches rows B created or deleted). */
async function snapshot() {
  const lists = await h.call("GET", "/api/lists", h.cookieA);
  const tasks = await h.call("GET", "/api/tasks", h.cookieA);
  expect(lists.statusCode).toBe(200);
  expect(tasks.statusCode).toBe(200);
  const totals = h.db
    .prepare("SELECT (SELECT COUNT(*) FROM lists) AS lists, (SELECT COUNT(*) FROM tasks) AS tasks")
    .get();
  return { aLists: lists.json(), aTasks: tasks.json(), totals };
}

function tasksInList(listId: number): number {
  return (h.db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE list_id = ?").get(listId) as { n: number }).n;
}

function taskRow(id: number) {
  return h.db.prepare("SELECT list_id, user_id, title FROM tasks WHERE id = ?").get(id) as
    | { list_id: number; user_id: number; title: string }
    | undefined;
}

/** Standard not_found shape: exactly { error: { code, message } }, no extra keys such as fields. */
function expectStandardNotFound(res: { statusCode: number; json(): any }) {
  expect(res.statusCode).toBe(404);
  const body = res.json();
  expect(Object.keys(body)).toEqual(["error"]);
  expect(Object.keys(body.error).sort()).toEqual(["code", "message"]);
  expect(body.error.code).toBe("not_found");
}

beforeEach(async () => {
  const listA = await h.createList(h.cookieA, "A: Work");
  const listA2 = await h.createList(h.cookieA, "A: Home");
  const listB = await h.createList(h.cookieB, "B: Work");
  const taskA = await createTask(h.cookieA, listA.id, {
    title: "Quarterly secret report",
    status: "done",
    priority: "high",
    dueDate: TODAY,
  });
  const taskA2 = await createTask(h.cookieA, listA2.id, { title: "Water plants" });
  const taskB = await createTask(h.cookieB, listB.id, {
    title: "Buy milk",
    priority: "high",
    dueDate: TODAY,
  });
  S = {
    listA: listA.id,
    listA2: listA2.id,
    listB: listB.id,
    taskA: taskA.id,
    taskA2: taskA2.id,
    taskB: taskB.id,
  };
});

// ---------------------------------------------------------------------------
// 1. Endpoint matrix
// ---------------------------------------------------------------------------

type Method = "GET" | "POST" | "PATCH" | "DELETE";

interface Endpoint {
  name: string;
  method: Method;
  url: string;
  payload?: object;
}

/** Every /api endpoint that touches lists or tasks, addressed at A's resources. */
const ENDPOINTS: Endpoint[] = [
  { name: "GET /api/lists", method: "GET", url: "/api/lists" },
  { name: "POST /api/lists", method: "POST", url: "/api/lists", payload: { name: "Intruder" } },
  { name: "PATCH /api/lists/:id", method: "PATCH", url: "/api/lists/{listA}", payload: { name: "Pwned" } },
  { name: "DELETE /api/lists/:id", method: "DELETE", url: "/api/lists/{listA}" },
  { name: "GET /api/lists/:listId/tasks", method: "GET", url: "/api/lists/{listA}/tasks" },
  {
    name: "POST /api/lists/:listId/tasks",
    method: "POST",
    url: "/api/lists/{listA}/tasks",
    payload: { title: "Intruder" },
  },
  { name: "GET /api/tasks", method: "GET", url: "/api/tasks" },
  { name: "GET /api/tasks/:id", method: "GET", url: "/api/tasks/{taskA}" },
  { name: "PATCH /api/tasks/:id", method: "PATCH", url: "/api/tasks/{taskA}", payload: { title: "Pwned" } },
  { name: "DELETE /api/tasks/:id", method: "DELETE", url: "/api/tasks/{taskA}" },
];

type CredentialKind = "anonymous" | "random-string" | "unsigned-session-id" | "modified-signature" | "tampered-value";

const CREDENTIALS: CredentialKind[] = [
  "anonymous",
  "random-string",
  "unsigned-session-id",
  "modified-signature",
  "tampered-value",
];

/** Builds the Cookie header for each kind of bad credential. Undefined means no cookie. */
function cookieFor(kind: CredentialKind): string | undefined {
  switch (kind) {
    case "anonymous":
      return undefined;
    case "random-string":
      return `${SESSION_COOKIE}=${randomBytes(32).toString("hex")}`;
    case "unsigned-session-id": {
      // A real session id, but without the signature the server requires.
      const { sessionId } = createTestSession(h.app, h.db, h.clock, h.userAId);
      return `${SESSION_COOKIE}=${sessionId}`;
    }
    case "modified-signature": {
      // A's genuine cookie with the last signature character changed.
      const { cookie } = createTestSession(h.app, h.db, h.clock, h.userAId);
      const signed = decodeURIComponent(cookie.slice(`${SESSION_COOKIE}=`.length));
      const last = signed.slice(-1);
      const flipped = signed.slice(0, -1) + (last === "A" ? "B" : "A");
      return `${SESSION_COOKIE}=${encodeURIComponent(flipped)}`;
    }
    case "tampered-value": {
      // B's session id carrying A's signature: the signature must bind the value.
      const a = createTestSession(h.app, h.db, h.clock, h.userAId);
      const b = createTestSession(h.app, h.db, h.clock, h.userBId);
      const signedA = decodeURIComponent(a.cookie.slice(`${SESSION_COOKIE}=`.length));
      const sigA = signedA.slice(signedA.lastIndexOf(".") + 1);
      return `${SESSION_COOKIE}=${encodeURIComponent(`s:${b.sessionId}.${sigA}`)}`;
    }
  }
}

const UNAUTH_CASES = ENDPOINTS.flatMap((endpoint) =>
  CREDENTIALS.map((credential) => ({ name: endpoint.name, credential, endpoint })),
);

describe("endpoint matrix: missing or bad credentials", () => {
  it.each(UNAUTH_CASES)("$name with $credential credentials -> 401, A's data unchanged", async ({ endpoint, credential }) => {
    const before = await snapshot();

    const res = await h.call(
      endpoint.method,
      fill(endpoint.url, { listA: S.listA, taskA: S.taskA }),
      cookieFor(credential),
      endpoint.payload,
    );

    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual(UNAUTHORIZED_BODY);
    expect(await snapshot()).toEqual(before);
  });
});

// B acting on A's resources. Each row names an id-addressed endpoint.
const FOREIGN_CASES: { name: string; method: Method; template: string; payload?: object }[] = [
  { name: "PATCH /api/lists/:id", method: "PATCH", template: "/api/lists/{listA}", payload: { name: "Pwned" } },
  { name: "DELETE /api/lists/:id", method: "DELETE", template: "/api/lists/{listA}" },
  { name: "GET /api/lists/:listId/tasks", method: "GET", template: "/api/lists/{listA}/tasks" },
  {
    name: "POST /api/lists/:listId/tasks",
    method: "POST",
    template: "/api/lists/{listA}/tasks",
    payload: { title: "Intruder" },
  },
  { name: "GET /api/tasks?listId=", method: "GET", template: "/api/tasks?listId={listA}" },
  { name: "GET /api/tasks/:id", method: "GET", template: "/api/tasks/{taskA}" },
  { name: "PATCH /api/tasks/:id", method: "PATCH", template: "/api/tasks/{taskA}", payload: { title: "Pwned" } },
  { name: "DELETE /api/tasks/:id", method: "DELETE", template: "/api/tasks/{taskA}" },
];

describe("endpoint matrix: B acting on A's resources", () => {
  it.each(FOREIGN_CASES)(
    "$name: 404 identical to a missing id, nothing changes",
    async ({ method, template, payload }) => {
      const before = await snapshot();
      const tasksInA = tasksInList(S.listA);

      const foreign = await h.call(method, fill(template, { listA: S.listA, taskA: S.taskA }), h.cookieB, payload);
      expectStandardNotFound(foreign);

      const missing = await h.call(method, fill(template, { listA: MISSING, taskA: MISSING }), h.cookieB, payload);
      expectStandardNotFound(missing);

      // Same status and body whether or not the id exists: no existence leak.
      expect(foreign.body).toBe(missing.body);

      expect(await snapshot()).toEqual(before);
      expect(tasksInList(S.listA)).toBe(tasksInA);
    },
  );
});

// ---------------------------------------------------------------------------
// 2. Leak checks via collection endpoints
// ---------------------------------------------------------------------------

describe("collection endpoints do not leak other users' data", () => {
  it("B's GET /api/lists contains only B's lists", async () => {
    const extra = await h.createList(h.cookieB, "B: Errands");

    const res = await h.call("GET", "/api/lists", h.cookieB);
    expect(res.json<{ id: number }[]>().map((l) => l.id)).toEqual([S.listB, extra.id]);
  });

  it.each([
    { label: "q matching A's task title", query: "q=secret", expected: (): number[] => [] },
    { label: "status matching A's done task", query: "status=done", expected: (): number[] => [] },
    { label: "status matching A's todo task too", query: "status=todo", expected: () => [S.taskB] },
    { label: "priority=high (A has one too)", query: "priority=high", expected: () => [S.taskB] },
    { label: "due=today (A has one too)", query: "due=today", expected: () => [S.taskB] },
    { label: "due=next7", query: "due=next7", expected: () => [S.taskB] },
    { label: "due=overdue", query: "due=overdue", expected: (): number[] => [] },
    { label: "q + priority + due combined", query: "q=milk&priority=high&due=today", expected: () => [S.taskB] },
  ])("B's GET /api/tasks with $label never includes A's tasks", async ({ query, expected }) => {
    const res = await h.call("GET", `/api/tasks?${query}`, h.cookieB);
    expect(res.statusCode).toBe(200);
    const ids = res.json<TaskJson[]>().map((t) => t.id);

    expect(ids).toEqual(expected());
    expect(ids).not.toContain(S.taskA);
    expect(ids).not.toContain(S.taskA2);
  });

  it("A's taskCount counts only A's tasks, and B's taskCount counts only B's", async () => {
    await createTask(h.cookieB, S.listB, { title: "B two" });
    await createTask(h.cookieB, S.listB, { title: "B three" });

    const aLists = (await h.call("GET", "/api/lists", h.cookieA)).json<{ id: number; taskCount: number }[]>();
    const bLists = (await h.call("GET", "/api/lists", h.cookieB)).json<{ id: number; taskCount: number }[]>();

    expect(Object.fromEntries(aLists.map((l) => [l.id, l.taskCount]))).toEqual({ [S.listA]: 1, [S.listA2]: 1 });
    expect(Object.fromEntries(bLists.map((l) => [l.id, l.taskCount]))).toEqual({ [S.listB]: 3 });
  });
});

// ---------------------------------------------------------------------------
// 3. Mass assignment and ownership tampering
// ---------------------------------------------------------------------------

describe("mass assignment and ownership tampering", () => {
  it.each([
    { key: "userId", value: () => h.userBId },
    { key: "user_id", value: () => h.userBId },
    { key: "listId", value: () => S.listB },
  ])("POST task rejects '$key' in the body with 400 and creates nothing", async ({ key, value }) => {
    const before = await snapshot();

    const res = await h.call("POST", `/api/lists/${S.listA2}/tasks`, h.cookieA, {
      title: "Smuggled",
      [key]: value(),
    });
    expectValidationFields(res, [key]);

    expect(await snapshot()).toEqual(before);
    expect(tasksInList(S.listB)).toBe(1);
  });

  it("a plain POST creates the task for the session user in the list from the URL", async () => {
    const created = await createTask(h.cookieA, S.listA2, { title: "Ok" });

    expect(created.listId).toBe(S.listA2);
    expect(taskRow(created.id)).toEqual({ list_id: S.listA2, user_id: h.userAId, title: "Ok" });
  });

  it.each([
    { key: "listId", value: () => S.listB },
    { key: "userId", value: () => h.userBId },
    { key: "user_id", value: () => h.userBId },
  ])("PATCH task rejects '$key' with 400 and cannot move the task", async ({ key, value }) => {
    const before = await snapshot();

    const res = await h.call("PATCH", `/api/tasks/${S.taskA}`, h.cookieA, { [key]: value() });
    expectValidationFields(res, [key]);

    expect(taskRow(S.taskA)).toEqual({ list_id: S.listA, user_id: h.userAId, title: "Quarterly secret report" });
    expect(await snapshot()).toEqual(before);
  });
});

// ---------------------------------------------------------------------------
// 4. Session isolation
// ---------------------------------------------------------------------------

describe("session isolation", () => {
  it("A's logout ends only A's session; B's session keeps working", async () => {
    const logout = await h.call("POST", "/api/logout", h.cookieA);
    expect(logout.statusCode).toBe(204);

    const bLists = await h.call("GET", "/api/lists", h.cookieB);
    expect(bLists.statusCode).toBe(200);

    const aOld = await h.call("GET", "/api/lists", h.cookieA);
    expect(aOld.statusCode).toBe(401);
    expect(aOld.json()).toEqual(UNAUTHORIZED_BODY);
  });

  it("a session whose user row was deleted gets 401 on /api/me and list endpoints", async () => {
    // Precondition: the session is valid before its user disappears.
    expect((await h.call("GET", "/api/me", h.cookieA)).statusCode).toBe(200);

    h.db.prepare("DELETE FROM users WHERE id = ?").run(h.userAId);

    const me = await h.call("GET", "/api/me", h.cookieA);
    expect(me.statusCode).toBe(401);
    expect(me.json()).toEqual(UNAUTHORIZED_BODY);

    const lists = await h.call("GET", "/api/lists", h.cookieA);
    expect(lists.statusCode).toBe(401);
    expect(lists.json()).toEqual(UNAUTHORIZED_BODY);

    // Unrelated users are unaffected.
    expect((await h.call("GET", "/api/lists", h.cookieB)).statusCode).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// 5. Route guard: every /api route except the public ones rejects anonymous calls
// ---------------------------------------------------------------------------

describe("route guard", () => {
  it("every /api route except GET /api/health and POST /api/logout returns 401 for an anonymous request", async () => {
    const db = openDb(":memory:");
    const app = buildApp({ db, clock: fixedClock(NOW), sessionSecret: SECRET });

    // Collect routes as Fastify registers them (plugins load on ready()).
    const routes: { method: string; url: string }[] = [];
    app.addHook("onRoute", (opts) => {
      for (const method of ([] as string[]).concat(opts.method)) {
        routes.push({ method, url: opts.url });
      }
    });

    try {
      await app.ready();

      const apiRoutes = routes.filter((r) => r.url.startsWith("/api/"));
      // Guard against an empty or broken introspection making the test vacuous.
      expect(apiRoutes).toEqual(
        expect.arrayContaining([
          { method: "GET", url: "/api/lists" },
          { method: "POST", url: "/api/lists" },
          { method: "GET", url: "/api/tasks" },
          { method: "GET", url: "/api/me" },
          { method: "POST", url: "/api/logout" },
        ]),
      );

      const isPublic = (r: { method: string; url: string }) =>
        (r.url === "/api/health" && (r.method === "GET" || r.method === "HEAD")) ||
        (r.url === "/api/logout" && r.method === "POST");

      const unguarded: string[] = [];
      for (const route of apiRoutes.filter((r) => !isPublic(r))) {
        const url = route.url.replace(/:\w+/g, "1");
        const res = await app.inject({ method: route.method as InjectOptions["method"], url });
        // HEAD responses have no body; the auto-generated HEAD twin only needs the 401 status.
        const bodyOk = route.method === "HEAD" || res.body === JSON.stringify(UNAUTHORIZED_BODY);
        if (res.statusCode !== 401 || !bodyOk) {
          unguarded.push(`${route.method} ${route.url} -> ${res.statusCode}`);
        }
      }
      expect(unguarded).toEqual([]);
    } finally {
      await app.close();
      db.close();
    }
  });
});
