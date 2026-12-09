import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { LightMyRequestResponse } from "fastify";
import { shiftDate } from "./clock.js";
import { DEFAULT_CONFIG } from "./config.js";
import type { Notification } from "./services/notifications.js";
import { useHarness, type ListJson } from "./test/harness.js";
import {
  DEFAULT_GITHUB_USER,
  DEFAULT_GOOGLE_USER,
  TEST_APP_URL,
  TEST_CODE,
  buildTestApp,
  startMockProvider,
  type MockProvider,
  type TestApp,
} from "./test/mockProvider.js";
import { closeAllSockets, openSocket } from "./test/wsClient.js";

// One short scenario per mandatory case from the assignment. Names are kept verbatim
// so a reviewer can find each case. Detailed rules live in the dedicated suites.

const TODAY = "2026-12-09"; // the harness clock is fixed at NOW (2026-12-09T12:00Z)
const day = (offset: number) => shiftDate(TODAY, offset);

interface TaskJson {
  id: number;
  listId: number;
  title: string;
}

const h = useHarness();
let mock: MockProvider;
let t: TestApp;

beforeEach(async () => {
  mock = await startMockProvider();
  t = buildTestApp(mock);
});

afterEach(async () => {
  await closeAllSockets();
  await t.close();
  await mock.close();
  vi.useRealTimers();
});

/** "name=value" from the Set-Cookie headers of a response. */
function cookiePair(res: LightMyRequestResponse, name: string): string {
  const header = [res.headers["set-cookie"]].flat().find((c) => c?.startsWith(`${name}=`));
  if (!header) throw new Error(`response has no ${name} cookie`);
  return header.split(";")[0];
}

/** Full SSO flow through /auth/<provider> and the callback. Returns the sid cookie. */
async function signInWith(provider: "google" | "github"): Promise<string> {
  const start = await t.app.inject({ method: "GET", url: `/auth/${provider}` });
  expect(start.statusCode).toBe(302);
  const state = new URL(String(start.headers.location)).searchParams.get("state")!;

  const callback = await t.app.inject({
    method: "GET",
    url: `/auth/${provider}/callback?code=${TEST_CODE}&state=${state}`,
    headers: { cookie: cookiePair(start, "oauth_state") },
  });
  expect(callback.statusCode).toBe(302);
  expect(callback.headers.location).toBe(`${TEST_APP_URL}/`);
  return cookiePair(callback, "sid");
}

async function addTask(cookie: string, listId: number, body: object): Promise<TaskJson> {
  const res = await h.call("POST", `/api/lists/${listId}/tasks`, cookie, body);
  expect(res.statusCode).toBe(201);
  return res.json<TaskJson>();
}

function wsUrl(): string {
  const { port } = h.app.server.address() as AddressInfo;
  return `ws://127.0.0.1:${port}/ws`;
}

/** Overdue, due today and due in 3 days for user A, plus noise: a done task and B's task. */
async function seedNotifyTasks() {
  const work = await h.createList(h.cookieA, "Work");
  const home = await h.createList(h.cookieB, "Home");
  await addTask(h.cookieA, work.id, { title: "overdue", dueDate: day(-1) });
  await addTask(h.cookieA, work.id, { title: "due today", dueDate: TODAY });
  await addTask(h.cookieA, work.id, { title: "due in 3 days", dueDate: day(3) });
  await addTask(h.cookieA, work.id, { title: "done", dueDate: TODAY, status: "done" });
  await addTask(h.cookieB, home.id, { title: "B's task", dueDate: TODAY });
}

const titles = (items: unknown) => (items as Notification[]).map((n) => n.title);

