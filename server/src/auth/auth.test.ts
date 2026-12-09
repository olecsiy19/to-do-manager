import { afterEach, beforeEach, describe, it, expect } from "vitest";
import type { FastifyInstance } from "fastify";
import type Database from "better-sqlite3";
import { buildApp } from "../app.js";
import type { Clock } from "../clock.js";
import { openDb } from "../db/db.js";
import { createTestSession } from "./testing.js";
import { upsertUser } from "./users.js";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/** Fake clock whose time can be moved forward in tests. */
function steppingClock(startIso: string) {
  let t = new Date(startIso).getTime();
  const clock: Clock & { advance(ms: number): void } = {
    now: () => new Date(t),
    todayUtc: () => new Date(t).toISOString().slice(0, 10),
    advance: (ms) => {
      t += ms;
    },
  };
  return clock;
}

const SECRET = "test-secret";

let db: Database.Database;
let clock: ReturnType<typeof steppingClock>;
let app: FastifyInstance;

beforeEach(async () => {
  db = openDb(":memory:");
  clock = steppingClock("2026-12-09T12:00:00Z");
  app = buildApp({ db, clock, sessionSecret: SECRET });
  await app.ready();
});

afterEach(async () => {
  await app.close();
  db.close();
});

function seedUser() {
  return upsertUser(db, clock, {
    provider: "github",
    providerUserId: "gh-1",
    email: "ada@example.com",
    displayName: "Ada",
    avatarUrl: "https://example.com/ada.png",
  });
}

describe("GET /api/me", () => {
  it("returns 401 without a cookie", async () => {
    const res = await app.inject({ method: "GET", url: "/api/me" });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({
      error: { code: "unauthorized", message: "Authentication required" },
    });
  });

  it("returns the profile with a valid session cookie", async () => {
    const user = seedUser();
    const { cookie } = createTestSession(app, db, clock, user.id);

    const res = await app.inject({ method: "GET", url: "/api/me", headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      id: user.id,
      provider: "github",
      email: "ada@example.com",
      displayName: "Ada",
      avatarUrl: "https://example.com/ada.png",
    });
  });

  it("returns 401 for a cookie with a forged signature", async () => {
    const user = seedUser();
    const { sessionId } = createTestSession(app, db, clock, user.id);

    const res = await app.inject({
      method: "GET",
      url: "/api/me",
      headers: { cookie: `sid=${encodeURIComponent(`${sessionId}.forged`)}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it("returns 401 after logout with the same cookie", async () => {
    const user = seedUser();
    const { cookie } = createTestSession(app, db, clock, user.id);

    const logout = await app.inject({ method: "POST", url: "/api/logout", headers: { cookie } });
    expect(logout.statusCode).toBe(204);

    const res = await app.inject({ method: "GET", url: "/api/me", headers: { cookie } });
    expect(res.statusCode).toBe(401);
  });

  it("returns 401 once the session is older than 7 days", async () => {
    const user = seedUser();
    const { cookie } = createTestSession(app, db, clock, user.id);

    clock.advance(SEVEN_DAYS_MS + 1000);

    const res = await app.inject({ method: "GET", url: "/api/me", headers: { cookie } });
    expect(res.statusCode).toBe(401);
  });
});

describe("POST /api/logout", () => {
  it("returns 204 even when there is no session", async () => {
    const res = await app.inject({ method: "POST", url: "/api/logout" });
    expect(res.statusCode).toBe(204);
  });
});

describe("upsertUser", () => {
  it("creates one row per provider id and updates fields on later logins", () => {
    const first = upsertUser(db, clock, {
      provider: "google",
      providerUserId: "g-42",
      email: "old@example.com",
      displayName: "Old Name",
      avatarUrl: null,
    });
    const second = upsertUser(db, clock, {
      provider: "google",
      providerUserId: "g-42",
      email: "new@example.com",
      displayName: "New Name",
      avatarUrl: "https://example.com/new.png",
    });

    expect(second.id).toBe(first.id);
    expect(second.email).toBe("new@example.com");
    expect(second.displayName).toBe("New Name");
    expect(second.avatarUrl).toBe("https://example.com/new.png");

    const count = db
      .prepare("SELECT COUNT(*) AS n FROM users WHERE provider = ? AND provider_user_id = ?")
      .get("google", "g-42") as { n: number };
    expect(count.n).toBe(1);
  });
});
