// Usage: npm run seed   (idempotent; DB path from DB_PATH, default ./data/app.db)
import { systemClock } from "./src/clock.js";
import { openDb } from "./src/db/db.js";
import { runSeed } from "./src/db/seed.js";

const path = process.env.DB_PATH ?? "./data/app.db";
const db = openDb(path);
try {
  const { users, lists, tasks } = runSeed(db, systemClock);
  console.log(`seeded ${path}: users=${users} lists=${lists} tasks=${tasks}`);
} finally {
  db.close();
}
