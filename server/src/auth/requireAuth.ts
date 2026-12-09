import type { FastifyReply, FastifyRequest } from "fastify";
import type Database from "better-sqlite3";
import type { Clock } from "../clock.js";
import { SESSION_COOKIE, getSessionUser } from "./sessions.js";
import type { User } from "./users.js";

declare module "fastify" {
  interface FastifyRequest {
    /** Set by requireAuth. Null when the request is anonymous. */
    user: User | null;
  }
}

export const UNAUTHORIZED_BODY = {
  error: { code: "unauthorized", message: "Authentication required" },
} as const;

/** Resolves the signed "sid" cookie of a request to its user. Null if missing, tampered, unknown or expired. */
export function getRequestUser(request: FastifyRequest, db: Database.Database, clock: Clock): User | null {
  const raw = request.cookies[SESSION_COOKIE];
  const unsigned = raw ? request.unsignCookie(raw) : null;
  return unsigned?.valid ? getSessionUser(db, clock, unsigned.value) : null;
}

/** preHandler factory: resolves the signed "sid" cookie to a user or replies 401. */
export function createRequireAuth(db: Database.Database, clock: Clock) {
  return async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
    const user = getRequestUser(request, db, clock);

    if (!user) {
      return reply.code(401).send(UNAUTHORIZED_BODY);
    }
    request.user = user;
  };
}
