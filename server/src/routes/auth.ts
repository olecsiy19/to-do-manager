import type { FastifyPluginAsync } from "fastify";
import type Database from "better-sqlite3";
import type { Clock } from "../clock.js";
import { createRequireAuth } from "../auth/requireAuth.js";
import { SESSION_COOKIE, clearSessionCookie, deleteSession } from "../auth/sessions.js";

export function authRoutes(db: Database.Database, clock: Clock): FastifyPluginAsync {
  const requireAuth = createRequireAuth(db, clock);

  return async (app) => {
    app.get("/me", { preHandler: requireAuth }, async (request) => {
      const user = request.user!;
      return {
        id: user.id,
        provider: user.provider,
        email: user.email,
        displayName: user.displayName,
        avatarUrl: user.avatarUrl,
      };
    });

    app.post("/logout", async (request, reply) => {
      const raw = request.cookies[SESSION_COOKIE];
      const unsigned = raw ? request.unsignCookie(raw) : null;
      if (unsigned?.valid) {
        deleteSession(db, unsigned.value);
      }
      clearSessionCookie(reply);
      return reply.code(204).send();
    });
  };
}
