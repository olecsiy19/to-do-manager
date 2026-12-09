import type { FastifyInstance } from "fastify";
import type Database from "better-sqlite3";
import type { Clock } from "../clock.js";
import { SESSION_COOKIE, createSession } from "./sessions.js";

/**
 * Test helper: creates a real session row and returns a Cookie header
 * signed with the app's own secret (same signing path as setSessionCookie).
 */
export function createTestSession(
  app: FastifyInstance,
  db: Database.Database,
  clock: Clock,
  userId: number,
): { sessionId: string; cookie: string } {
  const sessionId = createSession(db, clock, userId);
  const signed = app.signCookie(sessionId);
  return {
    sessionId,
    cookie: `${SESSION_COOKIE}=${encodeURIComponent(signed)}`,
  };
}
