import type Database from "better-sqlite3";
import { shiftDate, type Clock } from "../clock.js";

export const DEMO_PROVIDER = "github";
export const DEMO_PROVIDER_USER_ID = "demo";

type Status = "todo" | "in_progress" | "done";
type Priority = "low" | "medium" | "high";

interface SeedTask {
  list: string;
  title: string;
  status: Status;
  priority: Priority;
  /** Offset in days from today (UTC); null = no due date. */
  dueOffset: number | null;
}

const LISTS = ["Work", "Personal", "Learning"] as const;

// 15 tasks. Bucket counts: 3 overdue, 2 due today, 2 due in 2 days,
// 2 due in 5 days, 2 with no due date, 2 done, 2 other.
const TASKS: SeedTask[] = [
  // overdue (3)
  { list: "Work", title: "Fix login redirect bug", status: "in_progress", priority: "high", dueOffset: -1 },
  { list: "Work", title: "Send Q4 status report", status: "todo", priority: "high", dueOffset: -2 },
  { list: "Personal", title: "Renew passport", status: "todo", priority: "medium", dueOffset: -4 },
  // due today (2)
  { list: "Work", title: "Prepare sprint demo", status: "todo", priority: "medium", dueOffset: 0 },
  { list: "Personal", title: "Pick up groceries", status: "in_progress", priority: "low", dueOffset: 0 },
  // due in 2 days (2)
  { list: "Work", title: "Review PR #42", status: "todo", priority: "high", dueOffset: 2 },
  { list: "Learning", title: "Finish chapter 5 exercises", status: "todo", priority: "medium", dueOffset: 2 },
  // due in 5 days (2)
  { list: "Work", title: "Update API docs", status: "todo", priority: "low", dueOffset: 5 },
  { list: "Personal", title: "Book dentist appointment", status: "todo", priority: "low", dueOffset: 5 },
  // no due date (2)
  { list: "Learning", title: "Read about SQLite WAL mode", status: "todo", priority: "low", dueOffset: null },
  { list: "Personal", title: "Sort old photos", status: "todo", priority: "low", dueOffset: null },
  // done (2)
  { list: "Work", title: "Set up staging database", status: "done", priority: "high", dueOffset: 12 },
  { list: "Learning", title: "Set up TypeScript project", status: "done", priority: "medium", dueOffset: 20 },
  // other (2)
  { list: "Personal", title: "Plan weekend trip", status: "in_progress", priority: "medium", dueOffset: 9 },
  { list: "Learning", title: "Build a small Fastify demo", status: "todo", priority: "high", dueOffset: 14 },
];

export interface SeedSummary {
  users: number;
  lists: number;
  tasks: number;
}

/**
 * Replaces the demo user's data with the fixed demo dataset.
 * Idempotent: running it again yields the same row counts.
 */
export function runSeed(db: Database.Database, clock: Clock): SeedSummary {
  const now = clock.now().toISOString();
  const today = clock.todayUtc();

  const seedAll = db.transaction(() => {
    const user = db
      .prepare(
        `INSERT INTO users (provider, provider_user_id, display_name, email, avatar_url, created_at)
         VALUES (?, ?, 'Demo User', 'demo@example.com', NULL, ?)
         ON CONFLICT (provider, provider_user_id) DO UPDATE SET display_name = excluded.display_name
         RETURNING id`,
      )
      .get(DEMO_PROVIDER, DEMO_PROVIDER_USER_ID, now) as { id: number };

    // Cascades to tasks.
    db.prepare("DELETE FROM lists WHERE user_id = ?").run(user.id);

    const insertList = db.prepare(
      "INSERT INTO lists (user_id, name, created_at) VALUES (?, ?, ?) RETURNING id",
    );
    const listIds = new Map<string, number>();
    for (const name of LISTS) {
      const row = insertList.get(user.id, name, now) as { id: number };
      listIds.set(name, row.id);
    }

    const insertTask = db.prepare(
      `INSERT INTO tasks (list_id, user_id, title, status, priority, due_date, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const t of TASKS) {
      const dueDate = t.dueOffset === null ? null : shiftDate(today, t.dueOffset);
      insertTask.run(
        listIds.get(t.list),
        user.id,
        t.title,
        t.status,
        t.priority,
        dueDate,
        now,
        now,
      );
    }
  });
  seedAll();

  return countRows(db);
}

/** Row counts for the whole database. */
export function countRows(db: Database.Database): SeedSummary {
  const count = (table: string) =>
    (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  return { users: count("users"), lists: count("lists"), tasks: count("tasks") };
}
