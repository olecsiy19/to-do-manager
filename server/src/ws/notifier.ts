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

/** Max acknowledged ids kept per connection. The oldest are dropped first. */
export const ACKED_CAP = 1000;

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

export interface NotifierPreferences {
  types: NotificationType[];
  intervalMs: number;
}

export interface Notifier {
  /** Ids the client has acknowledged on this connection (in memory, read-only view). */
  readonly acked: ReadonlySet<string>;
  /** Sends the initial batch (always, even when empty), then starts the repeating check. Idempotent. */
  start(): void;
  /** Clears the timer. Safe to call more than once. */
  stop(): void;
  /**
   * Updates the given preferences; omitted fields keep their value. If the timer is
   * running it is restarted with the new interval. Returns the effective values.
   */
  setPreferences(prefs: Partial<NotifierPreferences>): NotifierPreferences;
  /** Sends one batch now, even when empty. Does not touch the timer. */
  sendBatch(): void;
  /** Adds ids to the acked set. Idempotent; the set is capped at ACKED_CAP. */
  ack(ids: string[]): void;
}

/**
 * One per WebSocket connection. Owns its interval; the caller must call stop()
 * on socket "close" and "error".
 */
export function createNotifier(options: NotifierOptions): Notifier {
  const { db, clock, hub, socket, userId, intervalMs: initialIntervalMs, enabledTypes: initialTypes = ALL_TYPES } =
    options;
  const acked = new Set<string>();
  let enabledTypes: NotificationType[] = [...initialTypes];
  let intervalMs = initialIntervalMs;
  let timer: ReturnType<typeof setInterval> | null = null;

  const stop = (): void => {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };

  const schedule = (): void => {
    stop();
    if (socket.readyState === WS_OPEN) {
      timer = setInterval(() => run(false), intervalMs);
    }
  };

  /**
   * Drops acked ids that are no longer in the full set, so an id that disappears and
   * comes back is notified again. "Full" means all enabled types, before the acked filter.
   */
  const prune = (full: Notification[]): void => {
    const present = new Set(full.map((n) => n.id));
    for (const id of acked) {
      if (!present.has(id)) acked.delete(id);
    }
  };

  /** Computes and sends one batch. Periodic runs (initial=false) send only non-empty batches. */
  const run = (initial: boolean): void => {
    if (socket.readyState !== WS_OPEN) {
      stop();
      return;
    }
    try {
      const full = computeNotifications(db, clock, userId, { types: enabledTypes });
      prune(full);
      const items = full.filter((n) => !acked.has(n.id));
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
    setPreferences(prefs) {
      if (prefs.types !== undefined) enabledTypes = [...new Set(prefs.types)];
      if (prefs.intervalMs !== undefined) intervalMs = prefs.intervalMs;
      if (timer !== null) schedule();
      return { types: [...enabledTypes], intervalMs };
    },
    sendBatch() {
      run(true);
    },
    ack(ids) {
      for (const id of ids) acked.add(id);
      for (const oldest of acked) {
        if (acked.size <= ACKED_CAP) break;
        acked.delete(oldest);
      }
    },
  };
}
