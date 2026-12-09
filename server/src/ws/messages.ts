import { z } from "zod";
import type { NotificationType } from "../services/notifications.js";

/** Client -> server WebSocket messages. Validated here; the socket handler only dispatches. */

export const NOTIFICATION_TYPES = ["overdue", "due_soon"] as const satisfies readonly NotificationType[];

/** Matches "<type>:<taskId>:<dueDate>", the id format produced by computeNotifications. */
export const NOTIFICATION_ID_PATTERN = /^(overdue|due_soon):\d+:\d{4}-\d{2}-\d{2}$/;

export const MIN_INTERVAL_SEC = 5;
export const MAX_INTERVAL_SEC = 3600;
export const MAX_ACK_IDS = 100;

/** Field names a validation_error can point at. "message" covers whole-message problems. */
export type ClientErrorField = "types" | "intervalSec" | "ids" | "message";

const notificationTypeSchema = z.enum(NOTIFICATION_TYPES);

const subscribeSchema = z
  .object({
    type: z.literal("subscribe"),
    types: z
      .array(notificationTypeSchema)
      .transform((types) => [...new Set(types)])
      .optional(),
    intervalSec: z.number().int().min(MIN_INTERVAL_SEC).max(MAX_INTERVAL_SEC).optional(),
  })
  .refine((m) => m.types !== undefined || m.intervalSec !== undefined, {
    message: "Provide at least one of types or intervalSec",
    path: [],
  });

const ackSchema = z.object({
  type: z.literal("ack"),
  ids: z
    .array(z.string().regex(NOTIFICATION_ID_PATTERN, "Must look like overdue:<taskId>:<YYYY-MM-DD>"))
    .min(1)
    .max(MAX_ACK_IDS),
});

export type SubscribeMessage = z.infer<typeof subscribeSchema>;
export type AckMessage = z.infer<typeof ackSchema>;
export type ClientMessage = SubscribeMessage | AckMessage;

export type ParseResult =
  | { ok: true; message: ClientMessage }
  | {
      ok: false;
      code: "bad_message" | "validation_error";
      message: string;
      field?: ClientErrorField;
    };

const KNOWN_FIELDS: readonly ClientErrorField[] = ["types", "intervalSec", "ids"];

function fieldOf(path: PropertyKey[]): ClientErrorField {
  const head = path[0];
  return KNOWN_FIELDS.find((f) => f === head) ?? "message";
}

/**
 * Parses one incoming text frame. Invalid JSON, non-object JSON and unknown message
 * types are "bad_message"; a known type with invalid fields is "validation_error".
 */
export function parseClientMessage(raw: string): ParseResult {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ok: false, code: "bad_message", message: "Message is not valid JSON" };
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, code: "bad_message", message: "Message must be a JSON object" };
  }

  const type = (value as { type?: unknown }).type;
  const schema = type === "subscribe" ? subscribeSchema : type === "ack" ? ackSchema : null;
  if (!schema) {
    return { ok: false, code: "bad_message", message: "Unknown message type" };
  }

  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    return {
      ok: false,
      code: "validation_error",
      message: issue.message,
      field: fieldOf(issue.path),
    };
  }
  return { ok: true, message: result.data as ClientMessage };
}
