const BASE_MS = 1000;
const MAX_MS = 30_000;
/** Each delay is randomised by up to this fraction in either direction. */
const JITTER = 0.2;

/**
 * Delay before reconnect attempt `attempt` (0-based): 1s, 2s, 4s, 8s, 16s, then capped at
 * 30s, with +-20% jitter. `random` returns a value in [0, 1) and is injectable for tests.
 */
export function nextDelay(attempt: number, random: () => number = Math.random): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const base = Math.min(BASE_MS * 2 ** safeAttempt, MAX_MS);
  const factor = 1 + (random() * 2 - 1) * JITTER;
  return Math.round(base * factor);
}
