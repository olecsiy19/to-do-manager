import type Database from "better-sqlite3";
import type { WebSocket } from "@fastify/websocket";
import type { Clock } from "../clock.js";
import { computeNotifications, type NotificationType } from "../services/notifications.js";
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

export interface NotifierPreferences {
  types: NotificationType[];
  intervalMs: number;
}

export interface Notifier {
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
  /**
   * Stores acks in the database so they survive reconnects and refreshes. Ids that do not
   * match a current notification of this user are ignored. Sends no batch.
   */
  ack(ids: string[]): void;
}

interface ParsedId {
  type: NotificationType;
  taskId: number;
  dueDate: string;
}

/** Parses "<type>:<taskId>:<dueDate>". Returns null for anything else. */
function parseNotificationId(id: string): ParsedId | null {
  const parts = id.split(":");
  if (parts.length !== 3) return null;
  const [type, taskIdText, dueDate] = parts;
  if (type !== "overdue" && type !== "due_soon") return null;
  if (!/^\d+$/.test(taskIdText)) return null;
  const taskId = Number(taskIdText);
  if (!Number.isSafeInteger(taskId)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return null;
  return { type, taskId, dueDate };
}

/**
 * One per WebSocket connection. Owns its interval; the caller must call stop()
 * on socket "close" and "error".
 */
export function createNotifier(options: NotifierOptions): Notifier {
  const { db, clock, hub, socket, userId, intervalMs: initialIntervalMs, enabledTypes: initialTypes = ALL_TYPES } =
    options;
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

  /** Computes and sends one batch. Periodic runs (initial=false) send only non-empty batches. */
  const run = (initial: boolean): void => {
    if (socket.readyState !== WS_OPEN) {
      stop();
      return;
    }
    try {
      const items = computeNotifications(db, clock, userId, { types: enabledTypes });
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
      const parsed = ids.map(parseNotificationId).filter((p): p is ParsedId => p !== null);
      if (parsed.length === 0) return;
      try {
        const today = clock.todayUtc();
        const ackedAt = clock.now().toISOString();
        const findTask = db.prepare("SELECT due_date AS dueDate FROM tasks WHERE id = ? AND user_id = ?");
        const insertAck = db.prepare(
          `INSERT OR IGNORE INTO notification_acks (user_id, task_id, type, due_date, acked_at)
           VALUES (?, ?, ?, ?, ?)`,
        );
        const deleteOlder = db.prepare(
          `DELETE FROM notification_acks
           WHERE user_id = ? AND task_id = ? AND NOT (type = ? AND due_date = ?)`,
        );

        db.transaction(() => {
          for (const { type, taskId, dueDate } of parsed) {
            const task = findTask.get(taskId, userId) as { dueDate: string | null } | undefined;
            if (!task || task.dueDate !== dueDate) continue;
            // Same rule as computeNotifications: overdue when before today, otherwise due_soon.
            if (type !== (dueDate < today ? "overdue" : "due_soon")) continue;
            const info = insertAck.run(userId, taskId, type, dueDate, ackedAt);
            // A new ack replaces this task's older acks (other due date or type).
            if (info.changes === 1) deleteOlder.run(userId, taskId, type, dueDate);
          }
        })();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`notifications: ack failed for user ${userId}: ${message}`);
      }
    },
  };
}
