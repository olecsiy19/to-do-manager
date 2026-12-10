import { describe, expect, it } from "vitest";
import { isValidYmd } from "@/lib/dates";
import { validateTaskForm, type TaskTextValues } from "@/lib/taskValidation";

const VALID: TaskTextValues = { title: "Buy milk", description: "", dueDate: "" };

function withTitle(title: string): TaskTextValues {
  return { ...VALID, title };
}

function withDescription(description: string): TaskTextValues {
  return { ...VALID, description };
}

function withDate(dueDate: string): TaskTextValues {
  return { ...VALID, dueDate };
}

describe("validateTaskForm: title", () => {
  it("requires a title, and treats whitespace as empty", () => {
    expect(validateTaskForm(withTitle(""))).toEqual({
      ok: false,
      errors: { title: "Title is required" },
    });
    expect(validateTaskForm(withTitle("   \t "))).toEqual({
      ok: false,
      errors: { title: "Title is required" },
    });
  });

  it("accepts a title of exactly 200 characters and rejects 201", () => {
    expect(validateTaskForm(withTitle("a".repeat(200)))).toEqual({ ok: true, errors: {} });
    expect(validateTaskForm(withTitle("a".repeat(201)))).toEqual({
      ok: false,
      errors: { title: "Title must be at most 200 characters" },
    });
  });

  it("measures the length after trimming", () => {
    expect(validateTaskForm(withTitle(`  ${"a".repeat(200)}  `))).toEqual({ ok: true, errors: {} });
  });
});

describe("validateTaskForm: description", () => {
  it("accepts 2000 characters and rejects 2001", () => {
    expect(validateTaskForm(withDescription("d".repeat(2000)))).toEqual({ ok: true, errors: {} });
    expect(validateTaskForm(withDescription("d".repeat(2001)))).toEqual({
      ok: false,
      errors: { description: "Description must be at most 2000 characters" },
    });
  });

  it("allows an empty description", () => {
    expect(validateTaskForm(withDescription(""))).toEqual({ ok: true, errors: {} });
  });
});

describe("validateTaskForm: due date", () => {
  it("allows an empty date, which means no due date", () => {
    expect(validateTaskForm(withDate(""))).toEqual({ ok: true, errors: {} });
  });

  it("accepts a real calendar date", () => {
    expect(validateTaskForm(withDate("2026-12-09"))).toEqual({ ok: true, errors: {} });
  });

  it.each(["2026-02-30", "2026-13-01", "2026-2-3", "2026-12-09T00:00:00Z", "next week"])(
    "rejects %s with a message",
    (dueDate) => {
      expect(validateTaskForm(withDate(dueDate))).toEqual({
        ok: false,
        errors: { dueDate: "Enter a valid date" },
      });
    },
  );

  it("accepts a leap day in a leap year and rejects it in a common year", () => {
    expect(validateTaskForm(withDate("2028-02-29"))).toEqual({ ok: true, errors: {} });
    expect(validateTaskForm(withDate("2027-02-29"))).toEqual({
      ok: false,
      errors: { dueDate: "Enter a valid date" },
    });
  });
});

describe("validateTaskForm: combined", () => {
  it("reports every failing field at once", () => {
    expect(
      validateTaskForm({ title: " ", description: "d".repeat(2001), dueDate: "2026-02-30" }),
    ).toEqual({
      ok: false,
      errors: {
        title: "Title is required",
        description: "Description must be at most 2000 characters",
        dueDate: "Enter a valid date",
      },
    });
  });
});

describe("isValidYmd", () => {
  it("matches the calendar rules used by the form", () => {
    expect(isValidYmd("2026-12-09")).toBe(true);
    expect(isValidYmd("2026-02-29")).toBe(false);
    expect(isValidYmd("2000-02-29")).toBe(true);
    expect(isValidYmd("1900-02-29")).toBe(false);
    expect(isValidYmd("2026-04-31")).toBe(false);
  });
});
