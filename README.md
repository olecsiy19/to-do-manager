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

## Sections to fill in later

- Environment variables and OAuth setup (task 5.1)
- API endpoint table (task 5.2)
- WebSocket message formats and notification rules (task 5.1)
- List deletion policy: deleting a list cascade-deletes its tasks
