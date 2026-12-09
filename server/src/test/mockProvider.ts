import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type Database from "better-sqlite3";
import { buildApp } from "../app.js";
import { fixedClock, type Clock } from "../clock.js";
import { DEFAULT_NOTIFY_INTERVAL_MS, type AppConfig } from "../config.js";
import { openDb } from "../db/db.js";

// Local stand-in for Google and GitHub. Tests point the provider URLs at baseUrl,
// so nothing ever reaches the real google.com or github.com. Bound to 127.0.0.1 only.

export const TEST_APP_URL = "http://localhost:5173";
export const TEST_SESSION_SECRET = "test-session-secret";
/** The only authorization code the mock accepts. */
export const TEST_CODE = "test-code";

export const GOOGLE_CREDENTIALS = { clientId: "google-test-client", clientSecret: "google-test-secret" };
export const GITHUB_CREDENTIALS = { clientId: "github-test-client", clientSecret: "github-test-secret" };

const GOOGLE_ACCESS_TOKEN = "mock-google-token";
const GITHUB_ACCESS_TOKEN = "mock-github-token";

export interface MockGoogleUser {
  sub: string;
  email: string;
  name: string;
  picture: string;
}

export interface MockGithubUser {
  id: number;
  login: string;
  name: string | null;
  avatar_url: string;
  email: string | null;
}

export interface MockGithubEmail {
  email: string;
  primary: boolean;
  verified: boolean;
}

export interface MockState {
  google: MockGoogleUser;
  github: MockGithubUser;
  githubEmails: MockGithubEmail[];
}

export type MockEndpoint = "google/token" | "google/userinfo" | "github/token" | "github/user" | "github/user/emails";

export const DEFAULT_GOOGLE_USER: MockGoogleUser = {
  sub: "google-sub-1",
  email: "ada@example.com",
  name: "Ada Lovelace",
  picture: "https://example.com/ada.png",
};

export const DEFAULT_GITHUB_USER: MockGithubUser = {
  id: 4242,
  login: "octocat",
  name: "Octo Cat",
  avatar_url: "https://example.com/octo.png",
  email: "octo@example.com",
};

const DEFAULT_GITHUB_EMAILS: MockGithubEmail[] = [{ email: "octo@example.com", primary: true, verified: true }];

export interface MockProvider {
  baseUrl: string;
  /** Shallow-merges the given parts into the state the endpoints serve. */
  setUser(patch: Partial<MockState>): void;
  /** Makes the given endpoint answer 500 from now on. */
  setFail(endpoint: MockEndpoint): void;
  close(): Promise<void>;
}

const ENDPOINTS: Record<string, MockEndpoint> = {
  "POST /google/token": "google/token",
  "GET /google/userinfo": "google/userinfo",
  "POST /github/token": "github/token",
  "GET /github/user": "github/user",
  "GET /github/user/emails": "github/user/emails",
};

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => (data += chunk));
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

/** Checks the form fields of an authorization code exchange. Returns an OAuth error code, or null if valid. */
function tokenRequestError(form: URLSearchParams, clientId: string, clientSecret: string, redirectUri: string): string | null {
  if (form.get("code") !== TEST_CODE) return "invalid_grant";
  if (form.get("client_id") !== clientId || form.get("client_secret") !== clientSecret) return "invalid_client";
  if (form.get("redirect_uri") !== redirectUri) return "invalid_request";
  return null;
}

function bearerIs(req: IncomingMessage, token: string): boolean {
  return req.headers.authorization === `Bearer ${token}`;
}

