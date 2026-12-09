import type { FastifyPluginAsync } from "fastify";
import type Database from "better-sqlite3";
import { z } from "zod";
import type { Clock } from "../clock.js";
import { createRequireAuth } from "../auth/requireAuth.js";
import { sendNotFound, sendValidationError } from "../http/errors.js";

export interface ListDto {
  id: number;
  name: string;
  createdAt: string;
  taskCount: number;
}

const LIST_NOT_FOUND = "List not found";

const IdParams = z.object({
  id: z
    .string()
    .regex(/^[1-9]\d*$/, "id must be a positive integer")
    .transform(Number)
    .refine(Number.isSafeInteger, "id must be a positive integer"),
});

const ListBody = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name must not be empty")
    .max(100, "Name must be at most 100 characters"),
});

// Shared SELECT: one query computes taskCount via LEFT JOIN + GROUP BY (no N+1).
const LIST_WITH_COUNT = `
  SELECT l.id, l.name, l.created_at AS createdAt, COUNT(t.id) AS taskCount
  FROM lists l
  LEFT JOIN tasks t ON t.list_id = l.id`;

export function listRoutes(db: Database.Database, clock: Clock): FastifyPluginAsync {
  const requireAuth = createRequireAuth(db, clock);

  const selectAll = db.prepare<[number], ListDto>(
    `${LIST_WITH_COUNT}
     WHERE l.user_id = ?
     GROUP BY l.id
     ORDER BY l.created_at ASC, l.id ASC`,
  );
  const selectOwned = db.prepare<[number, number], ListDto>(
    `${LIST_WITH_COUNT}
     WHERE l.id = ? AND l.user_id = ?
     GROUP BY l.id`,
  );
  const insertList = db.prepare<[number, string, string], { id: number; name: string; createdAt: string }>(
    `INSERT INTO lists (user_id, name, created_at) VALUES (?, ?, ?)
     RETURNING id, name, created_at AS createdAt`,
  );
  const updateOwned = db.prepare<[string, number, number]>(
    "UPDATE lists SET name = ? WHERE id = ? AND user_id = ?",
  );
  const deleteOwned = db.prepare<[number, number]>("DELETE FROM lists WHERE id = ? AND user_id = ?");

  return async (app) => {
    app.get("/lists", { preHandler: requireAuth }, async (request) => {
      return selectAll.all(request.user!.id);
    });

    app.post("/lists", { preHandler: requireAuth }, async (request, reply) => {
      const parsed = ListBody.safeParse(request.body);
      if (!parsed.success) return sendValidationError(reply, parsed.error);

      const row = insertList.get(request.user!.id, parsed.data.name, clock.now().toISOString())!;
      return reply.code(201).send({ ...row, taskCount: 0 });
    });

    app.patch<{ Params: { id: string } }>("/lists/:id", { preHandler: requireAuth }, async (request, reply) => {
      const params = IdParams.safeParse(request.params);
      if (!params.success) return sendValidationError(reply, params.error);
      const body = ListBody.safeParse(request.body);
      if (!body.success) return sendValidationError(reply, body.error);

      const userId = request.user!.id;
      const { changes } = updateOwned.run(body.data.name, params.data.id, userId);
      if (changes === 0) return sendNotFound(reply, LIST_NOT_FOUND);

      return selectOwned.get(params.data.id, userId);
    });

    app.delete<{ Params: { id: string } }>("/lists/:id", { preHandler: requireAuth }, async (request, reply) => {
      const params = IdParams.safeParse(request.params);
      if (!params.success) return sendValidationError(reply, params.error);

      // Tasks are removed by ON DELETE CASCADE (foreign_keys = ON in openDb).
      const { changes } = deleteOwned.run(params.data.id, request.user!.id);
      if (changes === 0) return sendNotFound(reply, LIST_NOT_FOUND);

      return reply.code(204).send();
    });
  };
}
