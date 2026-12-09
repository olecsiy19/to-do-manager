import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

const SCHEMA_PATH = fileURLToPath(new URL("../../schema.sql", import.meta.url));

/**
 * Opens (creating if needed) the SQLite database at `path` and applies schema.sql.
 * Pass ":memory:" for an in-memory database (tests).
 */
export function openDb(path: string): Database.Database {
  if (path !== ":memory:") {
    mkdirSync(dirname(path), { recursive: true });
  }

  const db = new Database(path);
  // SQLite's lower() only folds ASCII; this lets search match Cyrillic and other scripts too.
  db.function("lower_u", { deterministic: true }, (s: unknown) => (s == null ? "" : String(s).toLowerCase()));
  db.pragma("foreign_keys = ON");
  db.pragma("journal_mode = WAL");
  db.exec(readFileSync(SCHEMA_PATH, "utf8"));
  return db;
}
