import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import { fixedClock } from "../clock.js";
import { openDb } from "./db.js";
import { runSeed, countRows, DEMO_PROVIDER_USER_ID, UserNotFoundError, type SeedTarget } from "./seed.js";

const clock = fixedClock("2026-12-09T12:00:00Z");
const REAL_USER: SeedTarget = { provider: "github", providerUserId: "19575226" };

/** Simulates a user who logged in once via the app. */
function loginOnce(db: Database.Database, target: SeedTarget): number {
  const row = db
    .prepare("INSERT INTO users (provider, provider_user_id, display_name, created_at) VALUES (?, ?, 'Real User', ?) RETURNING id")
    .get(target.provider, target.providerUserId, clock.now().toISOString()) as { id: number };
  return row.id;
}

describe("database", () => {
  let db: Database.Database;

  beforeEach(() => {
    db = openDb(":memory:");
  });

  afterEach(() => {
    db.close();
  });

  it("deleting a list deletes its tasks (cascade)", () => {
    runSeed(db, clock);
    const list = db.prepare("SELECT id FROM lists WHERE name = 'Work'").get() as { id: number };
    const before = countRows(db).tasks;
    const inList = (db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE list_id = ?").get(list.id) as { n: number }).n;
    expect(inList).toBeGreaterThan(0);

    db.prepare("DELETE FROM lists WHERE id = ?").run(list.id);

    expect(countRows(db).tasks).toBe(before - inList);
    const orphans = (db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE list_id = ?").get(list.id) as { n: number }).n;
    expect(orphans).toBe(0);
  });

  it("running the seed twice yields the same row counts", () => {
    const first = runSeed(db, clock);
    const second = runSeed(db, clock);

    expect(second).toEqual(first);
    expect(first).toEqual({ users: 1, lists: 3, tasks: 15 });
    const user = db.prepare("SELECT provider_user_id FROM users").get() as { provider_user_id: string };
    expect(user.provider_user_id).toBe(DEMO_PROVIDER_USER_ID);
  });

  it("seeding a real user twice gives the same counts and keeps their own lists", () => {
    const userId = loginOnce(db, REAL_USER);
    const otherId = loginOnce(db, { provider: "google", providerUserId: "someone-else" });
    db.prepare("INSERT INTO lists (user_id, name, created_at) VALUES (?, 'Work', ?)").run(otherId, clock.now().toISOString());
    const myList = db
      .prepare("INSERT INTO lists (user_id, name, created_at) VALUES (?, 'My list', ?) RETURNING id")
      .get(userId, clock.now().toISOString()) as { id: number };
    db.prepare(
      "INSERT INTO tasks (list_id, user_id, title, created_at, updated_at) VALUES (?, ?, 'My task', ?, ?)",
    ).run(myList.id, userId, clock.now().toISOString(), clock.now().toISOString());

    const first = runSeed(db, clock, REAL_USER);
    const second = runSeed(db, clock, REAL_USER);

    expect(second).toEqual(first);
    expect(first).toEqual({ users: 2, lists: 5, tasks: 16 });
    const survivor = db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE list_id = ? AND title = 'My task'").get(myList.id) as { n: number };
    expect(survivor.n).toBe(1);
    const otherWork = db.prepare("SELECT COUNT(*) AS n FROM lists WHERE user_id = ? AND name = 'Work'").get(otherId) as { n: number };
    expect(otherWork.n).toBe(1);
  });

  it("does not create a user that has not logged in", () => {
    expect(() => runSeed(db, clock, REAL_USER)).toThrow(UserNotFoundError);
    expect(countRows(db)).toEqual({ users: 0, lists: 0, tasks: 0 });
  });
});
