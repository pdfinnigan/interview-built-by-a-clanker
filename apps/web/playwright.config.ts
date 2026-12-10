import { defineConfig } from "@playwright/test";

// Runs against the real dev servers. If `pnpm dev` is already running they are
// reused; otherwise Playwright starts the API and web app itself.
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:5173",
    // Use the locally installed Chrome so no browser download is needed.
    channel: "chrome",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "pnpm --filter @acme/api dev",
      cwd: "../..",
      url: "http://localhost:3001/health",
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: "pnpm --filter @acme/web dev",
      cwd: "../..",
      url: "http://localhost:5173",
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});
