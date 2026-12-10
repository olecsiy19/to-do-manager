import { describe, expect, it } from "vitest";
import { parseServerMessage } from "@/lib/wsMessages";

const ITEM = {
  id: "a",
  type: "overdue",
  taskId: 7,
  listId: 2,
  listName: "Home",
  title: "Buy milk",
  dueDate: "2026-12-07",
  daysUntilDue: -3,
};

function frame(value: unknown): string {
  return JSON.stringify(value);
}

describe("parseServerMessage", () => {
  it("parses connected", () => {
    expect(parseServerMessage(frame({ type: "connected", user: { id: "u1" } }))).toEqual({
      type: "connected",
      user: { id: "u1" },
    });
  });

  it("parses a notifications batch, including an empty one", () => {
    expect(
      parseServerMessage(frame({ type: "notifications", sentAt: "2026-12-10T12:00:00.000Z", items: [ITEM] })),
    ).toEqual({ type: "notifications", sentAt: "2026-12-10T12:00:00.000Z", items: [ITEM] });

    expect(
      parseServerMessage(frame({ type: "notifications", sentAt: "2026-12-10T12:00:00.000Z", items: [] })),
    ).toEqual({ type: "notifications", sentAt: "2026-12-10T12:00:00.000Z", items: [] });
  });

  it("parses subscribed, acked and error", () => {
    expect(
      parseServerMessage(frame({ type: "subscribed", types: ["due_soon"], intervalSec: 30 })),
    ).toEqual({ type: "subscribed", types: ["due_soon"], intervalSec: 30 });
    expect(parseServerMessage(frame({ type: "acked", ids: ["a", "b"] }))).toEqual({
      type: "acked",
      ids: ["a", "b"],
    });
    expect(parseServerMessage(frame({ type: "error", code: "bad", message: "No.", field: "types" }))).toEqual({
      type: "error",
      code: "bad",
      message: "No.",
      field: "types",
    });
  });

  it("omits the optional error field when the server does not send one", () => {
    const parsed = parseServerMessage(frame({ type: "error", code: "bad", message: "No." }));
    expect(parsed).toEqual({ type: "error", code: "bad", message: "No." });
    expect(parsed && "field" in parsed).toBe(false);
  });

  it("returns null for invalid JSON", () => {
    expect(parseServerMessage("{not json")).toBeNull();
    expect(parseServerMessage("")).toBeNull();
  });

  it("returns null for JSON that is not an object", () => {
    for (const raw of ["null", "42", '"text"', "[]", "true"]) {
      expect(parseServerMessage(raw)).toBeNull();
    }
  });

  it("returns null for unknown message types", () => {
    expect(parseServerMessage(frame({ type: "ping" }))).toBeNull();
    expect(parseServerMessage(frame({ no: "type" }))).toBeNull();
  });

  it("returns null when a notification has an unknown type or a missing field", () => {
    expect(parseServerMessage(frame({ type: "notifications", sentAt: "x", items: [{ ...ITEM, type: "weekly" }] }))).toBeNull();

    const { title: _title, ...withoutTitle } = ITEM;
    expect(parseServerMessage(frame({ type: "notifications", sentAt: "x", items: [withoutTitle] }))).toBeNull();
  });

  it("drops the whole batch when one item is malformed", () => {
    const bad = { ...ITEM, daysUntilDue: "soon" };
    expect(parseServerMessage(frame({ type: "notifications", sentAt: "x", items: [ITEM, bad] }))).toBeNull();
  });

  it("returns null when items is not an array", () => {
    expect(parseServerMessage(frame({ type: "notifications", sentAt: "x", items: {} }))).toBeNull();
  });

  it("returns null for connected without a user id", () => {
    expect(parseServerMessage(frame({ type: "connected", user: {} }))).toBeNull();
  });

  it("returns null for acked with non-string ids and for error without a code", () => {
    expect(parseServerMessage(frame({ type: "acked", ids: [1, 2] }))).toBeNull();
    expect(parseServerMessage(frame({ type: "error", message: "No." }))).toBeNull();
  });

  it("returns null for subscribed with an unknown notification type", () => {
    expect(parseServerMessage(frame({ type: "subscribed", types: ["weekly"], intervalSec: 60 }))).toBeNull();
  });
});
