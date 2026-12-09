import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import WebSocket from "ws";
import type Database from "better-sqlite3";
import type { Clock } from "../clock.js";
import { shiftDate } from "../clock.js";
import { DEFAULT_CONFIG } from "../config.js";
import { NOW, useHarness } from "../test/harness.js";
import type { Notification } from "../services/notifications.js";
import type { WsHub } from "./hub.js";

// Client -> server subscribe/ack behavior over a real socket. Only setInterval and
// clearInterval are faked, so socket I/O and vi.getTimerCount() reflect the notifier.

const DEFAULT_INTERVAL_MS = DEFAULT_CONFIG.notifications.intervalMs;
const TODAY = "2026-12-09";
const day = (offset: number) => shiftDate(TODAY, offset);

const state = { now: new Date(NOW) };
const clock: Clock = {
  now: () => new Date(state.now.getTime()),
  todayUtc: () => state.now.toISOString().slice(0, 10),
};

const h = useHarness(clock);

type Msg = Record<string, unknown>;
interface Batch {
  type: string;
  sentAt: string;
  items: Notification[];
}

const opened: WebSocket[] = [];
let listA: number;

function insertTask(
  db: Database.Database,
  t: { listId: number; userId: number; title: string; due: string | null; status?: string },
): number {
  const info = db
    .prepare(
      `INSERT INTO tasks (list_id, user_id, title, status, due_date, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(t.listId, t.userId, t.title, t.status ?? "todo", t.due, NOW, NOW);
  return Number(info.lastInsertRowid);
}

const insertA = (title: string, due: string | null) =>
  insertTask(h.db, { listId: listA, userId: h.userAId, title, due });

function url(): string {
  const { port } = h.app.server.address() as AddressInfo;
  return `ws://127.0.0.1:${port}/ws`;
}

function closeSocket(ws: WebSocket): Promise<void> {
  if (ws.readyState === WebSocket.CLOSED) return Promise.resolve();
  return new Promise((resolve) => {
    ws.once("close", () => resolve());
    ws.close();
  });
}

class HttpRejection extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`rejected with HTTP ${status}`);
  }
}

function connect(headers: Record<string, string> = {}) {
  return new Promise<{ ws: WebSocket; nextMessage: () => Promise<Msg> }>((resolve, reject) => {
    const ws = new WebSocket(url(), { headers });
    opened.push(ws);

    const queue: Msg[] = [];
    const waiters: Array<(msg: Msg) => void> = [];
    ws.on("message", (data) => {
      const msg = JSON.parse(data.toString()) as Msg;
      const waiter = waiters.shift();
      if (waiter) waiter(msg);
      else queue.push(msg);
    });
    const nextMessage = () =>
      queue.length > 0
        ? Promise.resolve(queue.shift() as Msg)
        : new Promise<Msg>((res) => waiters.push(res));

    ws.once("open", () => resolve({ ws, nextMessage }));
    ws.once("unexpected-response", (_req, res) => {
      let raw = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (raw += chunk));
      res.on("end", () => reject(new HttpRejection(res.statusCode ?? 0, JSON.parse(raw))));
    });
    ws.once("error", reject);
  });
}

/** Resolves when the server removes a socket from the hub (the close/error cleanup). */
function nextRemoval(hub: WsHub): Promise<void> {
  const original = hub.remove;
  return new Promise((resolve) => {
    hub.remove = (userId, socket) => {
      hub.remove = original;
      original(userId, socket);
      resolve();
    };
  });
}

async function nextBatch(nextMessage: () => Promise<Msg>): Promise<Batch> {
  return (await nextMessage()) as unknown as Batch;
}

const titles = (items: Notification[]) => items.map((n) => n.title);

/**
 * Sends a message and returns the server's next reply. Use it to check that no
 * notifications frame is queued ahead of a known reply.
 */
async function send(ws: WebSocket, nextMessage: () => Promise<Msg>, payload: unknown): Promise<Msg> {
  ws.send(typeof payload === "string" ? payload : JSON.stringify(payload));
  return nextMessage();
}

/** Asserts that no notifications frame was sent since the last reply: the probe's error is next. */
async function expectNoBatch(ws: WebSocket, nextMessage: () => Promise<Msg>) {
  expect(await send(ws, nextMessage, "{not json")).toMatchObject({
    type: "error",
    code: "bad_message",
  });
}

