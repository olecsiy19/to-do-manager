import { afterEach, beforeEach, expect } from "vitest";
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from "fastify";
import type Database from "better-sqlite3";
import { buildApp } from "../app.js";
import { fixedClock, type Clock } from "../clock.js";
import { openDb } from "../db/db.js";
import { createTestSession } from "../auth/testing.js";
import { upsertUser } from "../auth/users.js";

export const SECRET = "test-secret";
export const NOW = "2026-12-09T12:00:00.000Z";

export interface ListJson {
  id: number;
  name: string;
  createdAt: string;
  taskCount: number;
}

export interface Harness {
  app: FastifyInstance;
  db: Database.Database;
  clock: Clock;
  /** Session cookie for user A (github). */
  cookieA: string;
  /** Session cookie for user B (google). */
  cookieB: string;
  userAId: number;
  userBId: number;
  call(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    url: string,
    cookie?: string,
    payload?: unknown,
  ): Promise<LightMyRequestResponse>;
  createList(cookie: string, name: string): Promise<ListJson>;
}

/** Asserts a 400 validation_error whose fields object has exactly these keys. */
export function expectValidationFields(res: LightMyRequestResponse, keys: string[]) {
  expect(res.statusCode).toBe(400);
  const body = res.json();
  expect(body.error.code).toBe("validation_error");
  expect(body.error.message).toBe("Invalid input");
  expect(Object.keys(body.error.fields).sort()).toEqual([...keys].sort());
}

/**
 * Registers beforeEach/afterEach hooks that build a fresh in-memory app with
 * two logged-in users (A and B). Returns one stable object, filled per test.
 */
export function useHarness(clock: Clock = fixedClock(NOW)): Harness {
  const h = {} as Harness;

  beforeEach(async () => {
    const db = openDb(":memory:");
    const app = buildApp({ db, clock, sessionSecret: SECRET });
    await app.ready();

    const userA = upsertUser(db, clock, {
      provider: "github",
      providerUserId: "gh-a",
      email: "a@example.com",
      displayName: "User A",
      avatarUrl: null,
    });
    const userB = upsertUser(db, clock, {
      provider: "google",
      providerUserId: "g-b",
      email: "b@example.com",
      displayName: "User B",
      avatarUrl: null,
    });

    const call: Harness["call"] = (method, url, cookie, payload) => {
      const options: InjectOptions = {
        method,
        url,
        headers: cookie ? { cookie } : undefined,
        payload: payload as object | undefined,
      };
      return app.inject(options);
    };

    Object.assign(h, {
      app,
      db,
      clock,
      cookieA: createTestSession(app, db, clock, userA.id).cookie,
      cookieB: createTestSession(app, db, clock, userB.id).cookie,
      userAId: userA.id,
      userBId: userB.id,
      call,
      createList: async (cookie: string, name: string) => {
        const res = await h.call("POST", "/api/lists", cookie, { name });
        if (res.statusCode !== 201) throw new Error(`createList failed: ${res.body}`);
        return res.json<ListJson>();
      },
    });
  });

  afterEach(async () => {
    await h.app.close();
    h.db.close();
  });

  return h;
}
