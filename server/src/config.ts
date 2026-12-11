// OAuth/app configuration. buildApp receives this object; only index.ts reads process.env.

export interface OAuthProviderConfig {
  /** Undefined/empty means the provider is disabled (its routes reply 503). */
  clientId?: string;
  clientSecret?: string;
  authUrl: string;
  tokenUrl: string;
  userinfoUrl: string;
}

/** GitHub has no OIDC userinfo URL; profile and email are read from the REST API under apiUrl. */
export interface GitHubProviderConfig extends Omit<OAuthProviderConfig, "userinfoUrl"> {
  apiUrl: string;
}

export interface NotificationsConfig {
  /** How often the WebSocket notifier re-checks due dates, in milliseconds. */
  intervalMs: number;
}

export interface AppConfig {
  /** Public origin of the frontend (Vite dev server). Used for redirects. */
  appUrl: string;
  google: OAuthProviderConfig;
  github: GitHubProviderConfig;
  notifications: NotificationsConfig;
}

export const DEFAULT_APP_URL = "http://localhost:5173";
export const DEFAULT_NOTIFY_INTERVAL_MS = 15_000;

/** Config with no env applied: Google and GitHub disabled, default provider URLs. */
export const DEFAULT_CONFIG: AppConfig = {
  appUrl: DEFAULT_APP_URL,
  notifications: { intervalMs: DEFAULT_NOTIFY_INTERVAL_MS },
  google: {
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    userinfoUrl: "https://openidconnect.googleapis.com/v1/userinfo",
  },
  github: {
    authUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    apiUrl: "https://api.github.com",
  },
};

/** Seconds from NOTIFY_INTERVAL_SECONDS. Unset, empty, non-numeric or <= 0 falls back to the default. */
function notifyIntervalMs(raw: string | undefined): number {
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : DEFAULT_NOTIFY_INTERVAL_MS;
}

/** Builds the AppConfig from an env-like record. Called from index.ts only. */
export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const d = DEFAULT_CONFIG;
  return {
    appUrl: env.APP_URL || d.appUrl,
    notifications: { intervalMs: notifyIntervalMs(env.NOTIFY_INTERVAL_SECONDS) },
    google: {
      clientId: env.GOOGLE_CLIENT_ID || undefined,
      clientSecret: env.GOOGLE_CLIENT_SECRET || undefined,
      authUrl: env.GOOGLE_AUTH_URL || d.google.authUrl,
      tokenUrl: env.GOOGLE_TOKEN_URL || d.google.tokenUrl,
      userinfoUrl: env.GOOGLE_USERINFO_URL || d.google.userinfoUrl,
    },
    github: {
      clientId: env.GITHUB_CLIENT_ID || undefined,
      clientSecret: env.GITHUB_CLIENT_SECRET || undefined,
      authUrl: env.GITHUB_AUTH_URL || d.github.authUrl,
      tokenUrl: env.GITHUB_TOKEN_URL || d.github.tokenUrl,
      apiUrl: env.GITHUB_API_URL || d.github.apiUrl,
    },
  };
}
