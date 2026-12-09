import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildApp } from "./app.js";
import { systemClock } from "./clock.js";
import { loadConfig } from "./config.js";
import { openDb } from "./db/db.js";

// Load the repo-root .env (if present). Variables already set in the shell win.
const rootEnv = fileURLToPath(new URL("../../.env", import.meta.url));
if (existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

const port = Number(process.env.PORT ?? 3000);
const sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret) {
  throw new Error("SESSION_SECRET environment variable is required");
}

const db = openDb(process.env.DB_PATH ?? "./data/app.db");
const config = loadConfig(process.env);
const app = buildApp({ db, clock: systemClock, sessionSecret, config });

app.listen({ port, host: "127.0.0.1" }).then(() => {
  console.log(`server listening on http://localhost:${port}`);
});
