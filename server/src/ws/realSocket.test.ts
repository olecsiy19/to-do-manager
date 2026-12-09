import { describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import { buildApp } from "../app.js";
import { createTestSession } from "../auth/testing.js";
import { upsertUser } from "../auth/users.js";
import { fixedClock } from "../clock.js";
import { openDb } from "../db/db.js";
import { NOW } from "../test/harness.js";
import { closeAllSockets, openSocket } from "../test/wsClient.js";

// Smoke test over a real TCP listener. The other WebSocket tests use injectWS or the
// in-process server; this one proves the actual HTTP upgrade works. No timers are faked,
// and the app is built with the default config so nothing reads process.env or .env.

describe("WebSocket over a real TCP connection", () => {
  it("upgrades with the signed sid cookie, then sends connected and the initial batch", async () => {
    const clock = fixedClock(NOW);
    const db = openDb(":memory:");
    const app = buildApp({ db, clock, sessionSecret: "smoke-test-secret" });

    try {
      await app.listen({ port: 0, host: "127.0.0.1" });
      const user = upsertUser(db, clock, {
        provider: "google",
        providerUserId: "smoke-sub",
        email: "smoke@example.com",
        displayName: "Smoke",
        avatarUrl: null,
      });
      const { cookie } = createTestSession(app, db, clock, user.id);
      const { port } = app.server.address() as AddressInfo;

      const socket = await openSocket(`ws://127.0.0.1:${port}/ws`, { cookie });
      expect(await socket.nextMessage()).toEqual({ type: "connected", user: { id: user.id } });
      expect(await socket.nextMessage()).toMatchObject({ type: "notifications", items: [] });
    } finally {
      await closeAllSockets();
      await app.close();
      db.close();
    }
  });
});
