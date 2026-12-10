import { describe, expect, it } from "vitest";
import {
  ack,
  applyBatch,
  createInitialState,
  MAX_ACKED_IDS,
  MAX_SEEN_IDS,
  visibleItems,
  withPreferences,
} from "@/lib/notificationsState";
import type { Notification } from "@/lib/wsMessages";

function item(id: string, type: Notification["type"] = "overdue"): Notification {
  return {
    id,
    type,
    taskId: 1,
    listId: 1,
    listName: "Home",
    title: `Task ${id}`,
    dueDate: "2026-12-07",
    daysUntilDue: type === "overdue" ? -3 : 2,
  };
}

function ids(list: Notification[]): string[] {
  return list.map((entry) => entry.id);
}

describe("applyBatch", () => {
  it("replaces the list with the batch", () => {
    const first = applyBatch(createInitialState(), [item("a"), item("b")]).state;
    const second = applyBatch(first, [item("b"), item("c")]).state;
    expect(ids(second.items)).toEqual(["b", "c"]);
  });

  it("reports only ids that were not seen before in this session as new", () => {
    const first = applyBatch(createInitialState(), [item("a")]);
    expect(ids(first.newItems)).toEqual(["a"]);

    const second = applyBatch(first.state, [item("a"), item("b")]);
    expect(ids(second.newItems)).toEqual(["b"]);

    const third = applyBatch(second.state, [item("a"), item("b")]);
    expect(third.newItems).toEqual([]);
  });

  it("never shows or reports an acked item again", () => {
    const acked = ack(applyBatch(createInitialState(), [item("a"), item("b")]).state, ["a"]);
    const next = applyBatch(acked, [item("a"), item("b"), item("c")]);
    expect(ids(next.state.items)).toEqual(["b", "c"]);
    expect(ids(next.newItems)).toEqual(["c"]);
  });

  it("prunes acked ids that are no longer in the batch", () => {
    const acked = ack(applyBatch(createInitialState(), [item("a"), item("b")]).state, ["a"]);
    const next = applyBatch(acked, [item("b")]).state;
    expect([...next.ackedIds]).toEqual([]);
  });

  it("keeps acked ids that are still in the batch", () => {
    const acked = ack(applyBatch(createInitialState(), [item("a")]).state, ["a"]);
    const next = applyBatch(acked, [item("a")]).state;
    expect([...next.ackedIds]).toEqual(["a"]);
  });

  it("caps the seen ids at 2000, keeping the newest", () => {
    const batch = Array.from({ length: MAX_SEEN_IDS + 100 }, (_, i) => item(`id-${i}`));
    const state = applyBatch(createInitialState(), batch).state;
    expect(state.seenIds.size).toBe(MAX_SEEN_IDS);
    expect(state.seenIds.has("id-0")).toBe(false);
    expect(state.seenIds.has(`id-${MAX_SEEN_IDS + 99}`)).toBe(true);
  });

  it("marks the state as loaded and leaves the previous state untouched", () => {
    const before = applyBatch(createInitialState(), [item("a")]).state;
    const next = applyBatch(before, [item("b")]).state;
    expect(next.loaded).toBe(true);
    expect(ids(before.items)).toEqual(["a"]);
    expect([...before.seenIds]).toEqual(["a"]);
  });
});

describe("ack", () => {
  it("removes the ids locally and remembers them as acked", () => {
    const state = applyBatch(createInitialState(), [item("a"), item("b")]).state;
    const next = ack(state, ["a"]);
    expect(ids(next.items)).toEqual(["b"]);
    expect([...next.ackedIds]).toEqual(["a"]);
  });

  it("caps the acked ids at 1000, keeping the newest", () => {
    const many = Array.from({ length: MAX_ACKED_IDS + 5 }, (_, i) => `x${i}`);
    const state = ack(createInitialState(), many);
    expect(state.ackedIds.size).toBe(MAX_ACKED_IDS);
    expect(state.ackedIds.has("x0")).toBe(false);
    expect(state.ackedIds.has(`x${MAX_ACKED_IDS + 4}`)).toBe(true);
  });
});

describe("visibleItems and preferences", () => {
  it("hides items of a switched-off type but keeps them in the list", () => {
    const state = applyBatch(createInitialState(), [item("a"), item("d", "due_soon")]).state;
    const dueSoonOnly = withPreferences(state, { types: ["due_soon"] });
    expect(ids(visibleItems(dueSoonOnly))).toEqual(["d"]);
    expect(dueSoonOnly.items).toHaveLength(2);
  });

  it("merges partial preferences and keeps the rest", () => {
    const state = withPreferences(createInitialState(), { intervalSec: 300 });
    expect(state.preferences).toEqual({ types: ["overdue", "due_soon"], intervalSec: 300 });
  });
});
