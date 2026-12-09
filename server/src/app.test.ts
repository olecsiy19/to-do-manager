import { describe, it, expect } from "vitest";
import { buildApp } from "./app.js";
import { fixedClock } from "./clock.js";
import { openDb } from "./db/db.js";

describe("GET /api/health", () => {
  it("returns status ok", async () => {
    const db = openDb(":memory:");
    const app = buildApp({
      db,
      clock: fixedClock("2026-12-09T12:00:00Z"),
      sessionSecret: "test-secret",
    });
    const res = await app.inject({ method: "GET", url: "/api/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
    await app.close();
    db.close();
  });
});
