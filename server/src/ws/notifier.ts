import type Database from "better-sqlite3";
import type { WebSocket } from "@fastify/websocket";
import type { Clock } from "../clock.js";
import {
  computeNotifications,
  type Notification,
  type NotificationType,
} from "../services/notifications.js";
import type { WsHub } from "./hub.js";

/** WebSocket readyState value for an open connection (same as WebSocket.OPEN). */
const WS_OPEN = 1;

const ALL_TYPES: NotificationType[] = ["overdue", "due_soon"];

export interface NotifierOptions {
  db: Database.Database;
  clock: Clock;
  hub: WsHub;
  socket: WebSocket;
  userId: number;
  intervalMs: number;
  /** Defaults to both types. */
  enabledTypes?: NotificationType[];
}

export interface Notifier {
  /** Ids the client has acknowledged. Filled by the ack handler (task 3.3). */
  readonly acked: Set<string>;
  /** Sends the initial batch (always, even when empty), then starts the repeating check. Idempotent. */
  start(): void;
  /** Clears the timer. Safe to call more than once. */
  stop(): void;
}

/**
 * One per WebSocket connection. Owns its interval; the caller must call stop()
 * on socket "close" and "error".
 */
export function createNotifier(options: NotifierOptions): Notifier {
  const { db, clock, hub, socket, userId, intervalMs, enabledTypes = ALL_TYPES } = options;
  const acked = new Set<string>();
  let timer: ReturnType<typeof setInterval> | null = null;

  const stop = (): void => {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };

  /** Computes and sends one batch. Periodic runs (initial=false) send only non-empty batches. */
  const run = (initial: boolean): void => {
    if (socket.readyState !== WS_OPEN) {
      stop();
      return;
    }
    try {
      const items: Notification[] = computeNotifications(db, clock, userId, {
        types: enabledTypes,
      }).filter((n) => !acked.has(n.id));
      if (!initial && items.length === 0) return;
      hub.send(socket, {
        type: "notifications",
        sentAt: clock.now().toISOString(),
        items,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`notifications: check failed for user ${userId}: ${message}`);
    }
  };

  return {
    acked,
    start() {
      if (timer !== null) return;
      run(true);
      if (timer === null && socket.readyState === WS_OPEN) {
        timer = setInterval(() => run(false), intervalMs);
      }
    },
    stop,
  };
}