/** Connects, consumes "connected" and the initial batch, and returns the initial batch. */
async function openWithInitial(cookie = h.cookieA) {
  const conn = await connect({ cookie });
  await conn.nextMessage(); // connected
  const initial = await nextBatch(conn.nextMessage);
  return { ...conn, initial };
}

beforeEach(async () => {
  state.now = new Date(NOW);
  listA = Number(
    h.db.prepare("INSERT INTO lists (user_id, name, created_at) VALUES (?, ?, ?)").run(
      h.userAId,
      "Work",
      NOW,
    ).lastInsertRowid,
  );
  await h.app.listen({ port: 0, host: "127.0.0.1" });
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
});

afterEach(async () => {
  await Promise.all(opened.splice(0).map(closeSocket));
  vi.useRealTimers();
});

describe("subscribe", () => {
  it("types ['due_soon']: replies subscribed, sends a batch without overdue, and keeps filtering ticks", async () => {
    insertA("late", day(-1));
    insertA("soon", day(1));
    const { ws, nextMessage, initial } = await openWithInitial();
    expect(titles(initial.items)).toEqual(["late", "soon"]);

    const reply = await send(ws, nextMessage, { type: "subscribe", types: ["due_soon"] });
    expect(reply).toEqual({ type: "subscribed", types: ["due_soon"], intervalSec: 60 });
    expect(titles((await nextBatch(nextMessage)).items)).toEqual(["soon"]);

    await vi.advanceTimersByTimeAsync(DEFAULT_INTERVAL_MS);
    expect(titles((await nextBatch(nextMessage)).items)).toEqual(["soon"]);
  });

  it("types []: replies subscribed, sends an empty batch, and then sends no periodic messages", async () => {
    insertA("late", day(-1));
    const { ws, nextMessage } = await openWithInitial();

    expect(await send(ws, nextMessage, { type: "subscribe", types: [] })).toEqual({
      type: "subscribed",
      types: [],
      intervalSec: 60,
    });
    expect(await nextBatch(nextMessage)).toMatchObject({ type: "notifications", items: [] });

    await vi.advanceTimersByTimeAsync(DEFAULT_INTERVAL_MS * 3);
    await expectNoBatch(ws, nextMessage);
  });

  it("re-enabling a type brings its items back in the batch right away", async () => {
    insertA("late", day(-1));
    insertA("soon", day(1));
    const { ws, nextMessage } = await openWithInitial();

    await send(ws, nextMessage, { type: "subscribe", types: ["due_soon"] });
    await nextBatch(nextMessage); // batch without overdue

    expect(await send(ws, nextMessage, { type: "subscribe", types: ["overdue", "due_soon"] })).toMatchObject(
      { type: "subscribed", types: ["overdue", "due_soon"] },
    );
    expect(titles((await nextBatch(nextMessage)).items)).toEqual(["late", "soon"]);
  });

  it("intervalSec 5: the next batch arrives after 5 s, not after the old 60 s default, with one timer", async () => {
    insertA("late", day(-1));
    const { ws, nextMessage } = await openWithInitial();
    expect(vi.getTimerCount()).toBe(1);

    expect(await send(ws, nextMessage, { type: "subscribe", intervalSec: 5 })).toEqual({
      type: "subscribed",
      types: ["overdue", "due_soon"],
      intervalSec: 5,
    });
    await nextBatch(nextMessage); // immediate batch
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(4999);
    await expectNoBatch(ws, nextMessage);

    await vi.advanceTimersByTimeAsync(1);
    expect(await nextBatch(nextMessage)).toMatchObject({ type: "notifications" });
    expect(vi.getTimerCount()).toBe(1);
  });

  it("omitted fields keep their current value; deduplicated types are echoed", async () => {
    insertA("late", day(-1));
    const { ws, nextMessage } = await openWithInitial();

    await send(ws, nextMessage, { type: "subscribe", types: ["due_soon", "due_soon"] });
    await nextBatch(nextMessage);

    expect(await send(ws, nextMessage, { type: "subscribe", intervalSec: 120 })).toEqual({
      type: "subscribed",
      types: ["due_soon"],
      intervalSec: 120,
    });
    await nextBatch(nextMessage);
    expect(vi.getTimerCount()).toBe(1);
  });
});

