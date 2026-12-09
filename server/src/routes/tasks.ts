import type { FastifyPluginAsync } from "fastify";
import type Database from "better-sqlite3";
import { z } from "zod";
import type { Clock } from "../clock.js";
import { createRequireAuth } from "../auth/requireAuth.js";
import { sendNotFound, sendValidationError } from "../http/errors.js";
import { positiveId } from "../http/params.js";
import { isCalendarDate } from "../services/calendar.js";
import { TASK_COLUMNS, buildTaskQuery } from "../services/taskQuery.js";

export const TASK_STATUSES = ["todo", "in_progress", "done"] as const;
export const TASK_PRIORITIES = ["low", "medium", "high"] as const;

export interface TaskDto {
  id: number;
  listId: number;
  title: string;
  description: string;
  status: (typeof TASK_STATUSES)[number];
  priority: (typeof TASK_PRIORITIES)[number];
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
}

const LIST_NOT_FOUND = "List not found";
const TASK_NOT_FOUND = "Task not found";

const ListIdParams = z.object({ listId: positiveId });
const TaskIdParams = z.object({ id: positiveId });

const TitleField = z
  .string()
  .trim()
  .min(1, "Title must not be empty")
  .max(200, "Title must be at most 200 characters");
const DescriptionField = z.string().max(2000, "Description must be at most 2000 characters");
const StatusField = z.enum(TASK_STATUSES, "Status must be todo, in_progress or done");
const PriorityField = z.enum(TASK_PRIORITIES, "Priority must be low, medium or high");
const DueDateField = z
  .string()
  .refine(isCalendarDate, "Due date must be a real date in YYYY-MM-DD format")
  .nullable();

// strictObject rejects unknown keys, so typos (e.g. "statuss") fail loudly.
const CreateTaskBody = z.strictObject({
  title: TitleField,
  description: DescriptionField.optional(),
  status: StatusField.optional(),
  priority: PriorityField.optional(),
  dueDate: DueDateField.optional(),
});

const PatchTaskBody = z.strictObject({
  title: TitleField.optional(),
  description: DescriptionField.optional(),
  status: StatusField.optional(),
  priority: PriorityField.optional(),
  dueDate: DueDateField.optional(),
});

// Checked after parsing, not in the schema: a refine would also fire on the
// stripped output of an unknown-key request and add a spurious "body" error.
const EMPTY_PATCH_ERROR = new z.ZodError([
  { code: "custom", path: [], input: {}, message: "At least one field must be provided" },
]);

// Query params are all optional. strictObject rejects unknown keys, like the body schemas.
const DueField = z.enum(["all", "overdue", "today", "next7"], "Due must be all, overdue, today or next7");
const TaskFilterQuery = z.strictObject({
  q: z
    .string()
    .optional()
    .transform((s) => s?.trim() || undefined),
  status: StatusField.optional(),
  priority: PriorityField.optional(),
  due: DueField.default("all"),
});
const TaskListQuery = TaskFilterQuery.extend({ listId: positiveId.optional() });

