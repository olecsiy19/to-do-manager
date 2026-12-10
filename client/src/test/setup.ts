import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { FakeWebSocket } from "./FakeWebSocket";

beforeEach(() => {
  // No real sockets in tests. Any test that needs one drives FakeWebSocket explicitly.
  FakeWebSocket.reset();
  // Pending acks are kept in localStorage; no test may see another test's acks.
  localStorage.clear();
  vi.stubGlobal("WebSocket", FakeWebSocket);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
