import { describe, expect, it } from "vitest";
import type { TaskFilters } from "@/api/tasks";
import { DEFAULT_FILTERS, hasActiveFilters, parseFilters, serializeFilters } from "@/lib/taskFilters";

function params(query: string): URLSearchParams {
  return new URLSearchParams(query);
}

describe("parseFilters", () => {
  it("returns the defaults when the URL has no filter params", () => {
    expect(parseFilters(params(""))).toEqual(DEFAULT_FILTERS);
  });

  it("reads valid values and trims the search text", () => {
    expect(parseFilters(params("q=%20%20buy%20milk%20&status=in_progress&priority=high&due=next7"))).toEqual({
      q: "buy milk",
      status: "in_progress",
      priority: "high",
      due: "next7",
    });
  });

  it("falls back to the default for invalid values, so they are never sent to the API", () => {
    expect(parseFilters(params("status=blocked&priority=HIGH&due=next30"))).toEqual(DEFAULT_FILTERS);
    expect(parseFilters(params("q=%20%20%20"))).toEqual(DEFAULT_FILTERS);
  });
});

describe("serializeFilters", () => {
  it("omits every default, so the default state gives an empty query string", () => {
    expect(serializeFilters(DEFAULT_FILTERS).toString()).toBe("");
  });

  it("writes only the non-default filters, with the search text trimmed", () => {
    const filters: TaskFilters = { q: "  milk ", status: "done", priority: "all", due: "overdue" };
    expect(serializeFilters(filters).toString()).toBe("q=milk&status=done&due=overdue");
  });

  it("round-trips through parseFilters", () => {
    const filters: TaskFilters = { q: "Молоко", status: "todo", priority: "low", due: "today" };
    expect(parseFilters(serializeFilters(filters))).toEqual(filters);
  });
});

describe("hasActiveFilters", () => {
  it("is false for the defaults and for a search that is only whitespace", () => {
    expect(hasActiveFilters(DEFAULT_FILTERS)).toBe(false);
    expect(hasActiveFilters({ ...DEFAULT_FILTERS, q: "   " })).toBe(false);
  });

  it("is true when the search text or any select is set", () => {
    expect(hasActiveFilters({ ...DEFAULT_FILTERS, q: "milk" })).toBe(true);
    expect(hasActiveFilters({ ...DEFAULT_FILTERS, status: "done" })).toBe(true);
    expect(hasActiveFilters({ ...DEFAULT_FILTERS, priority: "high" })).toBe(true);
    expect(hasActiveFilters({ ...DEFAULT_FILTERS, due: "overdue" })).toBe(true);
  });
});
