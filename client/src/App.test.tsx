import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { createQueryClient } from "@/lib/queryClient";

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

const USER = {
  id: "u1",
  provider: "github",
  email: "ada@example.com",
  displayName: "Ada Lovelace",
  avatarUrl: null,
};

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Answers GET /api/me with the given response. Other URLs are not expected in these tests. */
function mockMe(respond: () => Response | Promise<Response>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
    if (input === "/api/me") return Promise.resolve(respond());
    return Promise.reject(new Error(`Unexpected fetch: ${String(input)}`));
  });
}

function renderAt(path: string) {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const notSignedIn = () =>
  jsonResponse({ error: { code: "unauthorized", message: "Not signed in." } }, 401);

describe("routing and login", () => {
  it("redirects a logged-out user from a protected page to /login", async () => {
    mockMe(notSignedIn);

    renderAt("/");

    expect(await screen.findByText("Continue with Google")).toBeTruthy();
    expect(screen.queryByText("Your lists will appear here")).toBeNull();
  });

  it("shows protected content for a logged-in user", async () => {
    mockMe(() => jsonResponse(USER, 200));

    renderAt("/");

    expect(await screen.findByText("Your lists will appear here")).toBeTruthy();
    expect(screen.getByText("Ada Lovelace")).toBeTruthy();
  });

  it("redirects a logged-in user from /login to /", async () => {
    mockMe(() => jsonResponse(USER, 200));

    renderAt("/login");

    expect(await screen.findByText("Your lists will appear here")).toBeTruthy();
    expect(screen.queryByText("Continue with Google")).toBeNull();
  });

  it("shows the sign-in error toast for /login?error=oauth_failed", async () => {
    mockMe(notSignedIn);

    renderAt("/login?error=oauth_failed");

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Sign-in failed. Please try again.");
    });
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it("shows 'Can't reach the server' and retries when /api/me fails", async () => {
    let calls = 0;
    const fetchSpy = mockMe(() => {
      calls += 1;
      if (calls === 1) throw new TypeError("Failed to fetch");
      return jsonResponse(USER, 200);
    });

    renderAt("/");

    expect(await screen.findByText("Can't reach the server")).toBeTruthy();
    screen.getByRole("button", { name: "Retry" }).click();

    expect(await screen.findByText("Your lists will appear here")).toBeTruthy();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("opens the account menu with a Sign out item", async () => {
    mockMe(() => jsonResponse(USER, 200));

    renderAt("/");

    const trigger = await screen.findByText("Ada Lovelace");
    fireEvent.click(trigger);

    expect(await screen.findByText("Sign out")).toBeTruthy();
    expect(screen.getByText("ada@example.com")).toBeTruthy();
  });
});
