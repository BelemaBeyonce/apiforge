import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: Object.fromEntries(
      ["/api", "/docs", "/redoc", "/openapi.json"].map((path) => [
        path,
        {
          target: process.env.API_PROXY_TARGET || "http://127.0.0.1:8010",
          changeOrigin: true,
        },
      ]),
    ),
  },
  preview: {
    port: 5173,
    strictPort: true,
    proxy: Object.fromEntries(
      ["/api", "/docs", "/redoc", "/openapi.json"].map((path) => [
        path,
        {
          target: process.env.API_PROXY_TARGET || "http://127.0.0.1:8010",
          changeOrigin: true,
        },
      ]),
    ),
  },
  test: {
    environment: "jsdom",
    setupFiles: ["src/tests/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    restoreMocks: true,
  },
});
