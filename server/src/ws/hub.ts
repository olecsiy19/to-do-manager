import type { WebSocket } from "@fastify/websocket";

/** WebSocket readyState value for an open connection (same as WebSocket.OPEN). */
const WS_OPEN = 1;

/** Registry of open sockets per user. One instance per app (see buildApp), never module-level. */
export interface WsHub {
  add(userId: number, socket: WebSocket): void;
  /** Removes the socket; drops the user's entry when it was the last one. */
  remove(userId: number, socket: WebSocket): void;
  /** Snapshot of the user's sockets (empty set if none). */
  get(userId: number): Set<WebSocket>;
  count(userId: number): number;
  /** JSON-encodes and sends, but only if the socket is still open. */
  send(socket: WebSocket, message: unknown): void;
}

export function createWsHub(): WsHub {
  const sockets = new Map<number, Set<WebSocket>>();

  return {
    add(userId, socket) {
      let set = sockets.get(userId);
      if (!set) {
        set = new Set();
        sockets.set(userId, set);
      }
      set.add(socket);
    },
    remove(userId, socket) {
      const set = sockets.get(userId);
      if (!set) return;
      set.delete(socket);
      if (set.size === 0) sockets.delete(userId);
    },
    get(userId) {
      return new Set(sockets.get(userId) ?? []);
    },
    count(userId) {
      return sockets.get(userId)?.size ?? 0;
    },
    send(socket, message) {
      if (socket.readyState !== WS_OPEN) return;
      socket.send(JSON.stringify(message));
    },
  };
}

declare module "fastify" {
  interface FastifyInstance {
    wsHub: WsHub;
  }
}