export function taskRoutes(db: Database.Database, clock: Clock): FastifyPluginAsync {
  const requireAuth = createRequireAuth(db, clock);

  const listOwned = db.prepare<[number, number], { id: number }>(
    "SELECT id FROM lists WHERE id = ? AND user_id = ?",
  );
  const selectOwnedTask = db.prepare<[number, number], TaskDto>(
    `SELECT ${TASK_COLUMNS} FROM tasks WHERE id = ? AND user_id = ?`,
  );
  const insertTask = db.prepare<
    [number, number, string, string, string, string, string | null, string, string],
    TaskDto
  >(
    `INSERT INTO tasks (list_id, user_id, title, description, status, priority, due_date, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     RETURNING ${TASK_COLUMNS}`,
  );
  const updateOwnedTask = db.prepare<[string, string, string, string, string | null, string, number, number]>(
    `UPDATE tasks
     SET title = ?, description = ?, status = ?, priority = ?, due_date = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
  );
  const deleteOwnedTask = db.prepare<[number, number]>("DELETE FROM tasks WHERE id = ? AND user_id = ?");

  // Read-merge-write in one transaction so the merged row is what gets stored.
  const patchOwnedTask = db.transaction(
    (id: number, userId: number, body: z.infer<typeof PatchTaskBody>): TaskDto | null => {
      const current = selectOwnedTask.get(id, userId);
      if (!current) return null;
      const next = { ...current, ...body };
      updateOwnedTask.run(
        next.title,
        next.description,
        next.status,
        next.priority,
        next.dueDate,
        clock.now().toISOString(),
        id,
        userId,
      );
      return selectOwnedTask.get(id, userId)!;
    },
  );

  // Every task query goes through buildTaskQuery, which always filters by user_id.
  const runTaskQuery = (userId: number, filters: z.infer<typeof TaskListQuery>): TaskDto[] => {
    const { sql, params } = buildTaskQuery(userId, filters, clock.todayUtc());
    return db.prepare<(string | number)[], TaskDto>(sql).all(...params);
  };

  return async (app) => {
    app.get<{ Params: { listId: string } }>(
      "/lists/:listId/tasks",
      { preHandler: requireAuth },
      async (request, reply) => {
        const params = ListIdParams.safeParse(request.params);
        if (!params.success) return sendValidationError(reply, params.error);
        const query = TaskFilterQuery.safeParse(request.query);
        if (!query.success) return sendValidationError(reply, query.error);

        const userId = request.user!.id;
        if (!listOwned.get(params.data.listId, userId)) return sendNotFound(reply, LIST_NOT_FOUND);

        return runTaskQuery(userId, { ...query.data, listId: params.data.listId });
      },
    );

    // All of the user's tasks across lists; listId optionally narrows to one list they own.
    app.get("/tasks", { preHandler: requireAuth }, async (request, reply) => {
      const query = TaskListQuery.safeParse(request.query);
      if (!query.success) return sendValidationError(reply, query.error);

      const userId = request.user!.id;
      const { listId } = query.data;
      if (listId !== undefined && !listOwned.get(listId, userId)) return sendNotFound(reply, LIST_NOT_FOUND);

      return runTaskQuery(userId, query.data);
    });

    app.post<{ Params: { listId: string } }>(
      "/lists/:listId/tasks",
      { preHandler: requireAuth },
      async (request, reply) => {
        const params = ListIdParams.safeParse(request.params);
        if (!params.success) return sendValidationError(reply, params.error);
        const body = CreateTaskBody.safeParse(request.body);
        if (!body.success) return sendValidationError(reply, body.error);

        // Ownership is checked before insert; user_id comes from the session only.
        const userId = request.user!.id;
        if (!listOwned.get(params.data.listId, userId)) return sendNotFound(reply, LIST_NOT_FOUND);

        const now = clock.now().toISOString();
        const row = insertTask.get(
          params.data.listId,
          userId,
          body.data.title,
          body.data.description ?? "",
          body.data.status ?? "todo",
          body.data.priority ?? "medium",
          body.data.dueDate ?? null,
          now,
          now,
        )!;
        return reply.code(201).send(row);
      },
    );

    app.get<{ Params: { id: string } }>("/tasks/:id", { preHandler: requireAuth }, async (request, reply) => {
      const params = TaskIdParams.safeParse(request.params);
      if (!params.success) return sendValidationError(reply, params.error);

      const task = selectOwnedTask.get(params.data.id, request.user!.id);
      if (!task) return sendNotFound(reply, TASK_NOT_FOUND);
      return task;
    });

    app.patch<{ Params: { id: string } }>("/tasks/:id", { preHandler: requireAuth }, async (request, reply) => {
      const params = TaskIdParams.safeParse(request.params);
      if (!params.success) return sendValidationError(reply, params.error);
      const body = PatchTaskBody.safeParse(request.body);
      if (!body.success) return sendValidationError(reply, body.error);
      if (Object.keys(body.data).length === 0) return sendValidationError(reply, EMPTY_PATCH_ERROR);

      const task = patchOwnedTask(params.data.id, request.user!.id, body.data);
      if (!task) return sendNotFound(reply, TASK_NOT_FOUND);
      return task;
    });

    app.delete<{ Params: { id: string } }>("/tasks/:id", { preHandler: requireAuth }, async (request, reply) => {
      const params = TaskIdParams.safeParse(request.params);
      if (!params.success) return sendValidationError(reply, params.error);

      const { changes } = deleteOwnedTask.run(params.data.id, request.user!.id);
      if (changes === 0) return sendNotFound(reply, TASK_NOT_FOUND);
      return reply.code(204).send();
    });
  };
}
