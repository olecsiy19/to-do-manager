import type { FastifyPluginAsync, FastifyReply } from "fastify";
import type Database from "better-sqlite3";
import type { Clock } from "../clock.js";
import type { AppConfig, OAuthProviderConfig } from "../config.js";
import {
  completeLogin,
  createState,
  loginErrorUrl,
  readAndClearStateCookie,
  safeEqual,
  setStateCookie,
} from "./oauth.js";
import type { UpsertUserInput } from "./users.js";

// Google specifics (OpenID Connect, authorization code flow).
// Routes are registered WITHOUT the /api prefix; the Vite dev server proxies /auth to this backend.

const UPSTREAM_TIMEOUT_MS = 10_000;

interface CallbackQuery {
  code?: string;
  state?: string;
  error?: string;
}

function googleConfigured(google: OAuthProviderConfig): google is OAuthProviderConfig & {
  clientId: string;
  clientSecret: string;
} {
  return Boolean(google.clientId && google.clientSecret);
}

function unavailable(reply: FastifyReply) {
  return reply.code(503).send({
    error: { code: "service_unavailable", message: "Google sign-in is not configured" },
  });
}

/** redirect_uri is always derived from APP_URL (the Vite proxy forwards /auth to this server). */
function redirectUri(appUrl: string): string {
  return `${appUrl}/auth/google/callback`;
}

/** Exchanges the authorization code for an access token. Throws on any failure. */
async function exchangeCode(
  google: OAuthProviderConfig & { clientId: string; clientSecret: string },
  redirect: string,
  code: string,
): Promise<string> {
  const res = await fetch(google.tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: google.clientId,
      client_secret: google.clientSecret,
      redirect_uri: redirect,
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`token endpoint responded with status ${res.status}`);
  }
  const body = (await res.json()) as { access_token?: unknown };
  if (typeof body.access_token !== "string" || body.access_token === "") {
    throw new Error("token response has no access_token");
  }
  return body.access_token;
}

/** Fetches the OpenID Connect userinfo and maps it to our user shape. Throws if sub is missing. */
async function fetchProfile(google: OAuthProviderConfig, accessToken: string): Promise<UpsertUserInput> {
  const res = await fetch(google.userinfoUrl, {
    headers: { authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`userinfo endpoint responded with status ${res.status}`);
  }
  const info = (await res.json()) as Record<string, unknown>;
  if (typeof info.sub !== "string" || info.sub === "") {
    throw new Error("userinfo response has no sub");
  }

  const email = typeof info.email === "string" && info.email !== "" ? info.email : null;
  const emailLocal = email ? email.split("@")[0] : "";
  const name = typeof info.name === "string" && info.name !== "" ? info.name : "";
  const picture = typeof info.picture === "string" && info.picture !== "" ? info.picture : null;

  return {
    provider: "google",
    providerUserId: info.sub,
    email,
    displayName: name || emailLocal || "Google user",
    avatarUrl: picture,
  };
}

export function googleAuthRoutes(db: Database.Database, clock: Clock, config: AppConfig): FastifyPluginAsync {
  const { appUrl, google } = config;

  return async (app) => {
    app.get("/auth/google", async (_request, reply) => {
      if (!googleConfigured(google)) return unavailable(reply);

      const state = createState();
      setStateCookie(reply, state);

      const url = new URL(google.authUrl);
      url.search = new URLSearchParams({
        client_id: google.clientId,
        redirect_uri: redirectUri(appUrl),
        response_type: "code",
        scope: "openid email profile",
        state,
        prompt: "select_account",
      }).toString();
      return reply.redirect(url.toString());
    });

    app.get<{ Querystring: CallbackQuery }>("/auth/google/callback", async (request, reply) => {
      if (!googleConfigured(google)) return unavailable(reply);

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
        const accessToken = await exchangeCode(google, redirectUri(appUrl), code);
        const profile = await fetchProfile(google, accessToken);
        return reply.redirect(completeLogin(reply, db, clock, appUrl, profile));
      } catch (err) {
        // Log the message only: never tokens, codes or secrets.
        console.error(`Google sign-in failed: ${err instanceof Error ? err.message : "unknown error"}`);
        return reply.redirect(loginErrorUrl(appUrl, "oauth_failed"));
      }
    });
  };
}
