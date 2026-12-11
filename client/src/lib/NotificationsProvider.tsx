import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ME_QUERY_KEY } from "@/hooks/useAuth";
import { nextDelay } from "@/lib/backoff";
import { dueLabelFromDays } from "@/lib/dates";
import {
  ack,
  applyBatch,
  createInitialState,
  DEFAULT_PREFERENCES,
  visibleItems,
  withPreferences,
  withStatus,
  type NotificationPreferences,
  type NotificationsState,
} from "@/lib/notificationsState";
import type { ConnectionStatus } from "@/lib/notificationsTypes";
import { countsOf, summaryMessage } from "@/lib/notificationText";
import {
  addPendingAcks,
  loadPendingAcks,
  removePendingAcks,
  savePendingAcks,
} from "@/lib/pendingAcks";
import {
  parseServerMessage,
  type ClientMessage,
  type Notification,
  type NotificationType,
} from "@/lib/wsMessages";

/** WebSocket.OPEN. Compared as a number so a stubbed WebSocket in tests works too. */
const SOCKET_OPEN = 1;
/** WebSocket.CONNECTING, as a number for the same reason. */
const SOCKET_CONNECTING = 0;
const ACK_CHUNK_SIZE = 100;
/** More new items than this in one batch become one summary toast. */
const INLINE_TOAST_LIMIT = 3;
/** Consecutive failed connection attempts before ["me"] is refetched. */
const FAILURES_BEFORE_SESSION_CHECK = 3;
const FIRST_BATCH_TOAST_ID = "notifications-first-batch";
const BATCH_SUMMARY_TOAST_ID = "notifications-batch-summary";

export interface NotificationsContextValue {
  /** Unread items of the enabled types, as received, minus acked ones. */
  items: Notification[];
  unreadCount: number;
  status: ConnectionStatus;
  /** True once the first batch of the session has arrived. */
  loaded: boolean;
  preferences: NotificationPreferences;
  setPreferences: (partial: Partial<NotificationPreferences>) => void;
  ackIds: (ids: string[]) => void;
  ackAll: () => void;
  /** Re-sends subscribe so the server answers with a fresh batch. */
  refresh: () => void;
  panelOpen: boolean;
  setPanelOpen: (open: boolean) => void;
}

const noop = () => undefined;

/** Used outside a provider (for example in hook tests): every call does nothing. */
const DETACHED_VALUE: NotificationsContextValue = {
  items: [],
  unreadCount: 0,
  status: "connecting",
  loaded: false,
  preferences: DEFAULT_PREFERENCES,
  setPreferences: noop,
  ackIds: noop,
  ackAll: noop,
  refresh: noop,
  panelOpen: false,
  setPanelOpen: noop,
};

const NotificationsContext = createContext<NotificationsContextValue>(DETACHED_VALUE);

/**
 * The server sends its first batch before it reads any ack, so a refreshed page could show
 * a notification the user already checked. Hiding the pending acks from the start prevents that.
 */
function initialStateWithPendingAcks(): NotificationsState {
  return { ...createInitialState(), ackedIds: new Set(loadPendingAcks()) };
}

