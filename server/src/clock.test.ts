import { describe, it, expect } from "vitest";
import { shiftDate } from "./clock.js";

describe("shiftDate", () => {
  it.each([
    ["2026-12-09", 7, "2026-12-16"],
    ["2026-12-09", -1, "2026-12-08"],
    ["2026-12-28", 7, "2027-01-04"], // year rollover
    ["2028-02-24", 7, "2028-03-02"], // leap year
    ["2027-02-24", 7, "2027-03-03"], // non-leap year
  ])("shiftDate(%s, %i) = %s", (ymd, days, expected) => {
    expect(shiftDate(ymd, days)).toBe(expected);
  });
});
