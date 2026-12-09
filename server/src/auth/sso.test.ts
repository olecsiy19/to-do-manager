import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { LightMyRequestResponse } from "fastify";
import {
  DEFAULT_GITHUB_USER,
  DEFAULT_GOOGLE_USER,
  TEST_APP_URL,
  TEST_CODE,
  buildTestApp,
  startMockProvider,
  type MockProvider,
  type TestApp,
} from "../test/mockProvider.js";

type Provider = "google" | "github";

const TOKEN_ENDPOINT = { google: "google/token", github: "github/token" } as const;

let mock: MockProvider;
let t: TestApp;

beforeEach(async () => {
  mock = await startMockProvider();
  t = buildTestApp(mock);
});

afterEach(async () => {
  await t.close();
  await mock.close();
});

/** Returns the Set-Cookie headers of a response as an array. */
function setCookies(res: LightMyRequestResponse): string[] {
  const header = res.headers["set-cookie"];
  if (!header) return [];
  return Array.isArray(header) ? header : [header];
}

/** "name=value" for a cookie set with a non-empty value, otherwise undefined (cleared cookies are empty). */
function cookiePair(res: LightMyRequestResponse, name: string): string | undefined {
  const raw = setCookies(res).find((cookie) => cookie.startsWith(`${name}=`));
  if (!raw) return undefined;
  const pair = raw.split(";")[0];
  return pair.length > name.length + 1 ? pair : undefined;
}

/** Starts the login: returns the state from the redirect Location and the signed oauth_state cookie. */
async function startLogin(provider: Provider): Promise<{ state: string; stateCookie: string }> {
  const res = await t.app.inject({ method: "GET", url: `/auth/${provider}` });
  expect(res.statusCode).toBe(302);
  const state = new URL(String(res.headers.location)).searchParams.get("state");
  const stateCookie = cookiePair(res, "oauth_state");
  expect(state).toBeTruthy();
  expect(stateCookie).toBeDefined();
  return { state: state!, stateCookie: stateCookie! };
}

function callback(provider: Provider, query: Record<string, string>, cookie?: string) {
  return t.app.inject({
    method: "GET",
    url: `/auth/${provider}/callback?${new URLSearchParams(query).toString()}`,
    headers: cookie ? { cookie } : {},
  });
}

/** Full successful flow up to the callback: start, then return with the matching state. */
async function signIn(provider: Provider) {
  const { state, stateCookie } = await startLogin(provider);
  return callback(provider, { code: TEST_CODE, state }, stateCookie);
}

function expectLoginError(res: LightMyRequestResponse, error: string) {
  expect(res.statusCode).toBe(302);
  expect(res.headers.location).toBe(`${TEST_APP_URL}/login?error=${error}`);
  expect(cookiePair(res, "sid")).toBeUndefined();
}

function userRows() {
  return t.db
    .prepare<[], { provider: string; provider_user_id: string; email: string | null; display_name: string }>(
      "SELECT provider, provider_user_id, email, display_name FROM users",
    )
    .all();
}

describe.each<Provider>(["google", "github"])("%s sign-in failures", (provider) => {
  it("redirects with invalid_state when the query state differs from the cookie", async () => {
    const { stateCookie } = await startLogin(provider);
    const res = await callback(provider, { code: TEST_CODE, state: "tampered-state" }, stateCookie);

    expectLoginError(res, "invalid_state");
    expect(userRows()).toHaveLength(0);
  });

  it("redirects with invalid_state when the state cookie is missing", async () => {
    const { state } = await startLogin(provider);
    const res = await callback(provider, { code: TEST_CODE, state });

    expectLoginError(res, "invalid_state");
    expect(userRows()).toHaveLength(0);
  });

  it("redirects with oauth_denied when the provider returns an error", async () => {
    const { state, stateCookie } = await startLogin(provider);
    const res = await callback(provider, { error: "access_denied", state }, stateCookie);

    expectLoginError(res, "oauth_denied");
    expect(userRows()).toHaveLength(0);
  });

  it("redirects with oauth_failed when the token endpoint fails", async () => {
    mock.setFail(TOKEN_ENDPOINT[provider]);
    const res = await signIn(provider);

    expectLoginError(res, "oauth_failed");
    expect(userRows()).toHaveLength(0);
  });
});

