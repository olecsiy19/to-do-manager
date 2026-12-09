import { describe, expect, it } from "vitest";
import { parseClientMessage } from "./messages.js";

const ID = "overdue:12:2026-12-01";

/** Parses an object literal as a frame, so tests read like the wire format. */
const parse = (value: unknown) => parseClientMessage(JSON.stringify(value));

describe("parseClientMessage: subscribe", () => {
  it("accepts types and intervalSec together", () => {
    expect(parse({ type: "subscribe", types: ["overdue", "due_soon"], intervalSec: 30 })).toEqual({
      ok: true,
      message: { type: "subscribe", types: ["overdue", "due_soon"], intervalSec: 30 },
    });
  });

  it("accepts types alone and leaves intervalSec undefined", () => {
    const result = parse({ type: "subscribe", types: ["due_soon"] });

    expect(result).toEqual({ ok: true, message: { type: "subscribe", types: ["due_soon"] } });
    expect(result.ok && "intervalSec" in result.message).toBe(false);
  });

  it("accepts intervalSec alone and leaves types undefined", () => {
    const result = parse({ type: "subscribe", intervalSec: 5 });

    expect(result).toEqual({ ok: true, message: { type: "subscribe", intervalSec: 5 } });
    expect(result.ok && "types" in result.message).toBe(false);
  });

  it("accepts an empty types array (mute everything)", () => {
    expect(parse({ type: "subscribe", types: [] })).toEqual({
      ok: true,
      message: { type: "subscribe", types: [] },
    });
  });

  it("removes duplicate types and keeps the first occurrence order", () => {
    expect(parse({ type: "subscribe", types: ["due_soon", "overdue", "due_soon"] })).toEqual({
      ok: true,
      message: { type: "subscribe", types: ["due_soon", "overdue"] },
    });
  });

  it("accepts the interval bounds 5 and 3600", () => {
    expect(parse({ type: "subscribe", intervalSec: 5 }).ok).toBe(true);
    expect(parse({ type: "subscribe", intervalSec: 3600 }).ok).toBe(true);
  });

  it("rejects an unknown type value with field types", () => {
    expect(parse({ type: "subscribe", types: ["overdue", "weekly"] })).toEqual({
      ok: false,
      code: "validation_error",
      message: expect.any(String),
      field: "types",
    });
  });

  it("rejects types that is not an array", () => {
    expect(parse({ type: "subscribe", types: "overdue" })).toMatchObject({
      code: "validation_error",
      field: "types",
    });
  });

  it.each([4, 3601, 1.5, "30"])("rejects intervalSec %j with field intervalSec", (intervalSec) => {
    expect(parse({ type: "subscribe", intervalSec })).toMatchObject({
      ok: false,
      code: "validation_error",
      field: "intervalSec",
    });
  });

  it("rejects subscribe with no fields at whole-message level", () => {
    expect(parse({ type: "subscribe" })).toMatchObject({
      ok: false,
      code: "validation_error",
      field: "message",
    });
  });
});

describe("parseClientMessage: ack", () => {
  it("accepts one valid id", () => {
    expect(parse({ type: "ack", ids: [ID] })).toEqual({
      ok: true,
      message: { type: "ack", ids: [ID] },
    });
  });

  it("accepts due_soon ids and up to 100 ids", () => {
    const ids = Array.from({ length: 100 }, (_, i) => `due_soon:${i + 1}:2026-12-10`);

    expect(parse({ type: "ack", ids })).toEqual({ ok: true, message: { type: "ack", ids } });
  });

  it("rejects an empty ids array with field ids", () => {
    expect(parse({ type: "ack", ids: [] })).toMatchObject({
      ok: false,
      code: "validation_error",
      field: "ids",
    });
  });

  it("rejects 101 ids with field ids", () => {
    const ids = Array.from({ length: 101 }, (_, i) => `overdue:${i + 1}:2026-12-01`);

    expect(parse({ type: "ack", ids })).toMatchObject({
      ok: false,
      code: "validation_error",
      field: "ids",
    });
  });

  it.each([
    "overdue:12",
    "overdue:12:2026-12-1",
    "overdue:abc:2026-12-01",
    "soon:12:2026-12-01",
    " overdue:12:2026-12-01",
    "overdue:12:2026-12-01 ",
    "",
  ])("rejects malformed id %j with field ids", (bad) => {
    expect(parse({ type: "ack", ids: [ID, bad] })).toMatchObject({
      ok: false,
      code: "validation_error",
      field: "ids",
    });
  });
});

describe("parseClientMessage: bad_message", () => {
  it("rejects invalid JSON", () => {
    expect(parseClientMessage("{not json")).toEqual({
      ok: false,
      code: "bad_message",
      message: "Message is not valid JSON",
    });
  });

  it("rejects an unknown type", () => {
    expect(parse({ type: "ping" })).toEqual({
      ok: false,
      code: "bad_message",
      message: "Unknown message type",
    });
  });

  it("rejects a message without a type", () => {
    expect(parse({ types: ["overdue"] })).toMatchObject({ ok: false, code: "bad_message" });
  });

  it.each([
    ["null", null],
    ["a number", 42],
    ["a string", "subscribe"],
    ["an array", [{ type: "ack", ids: [ID] }]],
    ["a boolean", true],
  ])("rejects non-object JSON (%s)", (_label, value) => {
    expect(parse(value)).toEqual({
      ok: false,
      code: "bad_message",
      message: "Message must be a JSON object",
    });
  });
});
