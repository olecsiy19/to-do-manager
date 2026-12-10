/*
 * Acks the server has not confirmed yet ("acked" reply). They are kept in localStorage so a
 * refresh does not lose a read notification. The server stays the source of truth: once an
 * ack is confirmed it is removed here. Storage may be unavailable (private mode, blocked
 * site data); then acks live only in memory for this page.
 */

const STORAGE_KEY = "notifications.pendingAcks";
/** Same bound as the acked-id list in notificationsState. The oldest pending ids are dropped first. */
export const MAX_PENDING_ACKS = 1000;

export function loadPendingAcks(): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return [];
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter((entry): entry is string => typeof entry === "string").slice(-MAX_PENDING_ACKS);
  } catch {
    return [];
  }
}

export function savePendingAcks(ids: string[]): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Storage unavailable or full: the acks still go out on this page's socket.
  }
}

/** Adds ids, keeping the newest MAX_PENDING_ACKS. Returns a new array. */
export function addPendingAcks(current: string[], ids: string[]): string[] {
  const incoming = new Set(ids);
  return [...current.filter((id) => !incoming.has(id)), ...ids].slice(-MAX_PENDING_ACKS);
}

/** Removes confirmed ids. Returns a new array. */
export function removePendingAcks(current: string[], ids: string[]): string[] {
  const confirmed = new Set(ids);
  return current.filter((id) => !confirmed.has(id));
}
