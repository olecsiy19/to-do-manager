import type { FastifyReply } from "fastify";
import type { z } from "zod";

/** Replies 400 with { error: { code: "validation_error", message, fields } }. */
export function sendValidationError(reply: FastifyReply, error: z.ZodError) {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.map(String).join(".") : "body";
    fields[key] ??= issue.message;
  }
  return reply.code(400).send({
    error: { code: "validation_error", message: "Invalid input", fields },
  });
}

/** Replies 404 with { error: { code: "not_found", message } }. */
export function sendNotFound(reply: FastifyReply, message: string) {
  return reply.code(404).send({ error: { code: "not_found", message } });
}
