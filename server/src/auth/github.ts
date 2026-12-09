import type { FastifyPluginAsync, FastifyReply } from "fastify";
import type Database from "better-sqlite3";
import type { Clock } from "../clock.js";
import type { AppConfig, GitHubProviderConfig } from "../config.js";
import {
  completeLogin,
  createState,
  loginErrorUrl,
  readAndClearStateCookie,
  safeEqual,
  setStateCookie,
} from "./oauth.js";
import type { UpsertUserInput } from "./users.js";

// GitHub specifics (OAuth 2.0, authorization code flow).
// Routes are registered WITHOUT the /api prefix; the Vite dev server proxies /auth to this backend.

const UPSTREAM_TIMEOUT_MS = 10_000;
// GitHub rejects API requests that carry no User-Agent.
const USER_AGENT = "todo-manager";

interface CallbackQuery {
  code?: string;
  state?: string;
  error?: string;
}

type ConfiguredGitHub = GitHubProviderConfig & {
  clientId: string;
  clientSecret: string;
};

function githubConfigured(github: GitHubProviderConfig): github is ConfiguredGitHub {
  return Boolean(github.clientId && github.clientSecret);
}

function unavailable(reply: FastifyReply) {
  return reply.code(503).send({
    error: { code: "service_unavailable", message: "GitHub sign-in is not configured" },
  });
}

/** redirect_uri is always derived from APP_URL (the Vite proxy forwards /auth to this server). */
function redirectUri(appUrl: string): string {
  return `${appUrl}/auth/github/callback`;
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function apiHeaders(accessToken: string): Record<string, string> {
  return {
    authorization: `Bearer ${accessToken}`,
    accept: "application/vnd.github+json",
    "user-agent": USER_AGENT,
  };
}

/** Exchanges the authorization code for an access token. Throws on any failure. */
async function exchangeCode(github: ConfiguredGitHub, redirect: string, code: string): Promise<string> {
  const res = await fetch(github.tokenUrl, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: github.clientId,
      client_secret: github.clientSecret,
      code,
      redirect_uri: redirect,
    }),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`token endpoint responded with status ${res.status}`);
  }
  // GitHub can answer HTTP 200 with { error, error_description } instead of a token.
  const body = (await res.json()) as { access_token?: unknown; error?: unknown };
  if (nonEmptyString(body.access_token) === null) {
    const reason = typeof body.error === "string" ? ` (${body.error})` : "";
    throw new Error(`token response has no access_token${reason}`);
  }
  return body.access_token as string;
}

/**
 * Primary, verified address from /user/emails, or null. Never throws: a private or
 * unavailable email must not block the login.
 */
async function fetchPrimaryEmail(github: ConfiguredGitHub, accessToken: string): Promise<string | null> {
  try {
    const res = await fetch(`${github.apiUrl}/user/emails`, {
      headers: apiHeaders(accessToken),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const entries = (await res.json()) as Array<{ email?: unknown; primary?: unknown; verified?: unknown }>;
    if (!Array.isArray(entries)) return null;
    const primary = entries.find((entry) => entry?.primary === true && entry?.verified === true);
    return nonEmptyString(primary?.email);
  } catch {
    return null;
  }
}

/** Fetches the GitHub user and maps it to our user shape. Throws if the id is missing. */
async function fetchProfile(github: ConfiguredGitHub, accessToken: string): Promise<UpsertUserInput> {
  const res = await fetch(`${github.apiUrl}/user`, {
    headers: apiHeaders(accessToken),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`user endpoint responded with status ${res.status}`);
  }
  const user = (await res.json()) as Record<string, unknown>;
  if (typeof user.id !== "number" && nonEmptyString(user.id) === null) {
    throw new Error("user response has no id");
  }

  const email = nonEmptyString(user.email) ?? (await fetchPrimaryEmail(github, accessToken));

  return {
    provider: "github",
    providerUserId: String(user.id),
    email,
    displayName: nonEmptyString(user.name) ?? nonEmptyString(user.login) ?? "GitHub user",
    avatarUrl: nonEmptyString(user.avatar_url),
  };
}

export function githubAuthRoutes(db: Database.Database, clock: Clock, config: AppConfig): FastifyPluginAsync {
  const { appUrl, github } = config;

  return async (app) => {
    app.get("/auth/github", async (_request, reply) => {
      if (!githubConfigured(github)) return unavailable(reply);

      const state = createState();
      setStateCookie(reply, state);

      const url = new URL(github.authUrl);
      url.search = new URLSearchParams({
        client_id: github.clientId,
        redirect_uri: redirectUri(appUrl),
        scope: "read:user user:email",
        state,
      }).toString();
      return reply.redirect(url.toString());
    });

    app.get<{ Querystring: CallbackQuery }>("/auth/github/callback", async (request, reply) => {
      if (!githubConfigured(github)) return unavailable(reply);

      // Consume the state cookie on every callback, whatever the outcome.
      const expectedState = readAndClearStateCookie(request, reply);
      const { code, state, error } = request.query;

      if (error || typeof code !== "string" || code === "" || typeof state !== "string" || state === "") {
        return reply.redirect(loginErrorUrl(appUrl, "oauth_denied"));
      }
      if (!expectedState || !safeEqual(expectedState, state)) {
        return reply.redirect(loginErrorUrl(appUrl, "invalid_state"));
      }

      try {
        const accessToken = await exchangeCode(github, redirectUri(appUrl), code);
        const profile = await fetchProfile(github, accessToken);
        return reply.redirect(completeLogin(reply, db, clock, appUrl, profile));
      } catch (err) {
        // Log the message only: never tokens, codes or secrets.
        console.error(`GitHub sign-in failed: ${err instanceof Error ? err.message : "unknown error"}`);
        return reply.redirect(loginErrorUrl(appUrl, "oauth_failed"));
      }
    });
  };
}
