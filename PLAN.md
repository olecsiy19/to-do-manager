# PLAN.md: Personal To-Do Manager

Local-run full-stack MVP. Model: Haiku 5.5.

**Task size:** S = small, M = medium, L = large (use Plan Mode first).

## Working rules

1. One session = one task. When done: commit, tick the box in this file, `/clear`.
2. Starting prompt: `Read CLAUDE.md. Task: <ID and name>. Definition of done: <from this file>. Do not touch other modules.`
3. For L tasks, start in Plan Mode, then write code.
4. Write tests together with each feature, not at the end.
5. Do not paste code into prompts; let Claude read the files itself.
6. If Haiku loops on a bug for more than 3-4 iterations: `/clear` and restate the problem together with the error log.
7. UI tasks: read `DESIGN.md` first and open `/_styleguide` as the reference.

## Fixed stack

| Layer | Choice |
|---|---|
| Backend | Node 20+, TypeScript, Fastify, `@fastify/websocket`, `@fastify/cookie`, `better-sqlite3` (raw SQL), zod |
| Database | SQLite, `server/schema.sql`, no ORM |
| Frontend | React, Vite, TypeScript, Tailwind, TanStack Query, React Router |
| UI | shadcn/ui, lucide-react, sonner |
| Tests | Vitest (server and client) |
| Structure | npm workspaces: `/server`, `/client` |

**Key decisions**
- Sessions: httpOnly cookie, session id stored in SQLite. Vite proxies `/api`, `/auth`, `/ws` to `localhost:3000`, so the browser sees a single origin.
- OAuth redirect URIs: `http://localhost:5173/auth/google/callback` and `http://localhost:5173/auth/github/callback`.
- List deletion: cascade delete of all its tasks (document in README).
- Dates: `due_date` is `YYYY-MM-DD`, "today" is UTC, the clock is injected (`server/src/clock.ts`).
- WebSocket: cookie and `Origin` check on upgrade. Default check interval is 60 s. Client→server: `subscribe`, `ack`. Server→client: `notifications` (types `overdue`, `due_soon`; due soon = 0-3 days inclusive, status not Done).
- API errors: `{ error: { code, message, fields? } }`. Another user's resource returns 404.
- No deployment, local run only.

## Preparation (before starting, no Claude needed)

- [x] Create an OAuth app in Google Cloud Console (consent screen, add yourself as a test user, redirect URI above)
- [x] Create an OAuth App on GitHub (callback above)
- [x] Put client id/secret into a local `.env` (do not commit it)
- [x] Create an empty GitLab repository

---

## Stage 0. Foundation

- [x] **0.1 (S) Repo skeleton**
    - Workspaces, root scripts `dev`, `test`, `seed`, `lint`
    - Vite proxy (`/api`, `/auth`, `/ws` with `ws: true`)
    - `.env.example`: `GOOGLE_CLIENT_ID/SECRET`, `GITHUB_CLIENT_ID/SECRET`, `APP_URL`, `PORT`, `DB_PATH`, `SESSION_SECRET`
    - `.gitignore`, `server/src/clock.ts`, README skeleton
    - **Done when:** `npm run dev` starts the server (`GET /api/health`) and the client, and a client request goes through the proxy.

- [x] **0.2 (M) Database and seed**
    - `schema.sql`: `users` (UNIQUE provider + provider_user_id), `sessions`, `lists`, `tasks` (`ON DELETE CASCADE`, `PRAGMA foreign_keys=ON`), indexes on `user_id`, `list_id`, `due_date`
    - `seed.ts`: demo user, 3 lists, ~15 tasks (overdue, today, +2 days, +5 days, Done)
    - **Done when:** running `npm run seed` twice does not duplicate data.

- [x] **0.3 (M) Design system**
    - `shadcn init`, components: button, input, textarea, select, dialog, sheet, dropdown-menu, badge, skeleton, sonner, tooltip, label
    - `DESIGN.md`, theme in `index.css`, `/_styleguide` page with hover/focus states and status/priority badges
    - **Done when:** the styleguide looks consistent; it is the reference for all UI tasks.

- [x] **0.4 (S) CLAUDE.md**
    - Stack, structure, commands, rules (auth, dates, errors, WS, UI), reference to `DESIGN.md`
    - **Done when:** a fresh Haiku session that reads CLAUDE.md asks no questions about the stack.

## Stage 1. Authentication

- [x] **1.1 (M) Sessions and profile**
    - Session creation/validation, `requireAuth` middleware, `GET /api/me`, `POST /api/logout`
    - Profile upsert: provider, provider_user_id, email, display_name, avatar_url
    - **Done when:** with a valid cookie `/api/me` returns the profile; after logout it returns 401.

- [ ] **1.2 (M) Google OAuth (OIDC)**
    - `/auth/google`, `/auth/google/callback`, `state` stored in a cookie, code exchange, profile fetch
    - **Done when:** a real Google login creates a user and a session and redirects to `/`.

- [ ] **1.3 (M) GitHub OAuth**
    - `/auth/github`, `/auth/github/callback`, `state`; if the email is private, call `/user/emails`
    - **Done when:** a real GitHub login works and logging in again does not duplicate the user.

