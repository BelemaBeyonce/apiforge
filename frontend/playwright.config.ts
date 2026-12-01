import { defineConfig, devices } from "@playwright/test";
import { randomBytes } from "node:crypto";
process.env.E2E_PASSWORD ||= randomBytes(24).toString("base64url");
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 90000,
  expect: { timeout: 10000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://127.0.0.1:5173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: `${process.env.APIFORGE_PYTHON || "python"} frontend/scripts/e2e_backend.py`,
      cwd: "..",
      url: "http://127.0.0.1:8010/api/v1/ready",
      reuseExistingServer: false,
      timeout: 60000,
    },
    {
      command: process.env.E2E_PRODUCTION
        ? "npm run preview -- --port 5173 --strictPort"
        : "npm run dev",
      url: "http://127.0.0.1:5173",
      reuseExistingServer: false,
      timeout: 60000,
    },
  ],
});
