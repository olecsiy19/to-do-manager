import { describe, expect, it, vi } from "vitest";
import { nextDelay } from "@/lib/backoff";

const midpoint = () => 0.5;

describe("nextDelay", () => {
  it("doubles from 1s and caps at 30s, with no jitter at the midpoint", () => {
    const delays = [0, 1, 2, 3, 4, 5, 10].map((attempt) => nextDelay(attempt, midpoint));
    expect(delays).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  });

  it("applies -20% and +20% jitter at the ends of the random range", () => {
    expect(nextDelay(0, () => 0)).toBe(800);
    expect(nextDelay(0, () => 0.999)).toBe(1200);
    expect(nextDelay(4, () => 0)).toBe(12800);
    expect(nextDelay(9, () => 0)).toBe(24000);
  });

  it("stays inside the jitter bounds for any random value", () => {
    for (const random of [0, 0.25, 0.5, 0.75, 0.999]) {
      const delay = nextDelay(2, () => random);
      expect(delay).toBeGreaterThanOrEqual(3200);
      expect(delay).toBeLessThanOrEqual(4800);
    }
  });

  it("treats a negative attempt as the first one", () => {
    expect(nextDelay(-1, midpoint)).toBe(1000);
  });

  it("uses Math.random when no random function is given", () => {
    const spy = vi.spyOn(Math, "random").mockReturnValue(0.5);
    expect(nextDelay(1)).toBe(2000);
    expect(spy).toHaveBeenCalled();
  });
});
