# To-Do Manager

A personal to-do app for running locally. It is a full-stack MVP: a Fastify API with SQLite on the server, and a React client built with Vite. Users sign in with Google or GitHub. Each user sees only their own lists and tasks, and gets real-time due-date notifications over a WebSocket.

## Table of contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Quick start](#quick-start)
- [Environment variables](#environment-variables)
- [Configure Google OAuth credentials](#configure-google-oauth-credentials)
- [Configure GitHub OAuth credentials](#configure-github-oauth-credentials)
- [Authentication and security](#authentication-and-security)
- [List deletion and dates](#list-deletion-and-dates)
- [Search and filters](#search-and-filters)
- [Real-time notifications](#real-time-notifications)
- [WebSocket protocol](#websocket-protocol)
- [API reference](#api-reference)
- [Sample data](#sample-data)
- [Tests](#tests)
- [Containerization](#containerization)
- [Limitations](#limitations)

## Features

- Multi-user. Each person signs in with their own account.
- Sign-in with Google or GitHub only (SSO). There are no passwords.
- Lists, with tasks inside them.
- Tasks with a status (`todo`, `in_progress`, `done`), a priority (`low`, `medium`, `high`), an optional due date, a title and a description.
- Search by text and filters by status, priority and due date. Filters are kept in the URL.
- Real-time notifications over a WebSocket for overdue and soon-due tasks.
- Private data per user. The API never returns another user's data.
- No sharing of any kind: lists and tasks cannot be shared between users.

## Tech stack

| Area | Technology |
|---|---|
| Runtime | Node.js 20.12 or newer (the server uses `process.loadEnvFile`) |
| Language | TypeScript (server and client) |
| Server | Fastify, `@fastify/websocket`, `@fastify/cookie` |
| Database | SQLite via `better-sqlite3`, raw SQL, schema in `server/schema.sql` |
| Validation | zod |
| Client | React, React Router, TanStack Query |
| Client build | Vite |
| Styling and UI | Tailwind CSS, shadcn/ui (on Base UI), lucide-react, sonner |
| Tests | Vitest (server and client), jsdom for client tests |

## Project structure

```text
to-do-manager/
├── .env.example          # template for the environment variables (copy to .env)
├── CLAUDE.md             # project rules for AI-assisted work
├── DESIGN.md             # UI design tokens and rules
├── PLAN.md               # task plan and milestones
├── package.json         # npm workspaces (server, client) and root scripts
├── server/
│   ├── schema.sql        # SQLite schema (applied on every start, idempotent)
│   ├── seed.ts           # sample data script (npm run seed)
│   └── src/
│       ├── index.ts      # entry point: loads .env, opens the DB, starts listening
│       ├── app.ts        # builds the Fastify app (routes, plugins)
│       ├── config.ts     # reads OAuth and app settings from the environment
│       ├── clock.ts      # the only place that reads the wall clock
│       ├── auth/         # OAuth (Google, GitHub), sessions, users, auth guard
│       ├── routes/       # REST routes: auth, lists, tasks
│       ├── services/     # task query builder, notification rules, date helpers
│       ├── ws/           # WebSocket route, hub, notifier, message validation
│       ├── db/           # DB opening, seed logic
│       ├── http/         # shared error and parameter helpers
│       └── test/         # test harness, mock OAuth provider, WebSocket test client
└── client/
    ├── vite.config.ts    # dev server on :5173, proxies /api, /auth, /ws to :3000
    └── src/
        ├── pages/        # login, app shell, list page
        ├── components/   # UI components; components/ui holds shadcn/ui parts
        ├── api/          # fetch wrappers for the REST API
        ├── hooks/        # TanStack Query hooks
        └── lib/          # filters, dates, WebSocket client, notification state
```

## Quick start

### Prerequisites

- Node.js 20.12 or newer, and npm (the repo uses npm workspaces).
- At least one OAuth app: a Google one, a GitHub one, or both. Without one, sign-in returns 503 and you cannot use the app. See [Configure Google OAuth credentials](#configure-google-oauth-credentials) and [Configure GitHub OAuth credentials](#configure-github-oauth-credentials).

### Run the app

```sh
npm install
cp .env.example .env
openssl rand -hex 32    # paste the output into SESSION_SECRET in .env
# Fill in the OAuth values in .env (see the sections below), then:
npm run dev
```

Open http://localhost:5173 and sign in.

`npm run dev` starts the backend on http://localhost:3000 and the Vite client on http://localhost:5173. Stop both with Ctrl+C.

### How the dev server connects

The Vite dev server (`client/vite.config.ts`) forwards `/api`, `/auth` and `/ws` to the backend on `http://localhost:3000`. The browser only talks to `http://localhost:5173`, so the session cookie is same-origin and the OAuth callbacks come back to the same origin. That is why the OAuth redirect URIs below use port 5173. Free port 5173 before you start, because the OAuth apps are registered for it.

### Run the parts separately

```sh
npm run dev -w server    # backend with file watching (tsx watch), port 3000
npm run dev -w client    # Vite client, port 5173
npm start -w server      # backend without file watching
npm run build -w client  # type-check and production build of the client
```

The backend reads `.env` once at startup. After you change `.env`, restart the backend.

### Other root commands

```sh
npm test            # Vitest in every workspace
npm run lint        # tsc --noEmit in every workspace
npm run seed        # sample data (see Sample data)
```

## Environment variables

The server reads these from `.env` in the repository root, through `process.loadEnvFile`. A variable already set in the shell takes precedence over `.env`. The list below matches `.env.example` and `server/src/config.ts`.

| Name | Required | Default | Description |
|---|---|---|---|
| `GOOGLE_CLIENT_ID` | No | none | Google OAuth client id. Google sign-in is disabled while this or the secret is empty. |
| `GOOGLE_CLIENT_SECRET` | No | none | Google OAuth client secret. |
| `GITHUB_CLIENT_ID` | No | none | GitHub OAuth client id. GitHub sign-in is disabled while this or the secret is empty. |
| `GITHUB_CLIENT_SECRET` | No | none | GitHub OAuth client secret. |
| `APP_URL` | No | `http://localhost:5173` | Public origin of the frontend. Used as the base for the OAuth redirect URIs and the post-login redirect. Its origin is the allowed WebSocket `Origin` (a request with no `Origin` header is also accepted). |
| `PORT` | No | `3000` | Port for the backend. The backend listens on `127.0.0.1`. |
| `DB_PATH` | No | `./data/app.db` | SQLite file. A relative path is resolved from the directory the process runs in (see [Limitations](#limitations)). The directory is created if missing. |
| `SESSION_SECRET` | Yes | none | Secret used to sign the session and OAuth state cookies. The server refuses to start without it. Generate with `openssl rand -hex 32`. |
| `NOTIFY_INTERVAL_SECONDS` | No | `15` | How often each WebSocket connection re-checks due dates, in seconds. An empty, non-numeric or non-positive value falls back to 15. |

Optional provider URL overrides. They are not in `.env.example`. They default to the real provider endpoints and exist so tests can point at a local mock:

| Name | Default |
|---|---|
| `GOOGLE_AUTH_URL` | `https://accounts.google.com/o/oauth2/v2/auth` |
| `GOOGLE_TOKEN_URL` | `https://oauth2.googleapis.com/token` |
| `GOOGLE_USERINFO_URL` | `https://openidconnect.googleapis.com/v1/userinfo` |
| `GITHUB_AUTH_URL` | `https://github.com/login/oauth/authorize` |
| `GITHUB_TOKEN_URL` | `https://github.com/login/oauth/access_token` |
| `GITHUB_API_URL` | `https://api.github.com` |

### When a provider is not configured

If a provider's client id or secret is empty, its routes answer `503` with `{"error":{"code":"service_unavailable","message":"Google sign-in is not configured"}}` (or the GitHub equivalent). The rest of the app still starts. The OAuth callback routes answer the same way.

### Example `.env` (placeholders)

```sh
GOOGLE_CLIENT_ID=<google-client-id>
GOOGLE_CLIENT_SECRET=<google-client-secret>
GITHUB_CLIENT_ID=<github-client-id>
GITHUB_CLIENT_SECRET=<github-client-secret>
APP_URL=http://localhost:5173
PORT=3000
DB_PATH=./data/app.db
SESSION_SECRET=<output of openssl rand -hex 32>
NOTIFY_INTERVAL_SECONDS=15
```

## Configure Google OAuth credentials

These steps use the Google Cloud Console.

1. Create a project, or select an existing one, in the Google Cloud Console.
2. Open **Google Auth Platform** and configure the consent screen:
   - **Audience:** set it to **External**. Do not use Internal, or login fails with `403 org_internal`.
   - **Publishing status:** leave it as **Testing**.
3. Under **Test users**, add the Google account you will sign in with. You can add up to 100 accounts. Add the reviewer's account too, if there is one. Only listed test users can sign in while the app is in Testing.
4. Go to **Credentials**, then **Create credentials**, then **OAuth client ID**.
5. Set **Application type** to **Web application**.
6. Under **Authorized redirect URIs**, add exactly this value (no trailing slash):

   ```text
   http://localhost:5173/auth/google/callback
   ```

   Do not put it in **Authorized JavaScript origins**.
7. The app requests the scopes `openid`, `email` and `profile`, which are basic profile scopes.
8. Create the client. Copy the client id and client secret into `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
9. Restart the backend (`npm run dev` again).

### Google troubleshooting

- **`redirect_uri_mismatch`**: the server sends `${APP_URL}/auth/google/callback`. Check that `APP_URL` is `http://localhost:5173`, and that this exact URI is in **Authorized redirect URIs**, not in the JavaScript origins list. If you change `APP_URL`, change the Google URI too.
- **`403 org_internal`**: the audience is Internal. Change it to External.
- **Access blocked for users who are not on the test list**: the account is not in **Test users**. Add it. The app then returns you to `/login?error=oauth_denied`.

## Configure GitHub OAuth credentials

1. On GitHub, go to **Settings**, then **Developer settings**, then **OAuth Apps**, then **New OAuth App**.
2. Fill in the form:
   - **Homepage URL:** `http://localhost:5173`
   - **Authorization callback URL:** `http://localhost:5173/auth/github/callback`
3. Register the application.
4. Copy the **Client ID** into `.env` as `GITHUB_CLIENT_ID`.
5. Click **Generate a new client secret** and copy it into `.env` as `GITHUB_CLIENT_SECRET`. GitHub shows the secret only once.
6. Restart the backend.

The app requests the scopes `read:user` and `user:email`.

### Email handling

The app reads the email from `GET /user`. If that field is empty (the user keeps the email private), it reads `GET /user/emails` and uses the address marked as primary and verified. If neither gives an address, the email is stored as `null`, and login still works.

## Authentication and security

- **SSO only.** There are no passwords. Users sign in with Google or GitHub.
- **Authorization code flow.** The server creates a random `state` (32 bytes, hex) for each sign-in. It stores the state in the `oauth_state` cookie: signed, `httpOnly`, `SameSite=Lax`, path `/auth`, valid for 10 minutes. The callback reads and clears that cookie on every request, and compares the state with `crypto.timingSafeEqual`.
- **Session cookie.** After a successful sign-in the server sets the `sid` cookie. It is signed with `SESSION_SECRET`, `httpOnly`, `SameSite=Lax`, path `/`, and lasts 7 days. The `Secure` flag is set only when `NODE_ENV=production`.
- **Sessions are stored in SQLite** (the `sessions` table), so login survives a page refresh and a server restart. The expiry is set at sign-in and is not extended on use. An expired session is deleted when it is next checked.
- **Logout.** `POST /api/logout` deletes the session row and clears the cookie. It always returns `204`.
- **Users are identified by provider and provider user id.** A user is unique on `(provider, provider_user_id)`. Signing in with Google and with GitHub creates two separate accounts, even when the email is the same. This is deliberate: accounts are never merged by email.
- **Stored profile fields:** `provider`, `provider_user_id`, `email` (nullable), `display_name`, `avatar_url`, and `created_at`. On each sign-in the email, display name and avatar are refreshed.
- **Ownership checks.** Every list and task query filters by the signed-in user's id, and the user id comes only from the session, never from the request body. Another user's resource returns `404 not_found`, never `403`, so the API does not reveal that the resource exists.
- **WebSocket upgrades** require a valid session. The `Origin` header must equal the origin of `APP_URL`, or be absent. Requests with a wrong `Origin` are rejected with `403`, and requests without a session with `401`, both before the upgrade.
- **Login errors** redirect to `/login?error=<code>`. The codes are `oauth_denied` (the provider returned an error or no code), `invalid_state` (missing or mismatched state), and `oauth_failed` (the token or profile exchange failed). Error details are logged on the server without tokens or secrets.

## List deletion and dates

- **Deleting a list deletes all its tasks.** The `tasks.list_id` foreign key is `ON DELETE CASCADE`. The delete confirmation dialog shows how many tasks will be deleted (for example, "This will also permanently delete 3 tasks in this list."), or "This list is empty." when there are none.
- **Due dates** are stored as `YYYY-MM-DD` text. A due date must be a real calendar date (`2026-02-29` is rejected in a non-leap year).
- **"Today" is computed in UTC** from the injected clock (`server/src/clock.ts`). Business logic never calls `Date.now()` or `new Date()` directly.

## Search and filters

Both task-list endpoints take the same query parameters:

| Parameter | Values | Default | Meaning |
|---|---|---|---|
| `q` | text | none | Trimmed. Case-insensitive substring match in `title` or `description`. Works for Latin and Cyrillic text. An empty value after trimming is ignored. |
| `status` | `todo`, `in_progress`, `done` | none | Exact match. |
| `priority` | `low`, `medium`, `high` | none | Exact match. |
| `due` | `all`, `overdue`, `today`, `next7` | `all` | Due-date filter. See below. |
| `listId` | positive integer | none | Only on `GET /api/tasks`. Narrows to one of the user's lists. Returns `404` for a list the user does not own. |

Due-date filters, with "today" in UTC:

- `all`: no due-date filter.
- `overdue`: `due_date < today` and `status != done`.
- `today`: `due_date = today`. Includes tasks that are done.
- `next7`: `today <= due_date <= today + 7`, both ends inclusive. Includes tasks that are done.

Tasks with no due date match only `all`. Results are sorted by due date ascending, with undated tasks last; ties are sorted by id.

Unknown query parameters return `400 validation_error`.

On the list page (`/lists/:listId`), the filters are stored in the URL, for example `/lists/3?q=report&status=todo&due=overdue`. The app writes only non-default values, so `all` and an empty search are left out. Reloading or sharing the URL in the same account restores the same view.

## Real-time notifications

Each open WebSocket connection gets its own notifier. The rules are the same for every connection.

| Type | Matches a task when |
|---|---|
| `overdue` | `status != done` and `due_date < today` |
| `due_soon` | `status != done` and `today <= due_date <= today + 3` (both ends inclusive) |

- **On connect**, the server sends the initial batch right after `connected`. The initial batch is sent even when it is empty.
- **Periodic checks** run every `NOTIFY_INTERVAL_SECONDS` (default 15) while the connection is open. A periodic batch is sent only when it is non-empty.
- **Each batch is the full current set** of notifications for the connection, not a diff. The client deduplicates by `id`.
- **Limit:** at most 100 items per batch. Overdue items come first (oldest due date first), then due-soon items (soonest first), with ties by task id.
- **Id format:** `<type>:<taskId>:<dueDate>`, for example `overdue:12:2026-12-08`. The id changes when the type or the due date changes.
- **Acks are stored in the database** (table `notification_acks`, keyed by user, task, type and due date). An acked notification does not come back after a refresh or a reconnect. It comes back if the task's due date changes, or if its type changes (for example, a due-soon item becomes overdue the day after its due date).
- **A new ack replaces the older acks of the same task** (rows with another type or due date).
- **Preferences are per connection.** `subscribe` changes the types and interval of that connection only and is not saved.

## WebSocket protocol

### Connecting

- Endpoint: `GET /ws`, same origin as the app. In development it is `ws://localhost:5173/ws`, through the Vite proxy.
- The browser sends the `sid` cookie automatically. Requests with an `Origin` that differs from the origin of `APP_URL` are rejected with `403 forbidden_origin`. Requests without a valid session are rejected with `401 unauthorized`. Both rejections are plain HTTP responses sent before the upgrade, so no socket is opened.
- Frames are JSON text, at most 4 KB. A larger frame closes the connection.

Errors in a frame never close the connection, except the 4 KB limit.

### Server to client

**`connected`**: sent once, right after the upgrade.

```json
{"type":"connected","user":{"id":1}}
```

**`notifications`**: the initial batch, a periodic batch (only when non-empty), or a batch after `subscribe`.

```json
{
  "type": "notifications",
  "sentAt": "2026-12-10T09:00:00.000Z",
  "items": [
    {
      "id": "overdue:3:2026-12-08",
      "type": "overdue",
      "taskId": 3,
      "listId": 1,
      "listName": "Work",
      "title": "Send Q4 status report",
      "dueDate": "2026-12-08",
      "daysUntilDue": -2
    }
  ]
}
```

Item fields: `id`, `type` (`overdue` or `due_soon`), `taskId`, `listId`, `listName`, `title`, `dueDate` (`YYYY-MM-DD`), and `daysUntilDue` (negative when overdue, `0` when due today, up to `3` for due-soon items).

**`subscribed`**: the effective settings after a `subscribe`. It is sent before the batch that follows.

```json
{"type":"subscribed","types":["overdue","due_soon"],"intervalSec":30}
```

**`acked`**: sent after every valid `ack`. It echoes the ids that were received. An id that matches no current notification is accepted and ignored. No batch follows an ack.

```json
{"type":"acked","ids":["overdue:3:2026-12-08"]}
```

**`error`** with `code: "validation_error"`: a known message type with invalid fields. `field` names the problem: `types`, `intervalSec`, `ids`, or `message` (the whole message is wrong, for example `subscribe` with neither field).

```json
{"type":"error","code":"validation_error","message":"Provide at least one of types or intervalSec","field":"message"}
```

**`error`** with `code: "bad_message"`: the frame is not valid JSON, is not a JSON object, or has an unknown `type`. There is no `field`.

```json
{"type":"error","code":"bad_message","message":"Unknown message type"}
```

### Client to server

**`subscribe`**: changes this connection's notification types and interval, then the server sends `subscribed` and an immediate `notifications` batch.

```json
{"type":"subscribe","types":["overdue","due_soon"],"intervalSec":30}
```

- `types` (optional): an array of `"overdue"` and `"due_soon"`. Duplicates are removed. An empty array (`[]`) turns notifications off for this connection.
- `intervalSec` (optional): an integer from `5` to `3600`. It restarts this connection's timer.
- At least one of the two fields is required. An omitted field keeps its current value.
- Invalid values return `validation_error` with `field` set to `types` or `intervalSec`.

**`ack`**: marks notifications as read. The server stores them, so they stay hidden after a refresh or reconnect (see [Real-time notifications](#real-time-notifications)).

```json
{"type":"ack","ids":["overdue:3:2026-12-08"]}
```

- `ids`: an array of 1 to 100 strings. Each must match `overdue:<taskId>:<YYYY-MM-DD>` or `due_soon:<taskId>:<YYYY-MM-DD>`. The pattern is `^(overdue|due_soon):\d+:\d{4}-\d{2}-\d{2}$`. Anything else returns `validation_error` with `field` set to `ids` and the message `Must look like overdue:<taskId>:<YYYY-MM-DD>`.
- The shape check does not check the date itself. A well-formed id that does not match the current type and due date of a task of the user is accepted, echoed in `acked`, and ignored.
- Ids of other users' tasks are ignored in the same way.

### Sample session

The ids and timestamps below are examples.

```text
client  connects to /ws with a valid sid cookie
server  {"type":"connected","user":{"id":1}}
server  {"type":"notifications","sentAt":"2026-12-10T09:00:00.000Z","items":[
          {"id":"overdue:3:2026-12-08","type":"overdue","taskId":3,"listId":1,"listName":"Work","title":"Send Q4 status report","dueDate":"2026-12-08","daysUntilDue":-2},
          {"id":"due_soon:5:2026-12-11","type":"due_soon","taskId":5,"listId":1,"listName":"Work","title":"Review PR #42","dueDate":"2026-12-11","daysUntilDue":1}]}
client  {"type":"ack","ids":["overdue:3:2026-12-08"]}
server  {"type":"acked","ids":["overdue:3:2026-12-08"]}
client  {"type":"subscribe","intervalSec":30}
server  {"type":"subscribed","types":["overdue","due_soon"],"intervalSec":30}
server  {"type":"notifications","sentAt":"2026-12-10T09:00:01.000Z","items":[
          {"id":"due_soon:5:2026-12-11","type":"due_soon","taskId":5,"listId":1,"listName":"Work","title":"Review PR #42","dueDate":"2026-12-11","daysUntilDue":1}]}
client  {"type":"subscribe"}
server  {"type":"error","code":"validation_error","message":"Provide at least one of types or intervalSec","field":"message"}
client  not json
server  {"type":"error","code":"bad_message","message":"Message is not valid JSON"}
```

After the ack, the overdue item does not appear again, even after a reconnect, unless its due date changes.

### Try it in the browser console

Sign in, open http://localhost:5173, open the developer console, and run:

```js
const ws = new WebSocket(location.origin.replace(/^http/, "ws") + "/ws");
ws.onmessage = (e) => console.log("<-", e.data);
ws.onopen = () =>
  ws.send(JSON.stringify({ type: "subscribe", types: ["overdue", "due_soon"], intervalSec: 5 }));
// When a notifications batch lists an id, acknowledge it:
// ws.send(JSON.stringify({ type: "ack", ids: ["overdue:3:2026-12-08"] }));
```

The browser sends the session cookie with the WebSocket. The `intervalSec: 5` setting makes the client log a batch every 5 seconds while there are notifications.

## API reference

Base path `/api` for everything except the OAuth routes and `/ws`. Request and response bodies are JSON.

### Endpoints

| Method | Path | Body or query | Success | Errors |
|---|---|---|---|---|
| GET | `/api/health` | none | `200` `{"status":"ok"}` | none |
| GET | `/api/me` | none | `200` `{id, provider, email, displayName, avatarUrl}` | `401` |
| POST | `/api/logout` | none | `204` | none (always `204`) |
| GET | `/api/lists` | none | `200` array of lists | `401` |
| POST | `/api/lists` | body `{name}` (1 to 100 characters, trimmed) | `201` list with `taskCount: 0` | `400`, `401` |
| PATCH | `/api/lists/:id` | body `{name}` (1 to 100 characters, trimmed) | `200` list | `400`, `401`, `404` |
| DELETE | `/api/lists/:id` | none. Deletes the list and its tasks. | `204` | `400`, `401`, `404` |
| GET | `/api/lists/:listId/tasks` | query `q`, `status`, `priority`, `due` | `200` array of tasks | `400`, `401`, `404` |
| POST | `/api/lists/:listId/tasks` | body: task fields (see below) | `201` task | `400`, `401`, `404` |
| GET | `/api/tasks` | query `q`, `status`, `priority`, `due`, `listId` | `200` array of tasks | `400`, `401`, `404` |
| GET | `/api/tasks/:id` | none | `200` task | `400`, `401`, `404` |
| PATCH | `/api/tasks/:id` | body: any subset of task fields, at least one | `200` task | `400`, `401`, `404` |
| DELETE | `/api/tasks/:id` | none | `204` | `400`, `401`, `404` |
| GET | `/auth/google` | none | `302` to Google | `503` if not configured |
| GET | `/auth/google/callback` | query `code`, `state` (set by Google) | `302` to `APP_URL/` | `503` if not configured. Login errors redirect to `/login?error=...`. |
| GET | `/auth/github` | none | `302` to GitHub | `503` if not configured |
| GET | `/auth/github/callback` | query `code`, `state` (set by GitHub) | `302` to `APP_URL/` | `503` if not configured. Login errors redirect to `/login?error=...`. |
| GET | `/ws` | WebSocket upgrade | `101` switching protocols | `401` `unauthorized`, `403` `forbidden_origin` |

Notes:

- Lists and tasks are scoped to the signed-in user. Any other user's list or task returns `404`.
- `GET /api/lists/:listId/tasks` takes the list id from the path, so `listId` is not a query parameter there.
- `POST /api/lists` and `PATCH /api/lists/:id` ignore unknown body fields. The task endpoints reject them.
- A task cannot be moved to another list. `PATCH /api/tasks/:id` does not accept `listId`.
- Malformed JSON bodies and unknown paths are handled by Fastify's default error response, not by the error format below.

### Error format

All errors that the app generates use this shape:

```json
{ "error": { "code": "validation_error", "message": "Invalid input", "fields": { "title": "Title must not be empty" } } }
```

`fields` appears only for `validation_error`. Its keys are field names (or `body` for a whole-body problem, for example an empty PATCH). Codes in use:

| Code | HTTP status | Meaning |
|---|---|---|
| `unauthorized` | `401` | No valid session. The message is `Authentication required`. |
| `not_found` | `404` | The resource does not exist or belongs to another user. The message names the resource (`List not found`, `Task not found`). |
| `validation_error` | `400` | Invalid path, query or body. |
| `forbidden_origin` | `403` | WebSocket upgrade from an origin other than `APP_URL`. Only on `/ws`. |
| `service_unavailable` | `503` | The OAuth provider is not configured. |

### Task JSON

```json
{
  "id": 7,
  "listId": 1,
  "title": "Review PR #42",
  "description": "",
  "status": "todo",
  "priority": "high",
  "dueDate": "2026-12-12",
  "createdAt": "2026-12-10T09:00:00.000Z",
  "updatedAt": "2026-12-10T09:00:00.000Z"
}
```

Field rules for create (`POST`) and update (`PATCH`):

| Field | Create | Update | Rules |
|---|---|---|---|
| `title` | required | optional | Trimmed, 1 to 200 characters. |
| `description` | optional (default `""`) | optional | Up to 2000 characters. |
| `status` | optional (default `todo`) | optional | `todo`, `in_progress` or `done`. |
| `priority` | optional (default `medium`) | optional | `low`, `medium` or `high`. |
| `dueDate` | optional (default `null`) | optional | `null` or a real date as `YYYY-MM-DD`. |

Create rejects unknown fields with `validation_error`. Update requires at least one field, and an empty body returns `validation_error` with `fields.body`.

### Example: create a task

```sh
curl -s -X POST http://localhost:5173/api/lists/1/tasks \
  -H "Content-Type: application/json" \
  -H "Cookie: sid=<value copied from the browser>" \
  -d '{"title":"Review PR #42","priority":"high","dueDate":"2026-12-12"}'
```

Response, `201 Created`:

```json
{"id":7,"listId":1,"title":"Review PR #42","description":"","status":"todo","priority":"high","dueDate":"2026-12-12","createdAt":"2026-12-10T09:00:00.000Z","updatedAt":"2026-12-10T09:00:00.000Z"}
```

An empty title returns `400`:

```json
{"error":{"code":"validation_error","message":"Invalid input","fields":{"title":"Title must not be empty"}}}
```

## Sample data

`npm run seed` fills the database with sample data for testing the UI.

```sh
npm run seed                                        # demo user
npm run seed -- --provider github --id <provider-user-id>
npm run seed -- --provider google --id <provider-user-id>
```

- **Idempotent.** Each run deletes only the target user's lists named exactly `Work`, `Personal` and `Learning` (their tasks go with them, through cascade), then recreates them with 15 tasks. Other lists of that user are kept.
- **Due dates are relative to today (UTC),** so the overdue, due-today and due-soon tasks are always in those buckets.
- **Without arguments,** the script seeds a demo user (`provider = github`, `provider_user_id = demo`, display name `Demo User`), creating it if missing.
- **With `--provider` and `--id`,** the script seeds an existing user. `--id` is the provider's user id, which is stored in `users.provider_user_id`. The user must have signed in at least once; the seed never creates real users. If the user is not found, the script prints `User not found. Log in once via the app, then re-run` and exits with code 1, writing nothing.

**The demo user cannot be signed in to.** Sign-in is SSO only, so the demo user's data is visible only through the `--provider`/`--id` form for a real account. To find your provider user id, sign in once and run:

```sh
sqlite3 server/data/app.db "SELECT provider, provider_user_id, email FROM users;"
```

Use the `provider_user_id` of your own row.

The seed script reads `DB_PATH` from the shell environment only. It does not read `.env`. To seed a different database, export `DB_PATH` first:

```sh
DB_PATH=./data/other.db npm run seed -- --provider github --id <provider-user-id>
```

## Tests

```sh
npm test                  # every workspace
npm test -w server        # server tests (Vitest)
npm test -w client        # client tests (Vitest, jsdom)
npm run lint              # tsc --noEmit in every workspace
npm run build -w client   # type-check and production build of the client
```

What the tests cover:

- **Sign-in** for Google and GitHub, with a local mock OAuth provider: the success path, failures (token or profile errors, state mismatch, denied consent), and unconfigured providers returning `503`. Files: `server/src/auth/sso.test.ts`, `server/src/auth/auth.test.ts`.
- **Creating and reading lists and tasks**, plus validation and the common error shape. Files: `server/src/routes/lists.test.ts`, `server/src/routes/tasks.test.ts`, `server/src/acceptance.test.ts`, `server/src/app.test.ts`.
- **Cross-user authorization:** another user's lists and tasks return `404`, and the collection endpoints do not leak data. File: `server/src/routes/authorization.test.ts`.
- **Search and filters** (`q`, `status`, `priority`, `due`, `listId`) and their validation. File: `server/src/routes/taskFilters.test.ts`, `client/src/lib/taskFilters.test.ts`.
- **WebSocket notifications** with a fake clock and an in-memory WebSocket client: the rules, `subscribe`, `ack` and its persistence, two connections of one user, validation, and timers. Files: `server/src/ws/notifications.test.ts`, `server/src/ws/ws.test.ts`, `server/src/ws/subscribe-ack.test.ts`, `server/src/ws/messages.test.ts`.
- **A real socket smoke test** that opens a real TCP WebSocket. File: `server/src/ws/realSocket.test.ts`.
- **Client:** API wrapper, hooks, components, pages, WebSocket messages, notification state, dates and validation. Files: `client/src/**/*.test.ts(x)`.

The tests need no internet access, no `.env` file, and no real OAuth credentials. The server tests point the provider URLs at a mock on `127.0.0.1`, and the real-socket test builds the app with the default config, so it reads neither `process.env` nor `.env`.

## Containerization

Docker is optional and was skipped. The repository has no Dockerfile and no docker-compose file. The app is meant to be run locally with `npm run dev`.

## Limitations

- **Local run only.** The repository has no deployment configuration.
- **SQLite file.** All data lives in one file at `DB_PATH`. A relative path is resolved from the directory the process runs in. Under npm workspaces that is `server/`, so the default file is `server/data/app.db`. The database is not encrypted.
- **Notification timers are per connection.** Each open WebSocket re-checks on its own timer. Acks are stored per user and shared by all of that user's connections.
- **No account linking.** A Google account and a GitHub account are always separate users, even with the same email.
- **Google app stays in Testing mode.** Only accounts on the test-user list can sign in.
- **Fixed session lifetime.** A session expires 7 days after sign-in, whether or not it is used.
- **Cookies are not `Secure` outside production.** The `Secure` flag is set only when `NODE_ENV=production`.
- **No sharing.** Lists and tasks cannot be shared with other users, and a task cannot be moved to another list.
