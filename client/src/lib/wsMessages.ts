/*
 * WebSocket protocol types and the parser for server messages. Hand-written guards (no zod):
 * anything that does not match the protocol is dropped by returning null, never thrown.
 */

export type NotificationType = "overdue" | "due_soon";

export interface Notification {
  id: string;
  type: NotificationType;
  taskId: number;
  listId: number;
  listName: string;
  title: string;
  /** "YYYY-MM-DD" */
  dueDate: string;
  /** Negative when overdue, 0 when due today. */
  daysUntilDue: number;
}

export type ServerMessage =
  | { type: "connected"; user: { id: string } }
  | { type: "notifications"; sentAt: string; items: Notification[] }
  | { type: "subscribed"; types: NotificationType[]; intervalSec: number }
  | { type: "acked"; ids: string[] }
  | { type: "error"; code: string; message: string; field?: string };

export type ClientMessage =
  | { type: "subscribe"; types?: NotificationType[]; intervalSec?: number }
  | { type: "ack"; ids: string[] };

type Record_ = Record<string, unknown>;

function isRecord(value: unknown): value is Record_ {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNotificationType(value: unknown): value is NotificationType {
  return value === "overdue" || value === "due_soon";
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

function parseNotification(value: unknown): Notification | null {
  if (!isRecord(value)) return null;
  const { id, type, taskId, listId, listName, title, dueDate, daysUntilDue } = value;
  if (
    typeof id !== "string" ||
    !isNotificationType(type) ||
    typeof taskId !== "number" ||
    typeof listId !== "number" ||
    typeof listName !== "string" ||
    typeof title !== "string" ||
    typeof dueDate !== "string" ||
    typeof daysUntilDue !== "number"
  ) {
    return null;
  }
  return { id, type, taskId, listId, listName, title, dueDate, daysUntilDue };
}

function parseNotifications(value: unknown): Notification[] | null {
  if (!Array.isArray(value)) return null;
  const entries: unknown[] = value;
  const items: Notification[] = [];
  for (const entry of entries) {
    const item = parseNotification(entry);
    if (!item) return null;
    items.push(item);
  }
  return items;
}

/** Parses one server frame. Returns null for invalid JSON or any shape the protocol does not define. */
export function parseServerMessage(raw: string): ServerMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;

  switch (value.type) {
    case "connected": {
      const user = value.user;
      if (!isRecord(user) || typeof user.id !== "string") return null;
      return { type: "connected", user: { id: user.id } };
    }
    case "notifications": {
      const items = parseNotifications(value.items);
      if (!items || typeof value.sentAt !== "string") return null;
      return { type: "notifications", sentAt: value.sentAt, items };
    }
    case "subscribed": {
      const types = value.types;
      if (!Array.isArray(types) || !types.every(isNotificationType)) return null;
      if (typeof value.intervalSec !== "number") return null;
      return { type: "subscribed", types, intervalSec: value.intervalSec };
    }
    case "acked": {
      if (!isStringArray(value.ids)) return null;
      return { type: "acked", ids: value.ids };
    }
    case "error": {
      if (typeof value.code !== "string" || typeof value.message !== "string") return null;
      if (value.field !== undefined && typeof value.field !== "string") return null;
      return {
        type: "error",
        code: value.code,
        message: value.message,
        ...(typeof value.field === "string" ? { field: value.field } : {}),
      };
    }
    default:
      return null;
  }
}
