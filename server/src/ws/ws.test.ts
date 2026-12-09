import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import WebSocket from "ws";
import type { Clock } from "../clock.js";
import { DEFAULT_APP_URL } from "../config.js";
import { createSession, SESSION_TTL_MS } from "../auth/sessions.js";
import { NOW, useHarness } from "../test/harness.js";
import type { WsHub } from "./hub.js";

type Msg = Record<string, unknown>;

/** A clock whose instant tests can move forward (the harness clock is fixed). */
const state = { now: new Date(NOW) };
const clock: Clock = {
  now: () => new Date(state.now.getTime()),
  todayUtc: () => state.now.toISOString().slice(0, 10),
};

const h = useHarness(clock);
const opened: WebSocket[] = [];

beforeEach(async () => {
  state.now = new Date(NOW);
  await h.app.listen({ port: 0, host: "127.0.0.1" });
});

afterEach(async () => {
  // Close every socket a test opened, then wait for each to finish closing.
  await Promise.all(opened.splice(0).map(closeSocket));
});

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

/** Thrown when the server answers the upgrade with a plain HTTP response instead of 101. */
class HttpRejection extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`rejected with HTTP ${status}`);
  }
}

/**
 * Opens a socket and resolves once it is open. Rejects with HttpRejection when the
 * server replies with an HTTP status instead of upgrading. Messages are queued from
 * the moment the socket exists, so the first server frame cannot be missed.
 */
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

async function expectRejected(headers: Record<string, string>) {
  const err = await connect(headers).then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(HttpRejection);
  return err as HttpRejection;
}

/** Resolves when the next hub.remove call happens (the server-side cleanup on close). */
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

describe("GET /ws: authentication", () => {
  it("accepts a valid session and sends connected as the first message", async () => {
    const { nextMessage } = await connect({ cookie: h.cookieA });

    expect(await nextMessage()).toEqual({ type: "connected", user: { id: h.userAId } });
  });

  it("rejects a request without a cookie with 401", async () => {
    const err = await expectRejected({});

    expect(err.status).toBe(401);
    expect(err.body).toEqual({ error: { code: "unauthorized", message: "Authentication required" } });
  });

  it("rejects a tampered signature with 401", async () => {
    const last = h.cookieA.slice(-1);
    const tampered = h.cookieA.slice(0, -1) + (last === "a" ? "b" : "a");

    expect((await expectRejected({ cookie: tampered })).status).toBe(401);
  });

  it("rejects an unsigned session id with 401", async () => {
    const sessionId = createSession(h.db, clock, h.userAId);

    expect((await expectRejected({ cookie: `sid=${sessionId}` })).status).toBe(401);
  });

  it("rejects a validly signed but unknown session id with 401", async () => {
    const signed = h.app.signCookie("not-a-real-session");

    expect((await expectRejected({ cookie: `sid=${encodeURIComponent(signed)}` })).status).toBe(401);
  });

  it("rejects an expired session with 401", async () => {
    state.now = new Date(Date.parse(NOW) + SESSION_TTL_MS + 1000);

    expect((await expectRejected({ cookie: h.cookieA })).status).toBe(401);
  });
});

describe("GET /ws: origin", () => {
  it("accepts an Origin equal to APP_URL", async () => {
    const { nextMessage } = await connect({ cookie: h.cookieA, origin: DEFAULT_APP_URL });

    expect(await nextMessage()).toEqual({ type: "connected", user: { id: h.userAId } });
  });

  it("rejects a foreign Origin with 403 even with a valid cookie", async () => {
    const err = await expectRejected({ cookie: h.cookieA, origin: "http://evil.example" });

    expect(err.status).toBe(403);
    expect(err.body).toEqual({ error: { code: "forbidden_origin", message: "Origin not allowed" } });
  });

  it("accepts a request with no Origin header (non-browser client) and a valid cookie", async () => {
    const { nextMessage } = await connect({ cookie: h.cookieA });

    expect(await nextMessage()).toEqual({ type: "connected", user: { id: h.userAId } });
  });

  it("checks Origin before the session: foreign Origin without a cookie gets 403, not 401", async () => {
    const err = await expectRejected({ origin: "http://evil.example" });

    expect(err.status).toBe(403);
  });
});

describe("GET /ws: hub registry", () => {
  it("counts connections per user", async () => {
    const a1 = await connect({ cookie: h.cookieA });
    const b1 = await connect({ cookie: h.cookieB });
    await a1.nextMessage();
    await b1.nextMessage();

    expect(h.app.wsHub.count(h.userAId)).toBe(1);
    expect(h.app.wsHub.count(h.userBId)).toBe(1);

    const a2 = await connect({ cookie: h.cookieA });
    await a2.nextMessage();

    expect(h.app.wsHub.count(h.userAId)).toBe(2);
    expect(h.app.wsHub.count(h.userBId)).toBe(1);
  });

  it("removes a socket from the hub when it closes", async () => {
    const { ws, nextMessage } = await connect({ cookie: h.cookieA });
    await nextMessage();
    expect(h.app.wsHub.count(h.userAId)).toBe(1);

    const removed = nextRemoval(h.app.wsHub);
    await closeSocket(ws);
    await removed;

    expect(h.app.wsHub.count(h.userAId)).toBe(0);
    expect(h.app.wsHub.get(h.userAId).size).toBe(0);
  });
});

describe("GET /ws: incoming messages", () => {
  it("replies bad_message to invalid JSON and keeps the socket open", async () => {
    const { ws, nextMessage } = await connect({ cookie: h.cookieA });
    await nextMessage(); // connected
    await nextMessage(); // initial notifications batch

    ws.send("{not json");
    expect(await nextMessage()).toMatchObject({ type: "error", code: "bad_message" });
    expect(ws.readyState).toBe(WebSocket.OPEN);

    ws.send(JSON.stringify({ type: "ping" }));
    expect(await nextMessage()).toMatchObject({ type: "error", code: "bad_message" });
    expect(ws.readyState).toBe(WebSocket.OPEN);
  });

  it("replies bad_message to an unknown message type and keeps the socket open", async () => {
    const { ws, nextMessage } = await connect({ cookie: h.cookieA });
    await nextMessage(); // connected
    await nextMessage(); // initial notifications batch

    ws.send(JSON.stringify({ type: "does-not-exist" }));
    expect(await nextMessage()).toMatchObject({ type: "error", code: "bad_message" });
    expect(ws.readyState).toBe(WebSocket.OPEN);
  });

  it("closes the socket when a frame exceeds 4 KB", async () => {
    const { ws, nextMessage } = await connect({ cookie: h.cookieA });
    await nextMessage(); // connected
    await nextMessage(); // initial notifications batch

    const closed = new Promise<number>((resolve) => ws.once("close", (code) => resolve(code)));
    ws.send("x".repeat(5 * 1024));

    expect(await closed).toBe(1009);
  });
});