describe("acceptance", () => {
  it("SSO login (mock provider): Google", async () => {
    const sid = await signInWith("google");

    const me = await t.app.inject({ method: "GET", url: "/api/me", headers: { cookie: sid } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual({
      id: expect.any(Number),
      provider: "google",
      email: DEFAULT_GOOGLE_USER.email,
      displayName: DEFAULT_GOOGLE_USER.name,
      avatarUrl: DEFAULT_GOOGLE_USER.picture,
    });
  });

  it("SSO login (mock provider): GitHub", async () => {
    const sid = await signInWith("github");

    const me = await t.app.inject({ method: "GET", url: "/api/me", headers: { cookie: sid } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual({
      id: expect.any(Number),
      provider: "github",
      email: DEFAULT_GITHUB_USER.email,
      displayName: DEFAULT_GITHUB_USER.name,
      avatarUrl: DEFAULT_GITHUB_USER.avatar_url,
    });
  });

  it("user can create a list and a task", async () => {
    // Log in through SSO, then make every request on the same app that issued the session.
    const cookie = await signInWith("google");
    const call = (method: "GET" | "POST", url: string, payload?: object) =>
      t.app.inject({ method, url, headers: { cookie }, payload });

    const createdList = await call("POST", "/api/lists", { name: "Groceries" });
    expect(createdList.statusCode).toBe(201);
    const list = createdList.json<ListJson>();

    const createdTask = await call("POST", `/api/lists/${list.id}/tasks`, { title: "Buy milk" });
    expect(createdTask.statusCode).toBe(201);
    const task = createdTask.json<TaskJson>();

    const lists = (await call("GET", "/api/lists")).json<ListJson[]>();
    expect(lists).toEqual([expect.objectContaining({ id: list.id, name: "Groceries", taskCount: 1 })]);

    const tasks = (await call("GET", `/api/lists/${list.id}/tasks`)).json<TaskJson[]>();
    expect(tasks).toEqual([expect.objectContaining({ id: task.id, listId: list.id, title: "Buy milk" })]);
  });

  it("user cannot access another user's list or tasks", async () => {
    const list = (await h.call("POST", "/api/lists", h.cookieA, { name: "A's list" })).json<ListJson>();
    const task = await addTask(h.cookieA, list.id, { title: "A's task" });

    expect((await h.call("GET", `/api/lists/${list.id}/tasks`, h.cookieB)).statusCode).toBe(404);
    expect((await h.call("GET", `/api/tasks/${task.id}`, h.cookieB)).statusCode).toBe(404);
    expect((await h.call("POST", `/api/lists/${list.id}/tasks`, h.cookieB, { title: "x" })).statusCode).toBe(404);

    expect((await h.call("GET", "/api/lists", h.cookieB)).json()).toEqual([]);
    expect((await h.call("GET", "/api/tasks", h.cookieB)).json()).toEqual([]);
  });

  it("WebSocket sends overdue and due-soon notifications", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await h.app.listen({ port: 0, host: "127.0.0.1" });
    await seedNotifyTasks();

    const socket = await openSocket(wsUrl(), { cookie: h.cookieA });
    expect(await socket.nextMessage()).toEqual({ type: "connected", user: { id: h.userAId } });
    const batch = await socket.nextMessage();

    expect(batch.type).toBe("notifications");
    expect((batch.items as Notification[]).map(({ title, type }) => ({ title, type }))).toEqual([
      { title: "overdue", type: "overdue" },
      { title: "due today", type: "due_soon" },
      { title: "due in 3 days", type: "due_soon" },
    ]);
  });

  it("WebSocket subscribe and ack change server behavior", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await h.app.listen({ port: 0, host: "127.0.0.1" });
    await seedNotifyTasks();

    const socket = await openSocket(wsUrl(), { cookie: h.cookieA });
    await socket.nextMessage(); // connected
    const initial = (await socket.nextMessage()).items as Notification[];
    const dueToday = initial.find((n) => n.title === "due today")!;

    // subscribe to due_soon only: the reply, then a batch with no overdue item
    socket.send({ type: "subscribe", types: ["due_soon"] });
    expect(await socket.nextMessage()).toMatchObject({ type: "subscribed", types: ["due_soon"] });
    expect(titles((await socket.nextMessage()).items)).toEqual(["due today", "due in 3 days"]);

    // ack one id: the reply, then the next periodic batch no longer contains it
    socket.send({ type: "ack", ids: [dueToday.id] });
    expect(await socket.nextMessage()).toEqual({ type: "acked", ids: [dueToday.id] });

    await vi.advanceTimersByTimeAsync(DEFAULT_CONFIG.notifications.intervalMs);
    expect(titles((await socket.nextMessage()).items)).toEqual(["due in 3 days"]);
  });

  it("WebSocket rejects unauthenticated and wrong-origin connections", async () => {
    await h.app.listen({ port: 0, host: "127.0.0.1" });

    await expect(openSocket(wsUrl())).rejects.toMatchObject({
      status: 401,
      body: { error: { code: "unauthorized" } },
    });
    await expect(openSocket(wsUrl(), { cookie: h.cookieA, origin: "https://evil.example" })).rejects.toMatchObject({
      status: 403,
      body: { error: { code: "forbidden_origin" } },
    });
  });
});