- [ ] **1.4 (M) Mock provider and tests**
    - Provider URLs come from env; tests plug in a mock provider
    - Tests for the SSO success path (Google and GitHub); an invalid `state` is rejected
    - **Done when:** `npm test -w server` is green.

## Stage 2. Lists and Tasks API

- [ ] **2.1 (M) Lists CRUD**
    - `GET/POST /api/lists`, `PATCH/DELETE /api/lists/:id`, filtered by `user_id`, cascade delete
    - **Done when:** another user's list returns 404 and deleting a list deletes its tasks.

- [ ] **2.2 (M) Tasks CRUD**
    - Fields: title, description, status (todo / in_progress / done), due_date, priority (low / medium / high)
    - Create in a chosen list, edit any field, delete, quick status change
    - zod validation, 400 errors with `fields`
    - **Done when:** invalid input returns a clear error.

- [ ] **2.3 (M) Search and filters**
    - Query params: `q` (title + description), `status`, `priority`, `due` = overdue | today | next7 | all
    - **Done when:** filter combinations work, verified by tests with a fixed clock.

- [ ] **2.4 (M) Authorization tests**
    - Create a list and a task; user B cannot see or modify user A's data on any endpoint
    - **Done when:** tests are green.

## Stage 3. WebSocket

- [ ] **3.1 (M) Authenticated WS endpoint**
    - `/ws`, cookie and `Origin` check on upgrade, unauthenticated connections rejected
    - **Done when:** a connection without a valid session is closed.

- [ ] **3.2 (L) Notification service** *(Plan Mode)*
    - Overdue (not Done, due < today) and due soon (not Done, due within 0-3 days inclusive)
    - Initial batch on connect, periodic check (60 s), timer cleanup on disconnect, injected clock
    - **Done when:** a connected client receives a batch immediately and again after the interval.

- [ ] **3.3 (M) Client→server messages**
    - `subscribe` (`{type:"subscribe", types:[...], intervalSec}`) and `ack` (`{type:"ack", ids:[...]}`)
    - The server really changes behavior: disabled types are not sent, acknowledged notifications are not repeated
    - **Done when:** message formats are final and ready for the README.

- [ ] **3.4 (M) WS tests**
    - In-memory WS client and fake clock: overdue, due soon, subscribe, ack, rejection of unauthenticated clients
    - **Done when:** tests are green.

## Stage 4. Frontend

- [ ] **4.1 (M) Foundation and login**
    - API client, TanStack Query, login screen ("Continue with Google" / "Continue with GitHub"), protected routes, login persists across refresh, logout
    - **Done when:** the user stays logged in after a page refresh.

- [ ] **4.2 (M) Layout and lists**
    - Sidebar with lists (create, rename, delete with confirmation); below 768px the sidebar becomes a Sheet
    - **Done when:** responsive behavior is checked manually.

- [ ] **4.3 (M) Task list**
    - Quick status change, skeleton loading state, empty state for a list with no tasks
    - **Done when:** status changes without a page reload.

- [ ] **4.4 (M) Task form**
    - Create/edit dialog, client-side validation (title required, date format), delete
    - **Done when:** validation errors appear next to the fields.

- [ ] **4.5 (S) Search and filters**
    - Search input, status/priority/due filters, "no results" empty state
    - **Done when:** filters combine correctly.

- [ ] **4.6 (M) WS client and notifications**
    - Connect after login, notification panel + toast, send `subscribe` and `ack`, reconnect
    - **Done when:** overdue and due-soon notifications show in the UI and ack removes them.

- [ ] **4.7 (S) Polish**
    - Hover/focus, spacing, typography per `DESIGN.md`
    - **Done when:** no arbitrary colors or inline styles remain.

## Stage 5. Wrap-up

- [ ] **5.1 (M) README**
    - Run instructions for backend and frontend, env variables, Google OAuth setup, GitHub OAuth setup
    - WS message formats, notification rules, check interval
    - List deletion policy (cascade), test command, seed
    - **Done when:** another developer can run the app without guessing.

- [ ] **5.2 (S) API description**
    - Endpoint table in the README (method, path, params, responses)

- [ ] **5.3 (S) Docker** *(optional, cut this first if time is short)*
    - Dockerfile/docker-compose, or a README note that it was skipped

- [ ] **5.4 (S) Final pass**
    - Walk through the acceptance checklist below, fix what you find, push to GitLab

## Acceptance checklist

- [ ] A new user can log in with Google
- [ ] A new user can log in with GitHub
- [ ] Lists and tasks can be created; search and filters work
- [ ] Data is private per user; cross-account access is impossible
- [ ] While connected, the app receives real-time overdue and due-soon notifications
- [ ] At least one client→server WS message changes server behavior (subscribe/ack)
- [ ] `npm test` passes locally
- [ ] README is enough to run the app without guessing

## If time is short

Cut 5.3 (Docker) and 4.7 (polish) first. Never cut tests or the README; both are required deliverables.
