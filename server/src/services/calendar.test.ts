import { describe, it, expect } from "vitest";
import { daysInMonth, isCalendarDate } from "./calendar.js";

describe("isCalendarDate", () => {
  it.each(["2026-12-09", "2026-01-31", "2026-04-30", "2024-02-29", "2000-02-29"])(
    "accepts the real date %s",
    (value) => expect(isCalendarDate(value)).toBe(true),
  );

  it.each([
    "2026-02-30",
    "2026-02-29",
    "2100-02-29",
    "2026-04-31",
    "2026-13-01",
    "2026-00-10",
    "2026-06-00",
    "tomorrow",
    "2026-6-1",
    "2026/06/01",
    "2026-06-01T00:00:00Z",
    "",
  ])("rejects %j", (value) => expect(isCalendarDate(value)).toBe(false));
});

describe("daysInMonth", () => {
  it("applies Gregorian leap-year rules", () => {
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2100, 2)).toBe(28);
    expect(daysInMonth(2000, 2)).toBe(29);
  });
});
