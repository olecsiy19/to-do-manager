// OAuth/app configuration. buildApp receives this object; only index.ts reads process.env.

export interface OAuthProviderConfig {
  /** Undefined/empty means the provider is disabled (its routes reply 503). */
  clientId?: string;
  clientSecret?: string;
  authUrl: string;
  tokenUrl: string;
  userinfoUrl: string;
}

export interface AppConfig {
  /** Public origin of the frontend (Vite dev server). Used for redirects. */
  appUrl: string;
  google: OAuthProviderConfig;
}

export const DEFAULT_APP_URL = "http://localhost:5173";

/** Config with no env applied: Google disabled, default provider URLs. */
export const DEFAULT_CONFIG: AppConfig = {
  appUrl: DEFAULT_APP_URL,
  google: {
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    userinfoUrl: "https://openidconnect.googleapis.com/v1/userinfo",
  },
};

/** Builds the AppConfig from an env-like record. Called from index.ts only. */
export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const d = DEFAULT_CONFIG;
  return {
    appUrl: env.APP_URL || d.appUrl,
    google: {
      clientId: env.GOOGLE_CLIENT_ID || undefined,
      clientSecret: env.GOOGLE_CLIENT_SECRET || undefined,
      authUrl: env.GOOGLE_AUTH_URL || d.google.authUrl,
      tokenUrl: env.GOOGLE_TOKEN_URL || d.google.tokenUrl,
      userinfoUrl: env.GOOGLE_USERINFO_URL || d.google.userinfoUrl,
    },
  };
}
