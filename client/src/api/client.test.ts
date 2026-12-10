import { describe, expect, it, vi } from "vitest";
import { ApiError, request } from "@/api/client";

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("request", () => {
  it("builds an ApiError from the server error format", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        jsonResponse(
          {
            error: {
              code: "validation_failed",
              message: "Title is required.",
              fields: { title: "Required" },
            },
          },
          400,
        ),
      ),
    );

    const error = await request("/api/tasks").catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: "validation_failed",
      message: "Title is required.",
      fields: { title: "Required" },
    });
  });

  it("returns undefined for a 204 response", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(new Response(null, { status: 204 })),
    );

    await expect(request<void>("/api/logout", { method: "POST" })).resolves.toBeUndefined();
  });

  it("uses unknown_error when a failed response is not JSON", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(new Response("Bad Gateway", { status: 502 })),
    );

    await expect(request("/api/me")).rejects.toMatchObject({
      status: 502,
      code: "unknown_error",
    });
  });

  it("uses network_error when fetch itself rejects", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));

    await expect(request("/api/me")).rejects.toMatchObject({
      status: 0,
      code: "network_error",
    });
  });

  it("sends a JSON body with same-origin credentials", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() => Promise.resolve(jsonResponse({ ok: true }, 200)));

    await request<{ ok: boolean }>("/api/tasks", { method: "POST", body: { title: "Milk" } });

    const [, init] = fetchSpy.mock.calls[0] ?? [];
    expect(init?.credentials).toBe("same-origin");
    expect(init?.body).toBe(JSON.stringify({ title: "Milk" }));
    expect(new Headers(init?.headers).get("Content-Type")).toBe("application/json");
  });
});
