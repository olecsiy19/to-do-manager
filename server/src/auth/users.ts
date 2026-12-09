import type Database from "better-sqlite3";
import type { Clock } from "../clock.js";

export type Provider = "google" | "github";

export interface User {
  id: number;
  provider: Provider;
  providerUserId: string;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
}

export interface UpsertUserInput {
  provider: Provider;
  providerUserId: string;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
}

interface UserRow {
  id: number;
  provider: Provider;
  provider_user_id: string;
  email: string | null;
  display_name: string;
  avatar_url: string | null;
}

export function toUser(row: UserRow): User {
  return {
    id: row.id,
    provider: row.provider,
    providerUserId: row.provider_user_id,
    email: row.email,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
  };
}

/** Inserts the user on first login; on later logins refreshes email, display name and avatar. */
export function upsertUser(db: Database.Database, clock: Clock, input: UpsertUserInput): User {
  const row = db
    .prepare<unknown[], UserRow>(
      `INSERT INTO users (provider, provider_user_id, email, display_name, avatar_url, created_at)
       VALUES (@provider, @providerUserId, @email, @displayName, @avatarUrl, @createdAt)
       ON CONFLICT (provider, provider_user_id) DO UPDATE SET
         email = excluded.email,
         display_name = excluded.display_name,
         avatar_url = excluded.avatar_url
       RETURNING id, provider, provider_user_id, email, display_name, avatar_url`,
    )
    .get({ ...input, createdAt: clock.now().toISOString() }) as UserRow;
  return toUser(row);
}