describe("ack", () => {
  it("acking one id: replies acked; later ticks and subscribe batches omit it, others remain", async () => {
    const lateId = `overdue:${insertA("late", day(-1))}:${day(-1)}`;
    insertA("soon", day(1));
    const { ws, nextMessage, initial } = await openWithInitial();
    expect(initial.items.map((n) => n.id)).toContain(lateId);

    expect(await send(ws, nextMessage, { type: "ack", ids: [lateId] })).toEqual({
      type: "acked",
      ids: [lateId],
    });

    await vi.advanceTimersByTimeAsync(DEFAULT_INTERVAL_MS);
    expect(titles((await nextBatch(nextMessage)).items)).toEqual(["soon"]);

    await send(ws, nextMessage, { type: "subscribe", types: ["overdue", "due_soon"] });
    expect(titles((await nextBatch(nextMessage)).items)).toEqual(["soon"]);
  });

  it("is idempotent: acking the same id twice gives the same result", async () => {
    const lateId = `overdue:${insertA("late", day(-1))}:${day(-1)}`;
    insertA("soon", day(1));
    const { ws, nextMessage } = await openWithInitial();

    expect(await send(ws, nextMessage, { type: "ack", ids: [lateId] })).toEqual({
      type: "acked",
      ids: [lateId],
    });
    expect(await send(ws, nextMessage, { type: "ack", ids: [lateId] })).toEqual({
      type: "acked",
      ids: [lateId],
    });

    await vi.advanceTimersByTimeAsync(DEFAULT_INTERVAL_MS);
    expect(titles((await nextBatch(nextMessage)).items)).toEqual(["soon"]);
  });

  it("accepts an id that matches the format but is not a current notification, and changes nothing", async () => {
    insertA("late", day(-1));
    const { ws, nextMessage, initial } = await openWithInitial();

    expect(
      await send(ws, nextMessage, { type: "ack", ids: ["due_soon:99999:2030-01-01"] }),
    ).toEqual({ type: "acked", ids: ["due_soon:99999:2030-01-01"] });

    await vi.advanceTimersByTimeAsync(DEFAULT_INTERVAL_MS);
    expect((await nextBatch(nextMessage)).items).toEqual(initial.items);
  });

  it("a changed due date produces a new id that is not acked, so it notifies again", async () => {
    const taskId = insertA("moving", day(-1));
    const oldId = `overdue:${taskId}:${day(-1)}`;
    const { ws, nextMessage } = await openWithInitial();
    await send(ws, nextMessage, { type: "ack", ids: [oldId] });

    h.db.prepare("UPDATE tasks SET due_date = ? WHERE id = ?").run(day(-2), taskId);
    await vi.advanceTimersByTimeAsync(DEFAULT_INTERVAL_MS);

    expect((await nextBatch(nextMessage)).items.map((n) => n.id)).toEqual([
      `overdue:${taskId}:${day(-2)}`,
    ]);
  });

  it("prunes an acked id once its task is done, so reopening the task notifies again", async () => {
    const taskId = insertA("late", day(-1));
    const id = `overdue:${taskId}:${day(-1)}`;
    const { ws, nextMessage } = await openWithInitial();
    await send(ws, nextMessage, { type: "ack", ids: [id] });

    await vi.advanceTimersByTimeAsync(DEFAULT_INTERVAL_MS); // acked and still present: no batch
    await expectNoBatch(ws, nextMessage);

    h.db.prepare("UPDATE tasks SET status = 'done' WHERE id = ?").run(taskId);
    await vi.advanceTimersByTimeAsync(DEFAULT_INTERVAL_MS); // tick prunes the id; nothing to send
    await expectNoBatch(ws, nextMessage);

    h.db.prepare("UPDATE tasks SET status = 'todo' WHERE id = ?").run(taskId);
    await vi.advanceTimersByTimeAsync(DEFAULT_INTERVAL_MS);
    expect((await nextBatch(nextMessage)).items.map((n) => n.id)).toEqual([id]);
  });

  it("caps the acked set at 1000 by dropping the oldest, so the oldest id notifies again", async () => {
    const oldestId = `overdue:${insertA("late", day(-1))}:${day(-1)}`;
    const { ws, nextMessage } = await openWithInitial();

    await send(ws, nextMessage, { type: "ack", ids: [oldestId] });
    // 1000 more ids that are not current notifications: 1001 in total, so the oldest is dropped.
    for (let chunk = 0; chunk < 10; chunk++) {
      const ids = Array.from({ length: 100 }, (_, i) => `overdue:${900_000 + chunk * 100 + i}:2026-01-01`);
      await send(ws, nextMessage, { type: "ack", ids });
    }

    await vi.advanceTimersByTimeAsync(DEFAULT_INTERVAL_MS);
    expect((await nextBatch(nextMessage)).items.map((n) => n.id)).toEqual([oldestId]);
  });
});

