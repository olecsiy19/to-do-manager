import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type Database from "better-sqlite3";
import type { WebSocket } from "@fastify/websocket";
import type { Clock } from "../clock.js";
import type { AppConfig } from "../config.js";
import { UNAUTHORIZED_BODY, getRequestUser } from "../auth/requireAuth.js";
import { createNotifier } from "./notifier.js";

/** Largest incoming frame accepted from a client. Larger frames close the connection. */
export const WS_MAX_PAYLOAD_BYTES = 4 * 1024;

export const FORBIDDEN_ORIGIN_BODY = {
  error: { code: "forbidden_origin", message: "Origin not allowed" },
} as const;

/**
 * GET /ws. Auth and Origin are checked in preValidation, so a rejected client gets a
 * plain HTTP response and never a socket. Origin is checked first, then the session.
 */
export function wsRoutes(db: Database.Database, clock: Clock, config: AppConfig) {
  const allowedOrigin = new URL(config.appUrl).origin;

  return async function (app: FastifyInstance) {
    app.get(
      "/ws",
      {
        websocket: true,
        preValidation: async (request: FastifyRequest, reply: FastifyReply) => {
          const origin = request.headers.origin;
          if (origin !== undefined && origin !== allowedOrigin) {
            return reply.code(403).send(FORBIDDEN_ORIGIN_BODY);
          }

          const user = getRequestUser(request, db, clock);
          if (!user) {
            return reply.code(401).send(UNAUTHORIZED_BODY);
          }
          request.user = user;
        },
      },
      (socket: WebSocket, request: FastifyRequest) => {
        const user = request.user;
        if (!user) {
          socket.close(1008, "Authentication required");
          return;
        }

        const hub = app.wsHub;
        hub.add(user.id, socket);
        hub.send(socket, { type: "connected", user: { id: user.id } });

        const notifier = createNotifier({
          db,
          clock,
          hub,
          socket,
          userId: user.id,
          intervalMs: config.notifications.intervalMs,
        });
        const cleanup = () => {
          notifier.stop();
          hub.remove(user.id, socket);
        };
        socket.on("close", cleanup);
        socket.on("error", cleanup);

        // Initial notifications batch goes out after "connected".
        notifier.start();

        socket.on("message", (data) => {
          try {
            JSON.parse(data.toString());
          } catch {
            hub.send(socket, {
              type: "error",
              code: "bad_message",
              message: "Message is not valid JSON",
            });
            return;
          }
          // No client message types are implemented yet (subscribe/ack come in task 3.3),
          // so every valid JSON message is an unknown type for now.
          hub.send(socket, {
            type: "error",
            code: "bad_message",
            message: "Unknown message type",
          });
        });
      },
    );
  };
}
