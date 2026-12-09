# Personal To-Do Manager

Full-stack MVP. Local run only. Multi-user, SSO (Google + GitHub), no sharing.

## Stack (do not change, do not add dependencies without asking)
- server/: Node 20, TypeScript, Fastify, @fastify/websocket, @fastify/cookie,
  better-sqlite3 (raw SQL, no ORM), zod, Vitest
- client/: React, Vite, TypeScript, Tailwind, shadcn/ui, lucide-react, sonner,
  TanStack Query, React Router

## Structure
- server/src/{routes,services,db,ws,auth}/, server/schema.sql, server/seed.ts
- client/src/{pages,components,components/ui,api,hooks}/

## Design
For UI tasks read DESIGN.md first

## Commands
- npm run dev | npm test | npm run seed | npm run lint

## Rules
- Auth: httpOnly cookie session (id in SQLite). Vite proxies /api /auth /ws to :3000.
- Every list/task query MUST filter by session user_id. Foreign resource => 404.
- Deleting a list cascade-deletes its tasks (document in README).
- Dates: due_date is "YYYY-MM-DD", "today" is UTC. Never call Date.now()/new Date()
  directly in business logic; use the injected clock (server/src/clock.ts).
- Validate all input with zod; errors: { error: { code, message, fields? } }.
- WebSocket: cookie auth + Origin check on upgrade. Client messages: subscribe, ack.
  Server messages: notifications (types: overdue, due_soon).
- UI: only components from components/ui and tokens from DESIGN.md.
  No arbitrary colors, no inline style={{}}, no new UI libraries.
- Write tests together with each feature. Keep changes scoped to the task.
- Work on one task per session; do not refactor unrelated files.
- Never read package-lock.json, node_modules, dist, or *.db files.
- Run commands with quiet output (npm install --silent, pipe long logs through `tail -30`).
