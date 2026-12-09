// The only place in the server allowed to read the wall clock.
// Business logic receives a Clock instead of calling Date.now() / new Date().

export interface Clock {
  /** Current instant. */
  now(): Date;
  /** Today's date in UTC as "YYYY-MM-DD". */
  todayUtc(): string;
}

export const systemClock: Clock = {
  now: () => new Date(),
  todayUtc: () => new Date().toISOString().slice(0, 10),
};

/** Fixed clock for tests. */
export function fixedClock(iso: string): Clock {
  const instant = new Date(iso);
  return {
    now: () => new Date(instant.getTime()),
    todayUtc: () => instant.toISOString().slice(0, 10),
  };
}
