import { randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import type Database from "better-sqlite3";
import type { Clock } from "../clock.js";
import { createSession, setSessionCookie } from "./sessions.js";
import { upsertUser, type UpsertUserInput } from "./users.js";

// Shared OAuth helpers (used by Google now, GitHub in task 1.3).

export const STATE_COOKIE = "oauth_state";
export const STATE_TTL_SECONDS = 10 * 60;

/** Per-request CSRF token for the authorization code flow. */
export function createState(): string {
  return randomBytes(32).toString("hex");
}

export function setStateCookie(reply: FastifyReply, state: string): void {
  reply.setCookie(STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    path: "/auth",
    signed: true,
    secure: process.env.NODE_ENV === "production",
    maxAge: STATE_TTL_SECONDS,
  });
}

/**
 * Returns the state value stored in the signed state cookie (or null if absent/tampered)
 * and always clears the cookie, so a state can be used at most once.
 */
export function readAndClearStateCookie(request: FastifyRequest, reply: FastifyReply): string | null {
  const raw = request.cookies[STATE_COOKIE];
  const unsigned = raw ? request.unsignCookie(raw) : null;
  reply.clearCookie(STATE_COOKIE, { path: "/auth" });
  return unsigned?.valid ? unsigned.value : null;
}

/** Timing-safe string equality. Different lengths compare as unequal. */
export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/** Redirect back to the frontend login page with an error code (no details leaked). */
export function loginErrorUrl(appUrl: string, error: string): string {
  return `${appUrl}/login?error=${encodeURIComponent(error)}`;
}

/** Creates or updates the user, opens a session, sets the cookie and returns the redirect target. */
export function completeLogin(
  reply: FastifyReply,
  db: Database.Database,
  clock: Clock,
  appUrl: string,
  input: UpsertUserInput,
): string {
  const user = upsertUser(db, clock, input);
  const sessionId = createSession(db, clock, user.id);
  setSessionCookie(reply, sessionId);
  return `${appUrl}/`;
}
