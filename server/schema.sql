-- SQLite schema. Idempotent: safe to run on every start.

CREATE TABLE IF NOT EXISTS users (
  id              INTEGER PRIMARY KEY,
  provider        TEXT NOT NULL CHECK (provider IN ('google', 'github')),
  provider_user_id TEXT NOT NULL,
  email           TEXT NULL,
  display_name   TEXT NOT NULL,
  avatar_url      TEXT NULL,
  created_at      TEXT NOT NULL,
  UNIQUE (provider, provider_user_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  id          TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lists (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id           INTEGER PRIMARY KEY,
  list_id      INTEGER NOT NULL REFERENCES lists (id) ON DELETE CASCADE,
  user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done')),
  priority     TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
  due_date     TEXT NULL,  -- "YYYY-MM-DD" (UTC)
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

-- A notification the user has marked as read. Keyed by the same parts as the notification
-- id, so a changed due date or type is a different key and notifies again.
CREATE TABLE IF NOT EXISTS notification_acks (
  user_id   INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  task_id   INTEGER NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  type      TEXT NOT NULL CHECK (type IN ('overdue', 'due_soon')),
  due_date  TEXT NOT NULL,
  acked_at  TEXT NOT NULL,
  PRIMARY KEY (user_id, task_id, type, due_date)
);

CREATE INDEX IF NOT EXISTS idx_lists_user_id ON lists (user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_user_id ON tasks (user_id);
CREATE INDEX IF NOT EXISTS idx_notification_acks_user_id ON notification_acks (user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_list_id ON tasks (list_id);
CREATE INDEX IF NOT EXISTS idx_tasks_due_date ON tasks (due_date);
