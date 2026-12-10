import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import WebSocket from "ws";
import type Database from "better-sqlite3";
import type { Clock } from "../clock.js";
import { shiftDate } from "../clock.js";
import { DEFAULT_CONFIG } from "../config.js";
import { NOW, useHarness } from "../test/harness.js";
import { computeNotifications, MAX_NOTIFICATIONS, type Notification } from "../services/notifications.js";
import { createWsHub, type WsHub } from "./hub.js";
import { createNotifier } from "./notifier.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const TODAY = "2026-12-09";
const day = (offset: number) => shiftDate(TODAY, offset);

/** A clock whose instant tests can move forward (the harness clock is fixed). */
const state = { now: new Date(NOW) };
const clock: Clock = {
  now: () => new Date(state.now.getTime()),
  todayUtc: () => state.now.toISOString().slice(0, 10),
};

const h = useHarness(clock);

function insertList(db: Database.Database, userId: number, name: string): number {
  const info = db
    .prepare("INSERT INTO lists (user_id, name, created_at) VALUES (?, ?, ?)")
    .run(userId, name, NOW);
  return Number(info.lastInsertRowid);
}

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

function compute(userId: number, opts?: Parameters<typeof computeNotifications>[3]) {
  return computeNotifications(h.db, clock, userId, opts);
}

function titles(items: Notification[]): string[] {
  return items.map((n) => n.title);
}

function byTitle(items: Notification[], title: string): Notification | undefined {
  return items.find((n) => n.title === title);
}

