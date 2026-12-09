import type Database from "better-sqlite3";
import { shiftDate, type Clock } from "../clock.js";

export type NotificationType = "overdue" | "due_soon";

export interface Notification {
  /** "<type>:<taskId>:<dueDate>". Changes when the type or the due date changes. */
  id: string;
  type: NotificationType;
  taskId: number;
  listId: number;
  listName: string;
  title: string;
  dueDate: string;
  /** Negative when overdue, 0 when due today, up to DUE_SOON_DAYS otherwise. */
  daysUntilDue: number;
}

export interface NotificationOptions {
  /** Which types to include. Defaults to both. An empty array returns [] without querying. */
  types?: NotificationType[];
}

/** A task is due_soon when today <= due_date <= today + DUE_SOON_DAYS (inclusive). */
export const DUE_SOON_DAYS = 3;
/** Upper bound on notifications returned per computation. */
export const MAX_NOTIFICATIONS = 100;

const ALL_TYPES: NotificationType[] = ["overdue", "due_soon"];

interface NotificationRow {
  taskId: number;
  listId: number;
  listName: string;
  title: string;
  dueDate: string;
  daysUntilDue: number;
}

/**
 * Pure: reads the DB and the injected clock, never sockets or timers.
 * Overdue: status != 'done' AND due_date < today.
 * Due soon: status != 'done' AND today <= due_date <= today + 3 days.
 * Ordering: overdue (oldest due date first), then due_soon (soonest first), ties by task id.
 */
export function computeNotifications(
  db: Database.Database,
  clock: Clock,
  userId: number,
  { types = ALL_TYPES }: NotificationOptions = {},
): Notification[] {
  const wantOverdue = types.includes("overdue");
  const wantSoon = types.includes("due_soon");
  if (!wantOverdue && !wantSoon) return [];

  const today = clock.todayUtc();
  const soonEnd = shiftDate(today, DUE_SOON_DAYS);

  const where = ["t.user_id = ?", "t.status != 'done'", "t.due_date IS NOT NULL"];
  const params: (string | number)[] = [userId];
  if (wantOverdue && wantSoon) {
    where.push("t.due_date <= ?");
    params.push(soonEnd);
  } else if (wantOverdue) {
    where.push("t.due_date < ?");
    params.push(today);
  } else {
    where.push("t.due_date >= ? AND t.due_date <= ?");
    params.push(today, soonEnd);
  }

  // Placeholders in textual order: SELECT (today), WHERE (params), ORDER BY (today), LIMIT.
  // Both dates are midnight, so the julianday difference is a whole number of days.
  const sql = `SELECT t.id AS taskId, t.list_id AS listId, l.name AS listName, t.title AS title,
      t.due_date AS dueDate,
      CAST(ROUND(julianday(t.due_date) - julianday(?)) AS INTEGER) AS daysUntilDue
    FROM tasks t
    JOIN lists l ON l.id = t.list_id
    WHERE ${where.join(" AND ")}
    ORDER BY (t.due_date >= ?), t.due_date ASC, t.id ASC
    LIMIT ?`;

  const rows = db
    .prepare(sql)
    .all(today, ...params, today, MAX_NOTIFICATIONS) as NotificationRow[];

  return rows.map((row) => {
    const type: NotificationType = row.daysUntilDue < 0 ? "overdue" : "due_soon";
    return {
      id: `${type}:${row.taskId}:${row.dueDate}`,
      type,
      taskId: row.taskId,
      listId: row.listId,
      listName: row.listName,
      title: row.title,
      dueDate: row.dueDate,
      daysUntilDue: row.daysUntilDue,
    };
  });
}
