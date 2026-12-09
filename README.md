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
| `npm run seed` | Seeds demo data (not implemented yet) |
| `npm run lint` | Type-checks every workspace |

Open http://localhost:5173. The Vite dev server proxies `/api`, `/auth` and `/ws` to `localhost:3000`.

## Layout

- `server/`: Fastify API, WebSocket, SQLite (`server/schema.sql`)
- `client/`: React + Vite frontend
- `CLAUDE.md`, `DESIGN.md`, `PLAN.md`: project rules, design tokens, task plan

## Sections to fill in later

- Environment variables and OAuth setup (task 5.1)
- API endpoint table (task 5.2)
- WebSocket message formats and notification rules (task 5.1)
- List deletion policy: deleting a list cascade-deletes its tasks