describe("computeNotifications: rules", () => {
  let listA: number;
  let listB: number;

  beforeEach(() => {
    listA = insertList(h.db, h.userAId, "Work");
    listB = insertList(h.db, h.userBId, "Home");
  });

  const insertA = (title: string, due: string | null, status?: string) =>
    insertTask(h.db, { listId: listA, userId: h.userAId, title, due, status });

  it("includes overdue tasks due yesterday and 10 days ago", () => {
    insertA("yesterday", day(-1));
    insertA("ten days", day(-10));

    const overdue = compute(h.userAId).filter((n) => n.type === "overdue");

    expect(titles(overdue).sort()).toEqual(["ten days", "yesterday"]);
  });

  it("does not treat a task due today as overdue", () => {
    insertA("today", day(0));

    expect(byTitle(compute(h.userAId), "today")?.type).toBe("due_soon");
  });

  it("includes due_soon tasks due today, +1 and +3, and excludes +4", () => {
    insertA("today", day(0));
    insertA("plus one", day(1));
    insertA("plus three", day(3));
    insertA("plus four", day(4));

    const items = compute(h.userAId);

    expect(byTitle(items, "today")?.type).toBe("due_soon");
    expect(byTitle(items, "plus one")?.type).toBe("due_soon");
    expect(byTitle(items, "plus three")?.type).toBe("due_soon");
    expect(byTitle(items, "plus four")).toBeUndefined();
  });

  it("excludes done tasks", () => {
    insertA("done overdue", day(-2), "done");
    insertA("done today", day(0), "done");

    expect(compute(h.userAId)).toEqual([]);
  });

  it("excludes tasks without a due date", () => {
    insertA("undated", null);

    expect(compute(h.userAId)).toEqual([]);
  });

  it("never includes another user's tasks", () => {
    insertTask(h.db, { listId: listB, userId: h.userBId, title: "b overdue", due: day(-1) });

    expect(compute(h.userAId)).toEqual([]);
    expect(titles(compute(h.userBId))).toEqual(["b overdue"]);
  });

  it("returns the full notification shape with listName and daysUntilDue", () => {
    const taskId = insertA("pay rent", day(-1));

    expect(compute(h.userAId)).toEqual([
      {
        id: `overdue:${taskId}:${day(-1)}`,
        type: "overdue",
        taskId,
        listId: listA,
        listName: "Work",
        title: "pay rent",
        dueDate: day(-1),
        daysUntilDue: -1,
      },
    ]);
  });

  it("reports daysUntilDue: negative when overdue, 0 today, positive up to +3", () => {
    insertA("ten", day(-10));
    insertA("today", day(0));
    insertA("three", day(3));

    const items = compute(h.userAId);

    expect(byTitle(items, "ten")?.daysUntilDue).toBe(-10);
    expect(byTitle(items, "today")?.daysUntilDue).toBe(0);
    expect(byTitle(items, "three")?.daysUntilDue).toBe(3);
  });

  it("orders overdue (oldest first), then due_soon (soonest first), ties by task id", () => {
    insertA("soon +3", day(3));
    insertA("today", day(0));
    insertA("overdue -1", day(-1));
    insertA("overdue -10", day(-10));
    insertA("tie first", day(1));
    insertA("tie second", day(1));

    expect(titles(compute(h.userAId))).toEqual([
      "overdue -10",
      "overdue -1",
      "today",
      "tie first",
      "tie second",
      "soon +3",
    ]);
  });

  it("caps the result at 100 items, keeping the first in the sort order", () => {
    h.db.transaction(() => {
      for (let i = 1; i <= 120; i++) insertA(`t${i}`, day(-i));
    })();

    const items = compute(h.userAId);

    expect(items).toHaveLength(MAX_NOTIFICATIONS);
    expect(items[0].daysUntilDue).toBe(-120);
    expect(items[99].daysUntilDue).toBe(-21);
  });

  it("filters by types, and includes both by default", () => {
    insertA("overdue", day(-1));
    insertA("soon", day(1));

    expect(titles(compute(h.userAId, { types: ["overdue"] }))).toEqual(["overdue"]);
    expect(titles(compute(h.userAId, { types: ["due_soon"] }))).toEqual(["soon"]);
    expect(titles(compute(h.userAId)).sort()).toEqual(["overdue", "soon"]);
  });

  it("returns [] without querying when types is empty", () => {
    insertA("overdue", day(-1));
    const spy = vi.spyOn(h.db, "prepare");

    expect(compute(h.userAId, { types: [] })).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("changes the id when the due date changes", () => {
    const taskId = insertA("moving", day(0));
    const before = compute(h.userAId)[0].id;
    expect(before).toBe(`due_soon:${taskId}:${day(0)}`);

    h.db.prepare("UPDATE tasks SET due_date = ? WHERE id = ?").run(day(1), taskId);

    expect(compute(h.userAId)[0].id).toBe(`due_soon:${taskId}:${day(1)}`);
  });

  it("hides a notification only when an ack has the same task, type and due date", () => {
    const taskId = insertA("acked", day(-1));
    insertA("not acked", day(-1));
    h.db
      .prepare(
        "INSERT INTO notification_acks (user_id, task_id, type, due_date, acked_at) VALUES (?, ?, 'overdue', ?, ?)",
      )
      .run(h.userAId, taskId, day(-1), NOW);

    expect(titles(compute(h.userAId))).toEqual(["not acked"]);

    // An ack of another type for the same task and date does not hide the overdue item.
    h.db
      .prepare("DELETE FROM notification_acks WHERE task_id = ?")
      .run(taskId);
    h.db
      .prepare(
        "INSERT INTO notification_acks (user_id, task_id, type, due_date, acked_at) VALUES (?, ?, 'due_soon', ?, ?)",
      )
      .run(h.userAId, taskId, day(-1), NOW);
    expect(titles(compute(h.userAId)).sort()).toEqual(["acked", "not acked"]);
  });
});

// ---------------------------------------------------------------------------
// WebSocket: periodic batches. Only setInterval/clearInterval are faked, so
// socket I/O and vi.getTimerCount() reflect just the notifier's timers.
// ---------------------------------------------------------------------------

type Msg = Record<string, unknown>;
interface Batch {
  type: string;
  sentAt: string;
  items: Notification[];
}

const opened: WebSocket[] = [];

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

const ids = (batch: Batch) => batch.items.map((n) => n.id);

describe("GET /ws: notifications", () => {
  let listA: number;
  let listB: number;

  beforeEach(async () => {
    state.now = new Date(NOW);
    listA = insertList(h.db, h.userAId, "Work");
    listB = insertList(h.db, h.userBId, "Home");
    await h.app.listen({ port: 0, host: "127.0.0.1" });
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });

  afterEach(async () => {
    await Promise.all(opened.splice(0).map(closeSocket));
    vi.useRealTimers();
  });

  const insertA = (title: string, due: string | null) =>
    insertTask(h.db, { listId: listA, userId: h.userAId, title, due });

  it("sends the initial batch right after connected", async () => {
    insertA("late", day(-1));
    insertA("today", day(0));
    const { nextMessage } = await connect({ cookie: h.cookieA });

    expect(await nextMessage()).toEqual({ type: "connected", user: { id: h.userAId } });
    const batch = await nextBatch(nextMessage);

    expect(batch.type).toBe("notifications");
    expect(batch.sentAt).toBe(NOW);
    expect(titles(batch.items)).toEqual(["late", "today"]);
  });

  it("still sends an empty initial batch when nothing matches", async () => {
    const { nextMessage } = await connect({ cookie: h.cookieA });
    await nextMessage(); // connected

    expect(await nextBatch(nextMessage)).toMatchObject({ type: "notifications", items: [] });
  });

  it("delivers another batch with the same ids after intervalMs", async () => {
    insertA("late", day(-1));
    const { nextMessage } = await connect({ cookie: h.cookieA });
    await nextMessage(); // connected
    const initial = await nextBatch(nextMessage);

    await vi.advanceTimersByTimeAsync(DEFAULT_CONFIG.notifications.intervalMs);
    const periodic = await nextBatch(nextMessage);

    expect(periodic.type).toBe("notifications");
    expect(ids(periodic)).toEqual(ids(initial));
  });

  it("sends no periodic message when nothing matches", async () => {
    const { ws, nextMessage } = await connect({ cookie: h.cookieA });
    await nextMessage(); // connected
    await nextBatch(nextMessage); // empty initial batch

    await vi.advanceTimersByTimeAsync(DEFAULT_CONFIG.notifications.intervalMs);
    // Probe: the server answers this with a known reply. If a notifications frame had
    // been sent by the tick, it would arrive before this reply.
    ws.send("{not json");

    expect(await nextMessage()).toMatchObject({ type: "error", code: "bad_message" });
  });

  it("removes a task marked done between ticks from the next batch", async () => {
    const doneId = insertA("finished", day(-1));
    insertA("still open", day(-2));
    const { nextMessage } = await connect({ cookie: h.cookieA });
    await nextMessage(); // connected
    expect(titles((await nextBatch(nextMessage)).items)).toHaveLength(2);

    h.db.prepare("UPDATE tasks SET status = 'done' WHERE id = ?").run(doneId);
    await vi.advanceTimersByTimeAsync(DEFAULT_CONFIG.notifications.intervalMs);
    const next = await nextBatch(nextMessage);

    expect(titles(next.items)).toEqual(["still open"]);
  });

  it("moves a due_soon task to overdue after the clock advances one day", async () => {
    const taskId = insertA("today task", day(0));
    const { nextMessage } = await connect({ cookie: h.cookieA });
    await nextMessage(); // connected
    const initial = await nextBatch(nextMessage);
    expect(initial.items[0]).toMatchObject({ type: "due_soon", daysUntilDue: 0 });

    state.now = new Date(Date.parse(NOW) + DAY_MS);
    await vi.advanceTimersByTimeAsync(DEFAULT_CONFIG.notifications.intervalMs);
    const next = await nextBatch(nextMessage);

    expect(next.items).toEqual([
      expect.objectContaining({
        id: `overdue:${taskId}:${day(0)}`,
        type: "overdue",
        daysUntilDue: -1,
      }),
    ]);
  });

  it("stops the timer when the socket closes", async () => {
    insertA("late", day(-1));
    const { ws, nextMessage } = await connect({ cookie: h.cookieA });
    await nextMessage(); // connected
    await nextBatch(nextMessage);
    expect(vi.getTimerCount()).toBe(1);

    const removed = nextRemoval(h.app.wsHub);
    await closeSocket(ws);
    await removed;

    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives each connection of one user its own timer; closing one leaves the other working", async () => {
    insertA("late", day(-1));
    const first = await connect({ cookie: h.cookieA });
    await first.nextMessage(); // connected
    await nextBatch(first.nextMessage);
    const second = await connect({ cookie: h.cookieA });
    await second.nextMessage(); // connected
    await nextBatch(second.nextMessage);
    expect(vi.getTimerCount()).toBe(2);

    const removed = nextRemoval(h.app.wsHub);
    await closeSocket(first.ws);
    await removed;
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(DEFAULT_CONFIG.notifications.intervalMs);
    const periodic = await nextBatch(second.nextMessage);
    expect(periodic.type).toBe("notifications");
    expect(titles(periodic.items)).toEqual(["late"]);
  });

  it("never sends notifications to an unauthenticated connection", async () => {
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

// ---------------------------------------------------------------------------
// createNotifier with a fake socket: timer ownership and error handling.
// ---------------------------------------------------------------------------

interface FakeSocket {
  readyState: number;
  send: ReturnType<typeof vi.fn>;
}

function fakeSocket(readyState: number): FakeSocket {
  return { readyState, send: vi.fn() };
}

const asWs = (s: FakeSocket) => s as unknown as WebSocket;

describe("createNotifier", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("start() twice creates one interval and sends the initial batch once", () => {
    const socket = fakeSocket(1);
    const notifier = createNotifier({
      db: h.db,
      clock,
      hub: createWsHub(),
      socket: asWs(socket),
      userId: h.userAId,
      intervalMs: 1000,
    });

    notifier.start();
    notifier.start();

    expect(vi.getTimerCount()).toBe(1);
    expect(socket.send).toHaveBeenCalledTimes(1);
    notifier.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops its own timer when a tick finds the socket is no longer open", async () => {
    const socket = fakeSocket(1);
    const notifier = createNotifier({
      db: h.db,
      clock,
      hub: createWsHub(),
      socket: asWs(socket),
      userId: h.userAId,
      intervalMs: 1000,
    });
    notifier.start();

    socket.readyState = 3; // CLOSED
    await vi.advanceTimersByTimeAsync(1000);

    expect(vi.getTimerCount()).toBe(0);
    expect(socket.send).toHaveBeenCalledTimes(1); // only the initial batch
  });

  it("catches a DB error, logs only the message, and keeps the timer running", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const brokenDb = {
      prepare: () => {
        throw new Error("disk on fire");
      },
    } as unknown as Database.Database;
    const socket = fakeSocket(1);
    const notifier = createNotifier({
      db: brokenDb,
      clock,
      hub: createWsHub(),
      socket: asWs(socket),
      userId: h.userAId,
      intervalMs: 1000,
    });

    expect(() => notifier.start()).not.toThrow();
    await vi.advanceTimersByTimeAsync(1000);

    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("disk on fire"));
    expect(vi.getTimerCount()).toBe(1);
    expect(socket.send).not.toHaveBeenCalled();
    notifier.stop();
    errorSpy.mockRestore();
  });
});
