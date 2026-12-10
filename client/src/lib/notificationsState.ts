import type { ConnectionStatus } from "@/lib/notificationsTypes";
import type { Notification, NotificationType } from "@/lib/wsMessages";

export const MAX_SEEN_IDS = 2000;
export const MAX_ACKED_IDS = 1000;

export interface NotificationPreferences {
  types: NotificationType[];
  intervalSec: number;
}

export const DEFAULT_PREFERENCES: NotificationPreferences = {
  types: ["overdue", "due_soon"],
  intervalSec: 60,
};

export interface NotificationsState {
  /** The current unread list as last received, minus locally acked ids. */
  items: Notification[];
  status: ConnectionStatus;
  preferences: NotificationPreferences;
  /** Ids acked in this session. Re-sent after every reconnect. */
  ackedIds: Set<string>;
  /** Ids ever received in this session, used to decide what is new. */
  seenIds: Set<string>;
  /** True once a batch has arrived. */
  loaded: boolean;
}

export function createInitialState(): NotificationsState {
  return {
    items: [],
    status: "connecting",
    preferences: DEFAULT_PREFERENCES,
    ackedIds: new Set(),
    seenIds: new Set(),
    loaded: false,
  };
}

/** Keeps the newest `max` values, in insertion order. Always returns a new Set. */
export function capIds(values: Iterable<string>, max: number): Set<string> {
  const all = [...values];
  return new Set(all.slice(Math.max(0, all.length - max)));
}

/** Items the user has switched on in the preferences. Acked items are already gone from `items`. */
export function visibleItems(state: NotificationsState): Notification[] {
  return state.items.filter((item) => state.preferences.types.includes(item.type));
}

/**
 * Applies a full batch from the server. The batch replaces the list, minus acked ids.
 * `newItems` are the ids never seen before in this session and not acked.
 */
export function applyBatch(
  state: NotificationsState,
  batch: Notification[],
): { state: NotificationsState; newItems: Notification[] } {
  const batchIds = new Set(batch.map((item) => item.id));
  const visible = batch.filter((item) => !state.ackedIds.has(item.id));
  const newItems = visible.filter((item) => !state.seenIds.has(item.id));

  const seenIds = capIds([...state.seenIds, ...batch.map((item) => item.id)], MAX_SEEN_IDS);
  // An acked id that no longer appears in the batch is dropped from the acked set.
  const ackedIds = new Set([...state.ackedIds].filter((id) => batchIds.has(id)));

  return {
    state: { ...state, items: visible, seenIds, ackedIds, loaded: true },
    newItems,
  };
}

/** Removes the ids locally and remembers them as acked. */
export function ack(state: NotificationsState, ids: string[]): NotificationsState {
  const toAck = new Set(ids);
  const items = state.items.filter((item) => !toAck.has(item.id));
  const ackedIds = capIds(
    [...[...state.ackedIds].filter((id) => !toAck.has(id)), ...ids],
    MAX_ACKED_IDS,
  );
  return { ...state, items, ackedIds };
}

export function withStatus(state: NotificationsState, status: ConnectionStatus): NotificationsState {
  return { ...state, status };
}

export function withPreferences(
  state: NotificationsState,
  partial: Partial<NotificationPreferences>,
): NotificationsState {
  return { ...state, preferences: { ...state.preferences, ...partial } };
}