describe("Google sign-in", () => {
  it("creates the user, sets the session cookie and redirects to the app", async () => {
    const res = await signIn("google");

    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`${TEST_APP_URL}/`);
    const sid = cookiePair(res, "sid");
    expect(sid).toBeDefined();

    const me = await t.app.inject({ method: "GET", url: "/api/me", headers: { cookie: sid! } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual({
      id: expect.any(Number),
      provider: "google",
      email: DEFAULT_GOOGLE_USER.email,
      displayName: DEFAULT_GOOGLE_USER.name,
      avatarUrl: DEFAULT_GOOGLE_USER.picture,
    });
    expect(userRows()).toHaveLength(1);
  });

  it("updates the existing user on a second login with the same sub", async () => {
    await signIn("google");
    mock.setUser({ google: { ...DEFAULT_GOOGLE_USER, name: "Ada L." } });
    const res = await signIn("google");

    expect(res.statusCode).toBe(302);
    expect(userRows()).toHaveLength(1);
    expect(userRows()[0].display_name).toBe("Ada L.");
  });
});

describe("GitHub sign-in", () => {
  it("creates the user from the public profile email", async () => {
    const res = await signIn("github");
    const sid = cookiePair(res, "sid");
    expect(sid).toBeDefined();

    const me = await t.app.inject({ method: "GET", url: "/api/me", headers: { cookie: sid! } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual({
      id: expect.any(Number),
      provider: "github",
      email: DEFAULT_GITHUB_USER.email,
      displayName: DEFAULT_GITHUB_USER.name,
      avatarUrl: DEFAULT_GITHUB_USER.avatar_url,
    });
    expect(userRows()).toHaveLength(1);
    expect(userRows()[0].provider_user_id).toBe("4242");
  });

  it("takes the primary verified email from /user/emails when the profile email is private", async () => {
    mock.setUser({
      github: { ...DEFAULT_GITHUB_USER, email: null },
      githubEmails: [
        { email: "unverified@example.com", primary: true, verified: false },
        { email: "private@example.com", primary: true, verified: true },
        { email: "other@example.com", primary: false, verified: true },
      ],
    });
    const res = await signIn("github");
    const sid = cookiePair(res, "sid");

    const me = await t.app.inject({ method: "GET", url: "/api/me", headers: { cookie: sid! } });
    expect(me.json()).toMatchObject({ provider: "github", email: "private@example.com" });
  });

  it("still signs in with a null email when /user/emails fails", async () => {
    mock.setUser({ github: { ...DEFAULT_GITHUB_USER, email: null } });
    mock.setFail("github/user/emails");
    const res = await signIn("github");
    const sid = cookiePair(res, "sid");
    expect(sid).toBeDefined();

    const me = await t.app.inject({ method: "GET", url: "/api/me", headers: { cookie: sid! } });
    expect(me.json()).toMatchObject({ provider: "github", email: null });
  });

  it("still signs in with a null email when no entry is both primary and verified", async () => {
    mock.setUser({
      github: { ...DEFAULT_GITHUB_USER, email: null },
      githubEmails: [
        { email: "primary-unverified@example.com", primary: true, verified: false },
        { email: "secondary@example.com", primary: false, verified: true },
      ],
    });
    const res = await signIn("github");
    const sid = cookiePair(res, "sid");
    expect(sid).toBeDefined();

    const me = await t.app.inject({ method: "GET", url: "/api/me", headers: { cookie: sid! } });
    expect(me.json()).toMatchObject({ provider: "github", email: null });
  });
});

describe("unconfigured providers", () => {
  it("answer 503 in the standard error format when client credentials are missing", async () => {
    const unconfigured = buildTestApp(mock, { providersConfigured: false });
    try {
      const google = await unconfigured.app.inject({ method: "GET", url: "/auth/google" });
      expect(google.statusCode).toBe(503);
      expect(google.json()).toEqual({
        error: { code: "service_unavailable", message: "Google sign-in is not configured" },
      });

      const github = await unconfigured.app.inject({ method: "GET", url: "/auth/github" });
      expect(github.statusCode).toBe(503);
      expect(github.json()).toEqual({
        error: { code: "service_unavailable", message: "GitHub sign-in is not configured" },
      });
    } finally {
      await unconfigured.close();
    }
  });
});
