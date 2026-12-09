import { randomBytes } from "node:crypto";
import type { FastifyReply } from "fastify";
import type Database from "better-sqlite3";
import type { Clock } from "../clock.js";
import { toUser, type User } from "./users.js";

export const SESSION_COOKIE = "sid";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function createSession(db: Database.Database, clock: Clock, userId: number): string {
  const id = randomBytes(32).toString("hex");
  const now = clock.now();
  const expires = new Date(now.getTime() + SESSION_TTL_MS);
  db.prepare(
    "INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
  ).run(id, userId, now.toISOString(), expires.toISOString());
  return id;
}

/** Returns the session's user, or null if the session is unknown or expired (expired rows are deleted). */
export function getSessionUser(db: Database.Database, clock: Clock, sessionId: string): User | null {
  const row = db
    .prepare<
      unknown[],
      {
        id: number;
        provider: User["provider"];
        provider_user_id: string;
        email: string | null;
        display_name: string;
        avatar_url: string | null;
        expires_at: string;
      }
    >(
      `SELECT u.id, u.provider, u.provider_user_id, u.email, u.display_name, u.avatar_url, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = ?`,
    )
    .get(sessionId);
  if (!row) return null;

  if (row.expires_at <= clock.now().toISOString()) {
    deleteSession(db, sessionId);
    return null;
  }
  return toUser(row);
}

export function deleteSession(db: Database.Database, sessionId: string): void {
  db.prepare("DELETE FROM sessions WHERE id = ?").run(sessionId);
}

export function setSessionCookie(reply: FastifyReply, sessionId: string): void {
  reply.setCookie(SESSION_COOKIE, sessionId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    signed: true,
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { path: "/" });
}
