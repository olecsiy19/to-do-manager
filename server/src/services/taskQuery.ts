import { shiftDate } from "../clock.js";

// Shared SELECT: camelCase aliases map straight onto TaskDto.
export const TASK_COLUMNS = `id, list_id AS listId, title, description, status, priority,
  due_date AS dueDate, created_at AS createdAt, updated_at AS updatedAt`;

export type DueFilter = "all" | "overdue" | "today" | "next7";

/** Already validated by the route's zod schemas. */
export interface TaskFilters {
  /** Trimmed, non-empty search text. Undefined when not searching. */
  q?: string;
  status?: string;
  priority?: string;
  due: DueFilter;
  listId?: number;
}

export interface BuiltTaskQuery {
  sql: string;
  params: (string | number)[];
}

/**
 * The one query builder for task lists (GET /api/lists/:listId/tasks and GET /api/tasks).
 * Only fixed SQL fragments are concatenated; every user-supplied value is a bound parameter.
 * `today` is passed in (from the injected clock) so this stays pure.
 */
export function buildTaskQuery(userId: number, filters: TaskFilters, today: string): BuiltTaskQuery {
  const where: string[] = ["user_id = ?"];
  const params: (string | number)[] = [userId];

  if (filters.listId !== undefined) {
    where.push("list_id = ?");
    params.push(filters.listId);
  }
  if (filters.status !== undefined) {
    where.push("status = ?");
    params.push(filters.status);
  }
  if (filters.priority !== undefined) {
    where.push("priority = ?");
    params.push(filters.priority);
  }
  if (filters.q !== undefined) {
    // lower_u is registered in openDb and folds Unicode case; JS toLowerCase matches it.
    const needle = filters.q.toLowerCase();
    where.push("(instr(lower_u(title), ?) > 0 OR instr(lower_u(description), ?) > 0)");
    params.push(needle, needle);
  }

  // Null due_date never satisfies these comparisons, so undated tasks drop out of them.
  switch (filters.due) {
    case "all":
      break;
    case "overdue":
      where.push("(due_date < ? AND status != 'done')");
      params.push(today);
      break;
    case "today":
      where.push("(due_date = ?)");
      params.push(today);
      break;
    case "next7":
      where.push("(due_date >= ? AND due_date <= ?)");
      params.push(today, shiftDate(today, 7));
      break;
  }

  // Due-dated tasks first (ascending), then undated; ties by id.
  const sql = `SELECT ${TASK_COLUMNS} FROM tasks
    WHERE ${where.join(" AND ")}
    ORDER BY due_date IS NULL, due_date ASC, id ASC`;
  return { sql, params };
}
