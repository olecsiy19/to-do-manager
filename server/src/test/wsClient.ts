import WebSocket from "ws";

// Test-only WebSocket client over the real `ws` package. Used by tests that need an
// actual HTTP upgrade or a message queue; nothing here touches production code.

export type Msg = Record<string, unknown>;

/** Thrown when the server answers the upgrade with a plain HTTP response instead of 101. */
export class HttpRejection extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`rejected with HTTP ${status}`);
  }
}

export interface OpenSocket {
  ws: WebSocket;
  /** Resolves with the next server message, in arrival order. */
  nextMessage(): Promise<Msg>;
  send(payload: unknown): void;
}

const open: WebSocket[] = [];

/**
 * Opens a socket and resolves once it is open. Rejects with HttpRejection when the server
 * replies with an HTTP status instead of upgrading. Messages are queued from the moment the
 * socket exists, so the first server frame cannot be missed.
 */
export function openSocket(url: string, headers: Record<string, string> = {}): Promise<OpenSocket> {
  return new Promise<OpenSocket>((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    open.push(ws);

    const queue: Msg[] = [];
    const waiters: Array<(msg: Msg) => void> = [];
    ws.on("message", (data) => {
      const msg = JSON.parse(data.toString()) as Msg;
      const waiter = waiters.shift();
      if (waiter) waiter(msg);
      else queue.push(msg);
    });

    ws.once("open", () =>
      resolve({
        ws,
        nextMessage: () =>
          queue.length > 0
            ? Promise.resolve(queue.shift() as Msg)
            : new Promise<Msg>((res) => waiters.push(res)),
        send: (payload) => ws.send(JSON.stringify(payload)),
      }),
    );
    ws.once("unexpected-response", (_req, res) => {
      let raw = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (raw += chunk));
      res.on("end", () => reject(new HttpRejection(res.statusCode ?? 0, JSON.parse(raw))));
    });
    ws.once("error", reject);
  });
}

export function closeSocket(ws: WebSocket): Promise<void> {
  if (ws.readyState === WebSocket.CLOSED) return Promise.resolve();
  return new Promise((resolve) => {
    ws.once("close", () => resolve());
    ws.close();
  });
}

/** Closes every socket opened through openSocket. Call from afterEach so the server can shut down. */
export function closeAllSockets(): Promise<void> {
  return Promise.all(open.splice(0).map(closeSocket)).then(() => undefined);
}
