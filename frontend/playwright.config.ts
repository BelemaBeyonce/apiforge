import { defineConfig, devices } from "@playwright/test";
import { randomBytes } from "node:crypto";
process.env.E2E_PASSWORD ||= randomBytes(24).toString("base64url");
process.env.RUNNER_TOKEN ||= randomBytes(32).toString("base64url");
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
  projects: [
    {
      name: "chromium",
      testIgnore: "**/controlled.spec.ts",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "controlled-chromium",
      testMatch: "**/controlled.spec.ts",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: [
    ...(process.env.RUN_CONTROLLED_TESTS === "1"
      ? [
          {
            command: `${process.env.APIFORGE_PYTHON || "python"} -m uvicorn app.runner:app --host 127.0.0.1 --port 8012 --no-access-log`,
            cwd: "..",
            url: "http://127.0.0.1:8012/openapi.json",
            reuseExistingServer: false,
            timeout: 60000,
            env: { RUNNER_TRUSTED_LOCAL: "true" },
          },
        ]
      : []),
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
