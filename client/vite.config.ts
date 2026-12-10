/// <reference types="vitest/config" />
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The browser only sees localhost:5173; Vite forwards API, auth and WS traffic to the server.
const serverTarget = "http://localhost:3000";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
  },
  server: {
    port: 5173,
    proxy: {
      "/api": { target: serverTarget, changeOrigin: true },
      "/auth": { target: serverTarget, changeOrigin: true },
      "/ws": { target: serverTarget.replace(/^http/, "ws"), ws: true, changeOrigin: true },
    },
  },
});
