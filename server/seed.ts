// Usage (idempotent; DB path from DB_PATH, default ./data/app.db):
//   npm run seed                                       demo user (github/demo)
//   npm run seed -- --provider github --id 19575226    existing real user
import { systemClock } from "./src/clock.js";
import { openDb } from "./src/db/db.js";
import {
  runSeed,
  UserNotFoundError,
  type Provider,
  type SeedTarget,
} from "./src/db/seed.js";

const PROVIDERS: readonly string[] = ["google", "github"];
const USAGE = "usage: npm run seed -- --provider <google|github> --id <provider_user_id>";

function fail(message: string): never {
  console.error(`${message}\n${USAGE}`);
  process.exit(1);
}

/** Returns undefined when no args are given (demo user), otherwise a validated target. */
function parseTarget(args: string[]): SeedTarget | undefined {
  if (args.length === 0) return undefined;

  let provider: string | undefined;
  let id: string | undefined;
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    const value = args[i + 1];
    if (value === undefined || value.startsWith("--")) fail(`missing value for ${flag}`);
    if (flag === "--provider") provider = value;
    else if (flag === "--id") id = value;
    else fail(`unknown argument: ${flag}`);
  }

  if (provider === undefined || id === undefined) fail("both --provider and --id are required");
  if (!PROVIDERS.includes(provider)) fail(`invalid provider: ${provider}`);
  return { provider: provider as Provider, providerUserId: id };
}

const target = parseTarget(process.argv.slice(2));
const path = process.env.DB_PATH ?? "./data/app.db";
const db = openDb(path);
try {
  const { users, lists, tasks } = runSeed(db, systemClock, target);
  console.log(`seeded ${path}: users=${users} lists=${lists} tasks=${tasks}`);
} catch (err) {
  if (!(err instanceof UserNotFoundError)) throw err;
  console.error("User not found. Log in once via the app, then re-run");
  process.exitCode = 1;
} finally {
  db.close();
}