describe("two connections of one user", () => {
  it("an ack on one connection does not affect the other", async () => {
    const lateId = `overdue:${insertA("late", day(-1))}:${day(-1)}`;
    insertA("soon", day(1));
    const first = await openWithInitial();
    const second = await openWithInitial();

    await send(first.ws, first.nextMessage, { type: "ack", ids: [lateId] });
    await vi.advanceTimersByTimeAsync(DEFAULT_INTERVAL_MS);

    expect(titles((await nextBatch(first.nextMessage)).items)).toEqual(["soon"]);
    expect(titles((await nextBatch(second.nextMessage)).items)).toEqual(["late", "soon"]);
  });

  it("subscribe settings are independent per connection", async () => {
    insertA("late", day(-1));
    insertA("soon", day(1));
    const first = await openWithInitial();
    const second = await openWithInitial();

    await send(first.ws, first.nextMessage, { type: "subscribe", types: ["due_soon"] });
    await nextBatch(first.nextMessage);

    await vi.advanceTimersByTimeAsync(DEFAULT_INTERVAL_MS);
    expect(titles((await nextBatch(first.nextMessage)).items)).toEqual(["soon"]);
    expect(titles((await nextBatch(second.nextMessage)).items)).toEqual(["late", "soon"]);
  });
});

describe("validation errors", () => {
  it("return validation_error with the right field, and the connection stays usable", async () => {
    insertA("soon", day(1));
    const { ws, nextMessage } = await openWithInitial();

    const cases: Array<[unknown, string]> = [
      [{ type: "subscribe", intervalSec: 4 }, "intervalSec"],
      [{ type: "subscribe", intervalSec: 3601 }, "intervalSec"],
      [{ type: "subscribe", types: ["weekly"] }, "types"],
      [{ type: "subscribe" }, "message"],
      [{ type: "ack", ids: [] }, "ids"],
      [{ type: "ack", ids: ["not-an-id"] }, "ids"],
    ];
    for (const [payload, field] of cases) {
      expect(await send(ws, nextMessage, payload)).toEqual({
        type: "error",
        code: "validation_error",
        message: expect.any(String),
        field,
      });
      expect(ws.readyState).toBe(WebSocket.OPEN);
    }

    expect(await send(ws, nextMessage, { type: "subscribe", types: ["due_soon"] })).toMatchObject({
      type: "subscribed",
    });
    await nextBatch(nextMessage);
    expect(vi.getTimerCount()).toBe(1);
  });
});

describe("timers and lifecycle", () => {
  it("keeps one timer through repeated subscribe calls and clears it on close", async () => {
    insertA("late", day(-1));
    const { ws, nextMessage } = await openWithInitial();

    for (const payload of [
      { type: "subscribe", intervalSec: 5 },
      { type: "subscribe", intervalSec: 30, types: ["overdue"] },
      { type: "subscribe", types: [] },
    ]) {
      await send(ws, nextMessage, payload);
      await nextBatch(nextMessage);
      expect(vi.getTimerCount()).toBe(1);
    }

    const removed = nextRemoval(h.app.wsHub);
    await closeSocket(ws);
    await removed;

    expect(vi.getTimerCount()).toBe(0);
  });

  it("an unauthenticated connection still gets 401 and no timer", async () => {
    insertA("late", day(-1));
    const err = await connect({}).then(
      () => null,
      (e: unknown) => e,
    );

    expect(err).toBeInstanceOf(HttpRejection);
    expect((err as HttpRejection).status).toBe(401);
    expect(vi.getTimerCount()).toBe(0);
  });
});
