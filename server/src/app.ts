import Fastify from "fastify";
import cookie from "@fastify/cookie";
import type Database from "better-sqlite3";
import type { Clock } from "./clock.js";
import { authRoutes } from "./routes/auth.js";

export interface AppDeps {
  db: Database.Database;
  clock: Clock;
  /** Secret used to sign the session cookie (SESSION_SECRET). */
  sessionSecret: string;
}

/** Builds the Fastify app without listening, so tests can use app.inject(). */
export function buildApp({ db, clock, sessionSecret }: AppDeps) {
  const app = Fastify({ logger: false });

  app.register(cookie, { secret: sessionSecret });
  app.decorateRequest("user", null);

  app.get("/api/health", async () => ({ status: "ok" }));
  app.register(authRoutes(db, clock), { prefix: "/api" });

  return app;
}