export function socketUrl(): string {
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${location.host}/ws`;
}

function chunks<T>(values: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < values.length; start += size) {
    result.push(values.slice(start, start + size));
  }
  return result;
}

function sendIfOpen(ws: WebSocket, message: ClientMessage): void {
  if (ws.readyState !== SOCKET_OPEN) return;
  ws.send(JSON.stringify(message));
}

function subscribeMessage(state: NotificationsState): ClientMessage {
  return {
    type: "subscribe",
    types: state.preferences.types,
    intervalSec: state.preferences.intervalSec,
  };
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [snapshot, setSnapshot] = useState<NotificationsState>(initialStateWithPendingAcks);
  const [panelOpen, setPanelOpen] = useState(false);

  // The ref is the source of truth so socket handlers always see the latest state
  // synchronously. The snapshot only drives rendering.
  const stateRef = useRef<NotificationsState>(snapshot);
  const socketRef = useRef<WebSocket | null>(null);
  const failuresRef = useRef(0);
  const firstBatchRef = useRef(true);
  // Acks not yet confirmed by the server. Kept in localStorage so a refresh keeps them.
  const pendingRef = useRef<string[]>(loadPendingAcks());

  const commit = useCallback((next: NotificationsState) => {
    stateRef.current = next;
    setSnapshot(next);
  }, []);

  const sendWhenConnected = useCallback((message: ClientMessage) => {
    const ws = socketRef.current;
    if (!ws || stateRef.current.status !== "connected") return;
    sendIfOpen(ws, message);
  }, []);

  const refresh = useCallback(() => {
    sendWhenConnected(subscribeMessage(stateRef.current));
  }, [sendWhenConnected]);

  const setPreferences = useCallback(
    (partial: Partial<NotificationPreferences>) => {
      commit(withPreferences(stateRef.current, partial));
      refresh();
    },
    [commit, refresh],
  );

  const ackIds = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      commit(ack(stateRef.current, ids));
      // Stored before sending: if the socket is down, the next connect sends it.
      pendingRef.current = addPendingAcks(pendingRef.current, ids);
      savePendingAcks(pendingRef.current);
      for (const chunk of chunks(ids, ACK_CHUNK_SIZE)) {
        sendWhenConnected({ type: "ack", ids: chunk });
      }
    },
    [commit, sendWhenConnected],
  );

  const ackAll = useCallback(() => {
    ackIds(visibleItems(stateRef.current).map((item) => item.id));
  }, [ackIds]);

  // One socket per signed-in session. Cleanup closes it, so sign-out and unmount leave nothing open.
  useEffect(() => {
    let disposed = false;
    let current: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const announce = (newItems: Notification[], types: NotificationType[], first: boolean) => {
      const fresh = newItems.filter((item) => types.includes(item.type));
      if (fresh.length === 0) return;

      if (first || fresh.length > INLINE_TOAST_LIMIT) {
        toast(summaryMessage(countsOf(fresh)), {
          id: first ? FIRST_BATCH_TOAST_ID : BATCH_SUMMARY_TOAST_ID,
          action: { label: "View", onClick: () => setPanelOpen(true) },
        });
        return;
      }
      for (const item of fresh) {
        toast(item.title, {
          id: `notification-${item.id}`,
          description: dueLabelFromDays(item.daysUntilDue).text,
        });
      }
    };

    const receive = (ws: WebSocket, raw: string) => {
      const message = parseServerMessage(raw);
      if (!message) return;

      if (message.type === "connected") {
        failuresRef.current = 0;
        firstBatchRef.current = true;
        const next = withStatus(stateRef.current, "connected");
        commit(next);
        sendIfOpen(ws, subscribeMessage(next));
        // Unconfirmed acks go out again; the server stores them idempotently.
        for (const chunk of chunks(pendingRef.current, ACK_CHUNK_SIZE)) {
          sendIfOpen(ws, { type: "ack", ids: chunk });
        }
        return;
      }

      if (message.type === "acked") {
        pendingRef.current = removePendingAcks(pendingRef.current, message.ids);
        savePendingAcks(pendingRef.current);
        return;
      }

      if (message.type === "notifications") {
        const first = firstBatchRef.current;
        firstBatchRef.current = false;
        const { state, newItems } = applyBatch(stateRef.current, message.items);
        commit(state);
        announce(newItems, state.preferences.types, first);
      }
    };

    const lost = (ws: WebSocket) => {
      // Browsers fire error and then close for one failure. Only the first event counts.
      if (disposed || ws !== current) return;
      current = null;
      socketRef.current = null;
      ws.close();

      failuresRef.current += 1;
      commit(withStatus(stateRef.current, "reconnecting"));
      if (failuresRef.current === FAILURES_BEFORE_SESSION_CHECK) {
        // Repeated failures may mean the session expired. Refetching "me" sends an
        // expired session to /login through the normal 401 handling.
        void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
      }
      timer = setTimeout(() => {
        timer = null;
        connect();
      }, nextDelay(failuresRef.current - 1));
    };

    const connect = (): void => {
      if (disposed) return;
      const ws = new globalThis.WebSocket(socketUrl());
      current = ws;
      socketRef.current = ws;
      ws.onmessage = (event: MessageEvent) => {
        if (disposed || ws !== current || typeof event.data !== "string") return;
        receive(ws, event.data);
      };
      ws.onclose = () => lost(ws);
      ws.onerror = () => lost(ws);
    };

    connect();

    return () => {
      disposed = true;
      if (timer !== null) clearTimeout(timer);
      if (current) {
        const ws = current;
        if (ws.readyState === SOCKET_CONNECTING) {
          // Closing during the handshake makes browsers log "closed before the connection
          // is established" (StrictMode hits this on every mount). Close once it opens instead.
          ws.onopen = () => ws.close();
        } else {
          ws.close();
        }
      }
      current = null;
      socketRef.current = null;
    };
  }, [commit, queryClient]);

  const value = useMemo<NotificationsContextValue>(() => {
    const items = visibleItems(snapshot);
    return {
      items,
      unreadCount: items.length,
      status: snapshot.status,
      loaded: snapshot.loaded,
      preferences: snapshot.preferences,
      setPreferences,
      ackIds,
      ackAll,
      refresh,
      panelOpen,
      setPanelOpen,
    };
  }, [snapshot, setPreferences, ackIds, ackAll, refresh, panelOpen]);

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications(): NotificationsContextValue {
  return useContext(NotificationsContext);
}

/** The refresh function alone, for mutations that change tasks. Stable across renders. */
export function useNotificationsRefresh(): () => void {
  return useContext(NotificationsContext).refresh;
}
