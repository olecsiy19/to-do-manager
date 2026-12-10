import { describe, expect, it } from "vitest";
import { dueLabel, dueLabelFromDays, formatDueDate, parseYmd, todayUtc } from "@/lib/dates";

describe("dueLabelFromDays", () => {
  it("describes overdue, today, tomorrow and the next few days", () => {
    expect(dueLabelFromDays(-2)).toEqual({ text: "Overdue by 2 days", tone: "overdue" });
    expect(dueLabelFromDays(-1)).toEqual({ text: "Overdue by 1 day", tone: "overdue" });
    expect(dueLabelFromDays(0)).toEqual({ text: "Due today", tone: "today" });
    expect(dueLabelFromDays(1)).toEqual({ text: "Due tomorrow", tone: "soon" });
    expect(dueLabelFromDays(3)).toEqual({ text: "Due in 3 days", tone: "soon" });
    expect(dueLabelFromDays(5)).toEqual({ text: "Due in 5 days", tone: "normal" });
  });
});

describe("todayUtc", () => {
  it("uses the UTC calendar day, not the local one", () => {
    // 00:30 UTC on Jan 1 is still Dec 31 in every zone west of UTC.
    expect(todayUtc(new Date(Date.UTC(2027, 0, 1, 0, 30)))).toBe("2027-01-01");
    expect(todayUtc(new Date(Date.UTC(2026, 11, 31, 23, 59)))).toBe("2026-12-31");
  });
});

describe("parseYmd", () => {
  it("accepts real calendar dates, including leap days", () => {
    expect(parseYmd("2026-12-09")).toEqual({ year: 2026, month: 12, day: 9 });
    expect(parseYmd("2028-02-29")).toEqual({ year: 2028, month: 2, day: 29 });
    expect(parseYmd("2000-02-29")).toEqual({ year: 2000, month: 2, day: 29 });
  });

  it("rejects impossible dates and other formats", () => {
    expect(parseYmd("2026-02-29")).toBeNull();
    expect(parseYmd("1900-02-29")).toBeNull();
    expect(parseYmd("2026-13-01")).toBeNull();
    expect(parseYmd("2026-04-31")).toBeNull();
    expect(parseYmd("2026-1-5")).toBeNull();
    expect(parseYmd("2026-12-09T00:00:00Z")).toBeNull();
  });
});

describe("formatDueDate", () => {
  it("formats the date parts without a timezone shift", () => {
    expect(formatDueDate("2026-12-09")).toBe("Dec 9, 2026");
    expect(formatDueDate("2026-01-01")).toBe("Jan 1, 2026");
  });

  it("returns unparseable input unchanged", () => {
    expect(formatDueDate("not a date")).toBe("not a date");
  });
});

describe("dueLabel", () => {
  const TODAY = "2026-12-10";

  it("returns null when there is no due date", () => {
    expect(dueLabel(null, "todo", TODAY)).toBeNull();
  });

  it("marks a past, unfinished task as overdue with the number of days", () => {
    expect(dueLabel("2026-12-07", "todo", TODAY)).toEqual({
      text: "Overdue by 3 days",
      tone: "overdue",
    });
    expect(dueLabel("2026-12-09", "in_progress", TODAY)).toEqual({
      text: "Overdue by 1 day",
      tone: "overdue",
    });
  });

  it("marks a task due today", () => {
    expect(dueLabel("2026-12-10", "todo", TODAY)).toEqual({ text: "Due today", tone: "today" });
  });

  it("marks a task due tomorrow and within three days as soon", () => {
    expect(dueLabel("2026-12-11", "todo", TODAY)).toEqual({ text: "Due tomorrow", tone: "soon" });
    expect(dueLabel("2026-12-13", "todo", TODAY)).toEqual({ text: "Due in 3 days", tone: "soon" });
  });

  it("shows the plain date beyond three days", () => {
    expect(dueLabel("2026-12-14", "todo", TODAY)).toEqual({ text: "Dec 14, 2026", tone: "normal" });
  });

  it("never marks a done task as overdue, today or soon", () => {
    expect(dueLabel("2026-12-01", "done", TODAY)).toEqual({ text: "Dec 1, 2026", tone: "normal" });
    expect(dueLabel("2026-12-10", "done", TODAY)).toEqual({ text: "Dec 10, 2026", tone: "normal" });
  });

  it("counts across a month end in a non-leap year", () => {
    expect(dueLabel("2026-03-01", "todo", "2026-02-28")).toEqual({
      text: "Due tomorrow",
      tone: "soon",
    });
  });

  it("counts across a leap day", () => {
    expect(dueLabel("2028-02-29", "todo", "2028-02-28")).toEqual({
      text: "Due tomorrow",
      tone: "soon",
    });
    expect(dueLabel("2028-03-01", "todo", "2028-02-28")).toEqual({
      text: "Due in 2 days",
      tone: "soon",
    });
  });

  it("counts across a year end", () => {
    expect(dueLabel("2027-01-02", "todo", "2026-12-31")).toEqual({
      text: "Due in 2 days",
      tone: "soon",
    });
    expect(dueLabel("2026-12-30", "todo", "2027-01-01")).toEqual({
      text: "Overdue by 2 days",
      tone: "overdue",
    });
  });

  it("throws when today is not a valid date", () => {
    expect(() => dueLabel("2026-12-10", "todo", "tomorrow")).toThrow();
  });
});