export async function startMockProvider(): Promise<MockProvider> {
  const state: MockState = {
    google: { ...DEFAULT_GOOGLE_USER },
    github: { ...DEFAULT_GITHUB_USER },
    githubEmails: DEFAULT_GITHUB_EMAILS.map((entry) => ({ ...entry })),
  };
  const failing = new Set<MockEndpoint>();

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://mock.invalid");
    const endpoint = ENDPOINTS[`${req.method} ${url.pathname}`];
    if (!endpoint) return sendJson(res, 404, { error: "not_found" });
    if (failing.has(endpoint)) return sendJson(res, 500, { error: "mock_failure" });

    const body = await readBody(req);

    switch (endpoint) {
      case "google/token": {
        const form = new URLSearchParams(body);
        const error = tokenRequestError(
          form,
          GOOGLE_CREDENTIALS.clientId,
          GOOGLE_CREDENTIALS.clientSecret,
          `${TEST_APP_URL}/auth/google/callback`,
        );
        if (error) return sendJson(res, 400, { error });
        if (form.get("grant_type") !== "authorization_code") {
          return sendJson(res, 400, { error: "unsupported_grant_type" });
        }
        return sendJson(res, 200, { access_token: GOOGLE_ACCESS_TOKEN });
      }
      case "google/userinfo": {
        if (!bearerIs(req, GOOGLE_ACCESS_TOKEN)) return sendJson(res, 401, { error: "unauthorized" });
        const { sub, email, name, picture } = state.google;
        return sendJson(res, 200, { sub, email, name, picture });
      }
      case "github/token": {
        const error = tokenRequestError(
          new URLSearchParams(body),
          GITHUB_CREDENTIALS.clientId,
          GITHUB_CREDENTIALS.clientSecret,
          `${TEST_APP_URL}/auth/github/callback`,
        );
        if (error) return sendJson(res, 400, { error });
        return sendJson(res, 200, { access_token: GITHUB_ACCESS_TOKEN });
      }
      case "github/user": {
        if (!req.headers["user-agent"]) return sendJson(res, 400, { error: "missing_user_agent" });
        if (!bearerIs(req, GITHUB_ACCESS_TOKEN)) return sendJson(res, 401, { error: "unauthorized" });
        const { id, login, name, avatar_url, email } = state.github;
        return sendJson(res, 200, { id, login, name, avatar_url, email });
      }
      case "github/user/emails": {
        if (!req.headers["user-agent"]) return sendJson(res, 400, { error: "missing_user_agent" });
        if (!bearerIs(req, GITHUB_ACCESS_TOKEN)) return sendJson(res, 401, { error: "unauthorized" });
        return sendJson(res, 200, state.githubEmails);
      }
    }
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(() => sendJson(res, 500, { error: "mock_failure" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    setUser(patch) {
      Object.assign(state, patch);
    },
    setFail(endpoint) {
      failing.add(endpoint);
    },
    close() {
      return new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
        server.closeAllConnections();
      });
    },
  };
}

export interface TestApp {
  app: ReturnType<typeof buildApp>;
  db: Database.Database;
  clock: Clock;
  close(): Promise<void>;
}

/**
 * Builds the app with an in-memory DB, a fixed clock and a provider config whose token and
 * profile URLs point at the mock. Auth URLs use the reserved .invalid TLD: tests never follow them.
 * Pass providersConfigured: false to build without OAuth client credentials.
 */
export function buildTestApp(mock: MockProvider, options: { providersConfigured?: boolean } = {}): TestApp {
  const configured = options.providersConfigured ?? true;
  const config: AppConfig = {
    appUrl: TEST_APP_URL,
    notifications: { intervalMs: DEFAULT_NOTIFY_INTERVAL_MS },
    google: {
      clientId: configured ? GOOGLE_CREDENTIALS.clientId : undefined,
      clientSecret: configured ? GOOGLE_CREDENTIALS.clientSecret : undefined,
      authUrl: "https://auth.test.invalid/google/authorize",
      tokenUrl: `${mock.baseUrl}/google/token`,
      userinfoUrl: `${mock.baseUrl}/google/userinfo`,
    },
    github: {
      clientId: configured ? GITHUB_CREDENTIALS.clientId : undefined,
      clientSecret: configured ? GITHUB_CREDENTIALS.clientSecret : undefined,
      authUrl: "https://auth.test.invalid/github/authorize",
      tokenUrl: `${mock.baseUrl}/github/token`,
      apiUrl: `${mock.baseUrl}/github`,
    },
  };

  const db = openDb(":memory:");
  const clock = fixedClock("2026-12-09T12:00:00Z");
  const app = buildApp({ db, clock, sessionSecret: TEST_SESSION_SECRET, config });
  return {
    app,
    db,
    clock,
    async close() {
      await app.close();
      db.close();
    },
  };
}
