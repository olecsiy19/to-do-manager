import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import { fixedClock } from "../clock.js";
import { openDb } from "./db.js";
import { runSeed, countRows, DEMO_PROVIDER_USER_ID } from "./seed.js";

const clock = fixedClock("2026-12-09T12:00:00Z");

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
});
