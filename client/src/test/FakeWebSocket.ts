import { vi } from "vitest";

/**
 * Stand-in for the browser WebSocket. Tests drive it with emitOpen / emitMessage / emitClose
 * and read what the client sent from `send.mock.calls`. Every instance is recorded.
 */
export class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  static instances: FakeWebSocket[] = [];

  readonly url: string;
  readyState: number = FakeWebSocket.CONNECTING;
  readonly send = vi.fn<(data: string) => void>();
  readonly close = vi.fn(() => {
    this.readyState = FakeWebSocket.CLOSED;
  });

  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  static reset(): void {
    FakeWebSocket.instances = [];
  }

  /** The most recently opened socket. Throws when none was opened, so a test fails loudly. */
  static latest(): FakeWebSocket {
    const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
    if (!ws) throw new Error("No WebSocket was opened");
    return ws;
  }

  emitOpen(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.(new Event("open"));
  }

  /** Objects are JSON-encoded, strings are sent as-is (use for malformed frames). */
  emitMessage(data: unknown): void {
    const text = typeof data === "string" ? data : JSON.stringify(data);
    this.onmessage?.(new MessageEvent("message", { data: text }));
  }

  emitClose(): void {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.(new CloseEvent("close"));
  }

  emitError(): void {
    this.onerror?.(new Event("error"));
  }
}

/** Every message the client sent on this socket, parsed back from JSON. */
export function sentMessages(ws: FakeWebSocket): unknown[] {
  return ws.send.mock.calls.map(([data]) => JSON.parse(data));
}

/** The sent messages whose `type` field matches, for example "subscribe" or "ack". */
export function sentOfType(ws: FakeWebSocket, type: string): unknown[] {
  return sentMessages(ws).filter(
    (message) => typeof message === "object" && message !== null && "type" in message && message.type === type,
  );
}
