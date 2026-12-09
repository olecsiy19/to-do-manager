# To-Do Manager

Personal full-stack to-do app. Local run only. Multi-user, Google and GitHub sign-in.

## Setup

```sh
npm install
cp .env.example .env   # fill in values (never commit .env)
```

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Starts the server (port 3000) and the client (port 5173) |
| `npm test` | Runs Vitest in every workspace |
| `npm run seed` | Seeds sample data (see Seeding below) |
| `npm run lint` | Type-checks every workspace |

Open http://localhost:5173. The Vite dev server proxies `/api`, `/auth` and `/ws` to `localhost:3000`.

## Seeding

`npm run seed` fills the database with sample lists (`Work`, `Personal`, `Learning`) and tasks. It is idempotent: each run deletes only the target user's lists with those exact names (their tasks go with them, via cascade) and recreates them. Other lists of that user are kept.

- **Demo user:** `npm run seed` seeds the demo user (`github` / `demo`), creating it if needed.
- **Real user:** `npm run seed -- --provider github --id 19575226` (or `--provider google`). `--id` is the provider's user id. The user must have logged in once via the app; the seed never creates real users. If the user is not found, it prints `User not found. Log in once via the app, then re-run` and exits with code 1.

The database is `server/data/app.db` by default; set `DB_PATH` to use another file.

## Layout

- `server/`: Fastify API, WebSocket, SQLite (`server/schema.sql`)
- `client/`: React + Vite frontend
- `CLAUDE.md`, `DESIGN.md`, `PLAN.md`: project rules, design tokens, task plan

## WebSocket (`/ws`)

Connect with the session cookie. The Origin must be `APP_URL` (or absent); otherwise the upgrade gets 403, and a missing session gets 401. Frames are JSON, at most 4 KB.

On connect the server sends `connected`, then a `notifications` batch. Every `NOTIFY_INTERVAL_SECONDS` (default 60) it sends another batch, but only when that batch is non-empty. Each batch lists items with ids of the form `<type>:<taskId>:<dueDate>` (for example `overdue:12:2026-12-01`).

### Client -> server

| Message | Meaning |
|---|---|
| `{"type":"subscribe","types":["overdue","due_soon"],"intervalSec":30}` | Sets this connection's notification types and interval. Both fields are optional, but at least one is required. `types` is a list of `overdue` / `due_soon` (duplicates are removed; `[]` mutes everything). `intervalSec` is an integer from 5 to 3600. An omitted field keeps its current value. |
| `{"type":"ack","ids":["overdue:12:2026-12-01"]}` | Acknowledges 1 to 100 ids. Each id must match `overdue\|due_soon:<taskId>:<YYYY-MM-DD>`. Acked ids are left out of later batches. |

### Server -> client

- `{"type":"subscribed","types":[...],"intervalSec":N}`: the effective settings, sent before the batch that follows.
- `{"type":"acked","ids":[...]}`: the ids that were received. Unknown ids are accepted and ignored, and ack is idempotent.
- `{"type":"error","code":"validation_error","message":"...","field":"types"|"intervalSec"|"ids"|"message"}`: a known message type with invalid fields. `field` is `message` when the whole message is wrong (for example, `subscribe` with neither field).
- `{"type":"error","code":"bad_message","message":"..."}`: invalid JSON, a non-object JSON value, or an unknown `type`.

An error never closes the connection. Only a frame over 4 KB closes it.

### Behavior

- **Preferences are per connection.** Two tabs of one user can have different types and intervals. Nothing is saved to the database.
- **Acks are per connection and in memory.** A reconnect starts with an empty acked set, so every current notification comes back once.
- **Changing a due date creates a new id,** which is not acked, so the task notifies again.
- **Pruning.** On every tick, acked ids that are no longer in the full notification set are dropped. "Full" means the enabled types, before the acked filter. Muting a type therefore forgets acks for that type, and unmuting notifies those items again.
- **Cap.** At most 1000 acked ids are kept per connection. When the cap is exceeded, the oldest are dropped.
- **Timers.** Each connection has one timer. `subscribe` restarts it with the new interval, and closing the socket clears it.
- **Batch limit.** Each batch has at most 100 items (`MAX_NOTIFICATIONS`), in the order: overdue (oldest first), then due soon.

## Sections to fill in later

- Environment variables and OAuth setup (task 5.1)
- API endpoint table (task 5.2)
- Notification rules write-up (task 5.1)
- List deletion policy: deleting a list cascade-deletes its tasks
