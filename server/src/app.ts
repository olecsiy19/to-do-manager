import Fastify from "fastify";
import cookie from "@fastify/cookie";
import websocket from "@fastify/websocket";
import type Database from "better-sqlite3";
import type { Clock } from "./clock.js";
import { DEFAULT_CONFIG, type AppConfig } from "./config.js";
import { authRoutes } from "./routes/auth.js";
import { listRoutes } from "./routes/lists.js";
import { taskRoutes } from "./routes/tasks.js";
import { googleAuthRoutes } from "./auth/google.js";
import { githubAuthRoutes } from "./auth/github.js";
import { createWsHub } from "./ws/hub.js";
import { WS_MAX_PAYLOAD_BYTES, wsRoutes } from "./ws/wsRoutes.js";

export interface AppDeps {
  db: Database.Database;
  clock: Clock;
  /** Secret used to sign the session cookie (SESSION_SECRET). */
  sessionSecret: string;
  /** OAuth/app config. Defaults to Google disabled with default provider URLs. */
  config?: AppConfig;
}

/** Builds the Fastify app without listening, so tests can use app.inject(). */
export function buildApp({ db, clock, sessionSecret, config = DEFAULT_CONFIG }: AppDeps) {
  const app = Fastify({ logger: false });

  app.register(cookie, { secret: sessionSecret });
  app.decorateRequest("user", null);
  app.decorate("wsHub", createWsHub());
  app.register(websocket, { options: { maxPayload: WS_MAX_PAYLOAD_BYTES } });

  app.get("/api/health", async () => ({ status: "ok" }));
  app.register(authRoutes(db, clock), { prefix: "/api" });
  app.register(listRoutes(db, clock), { prefix: "/api" });
  app.register(taskRoutes(db, clock), { prefix: "/api" });
  app.register(googleAuthRoutes(db, clock, config));
  app.register(githubAuthRoutes(db, clock, config));
  app.register(wsRoutes(db, clock, config));

  return app;
}
