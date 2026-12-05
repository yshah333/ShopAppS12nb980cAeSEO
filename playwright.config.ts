import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against the app in development standalone mode with
 * the fixture store and a worker running (see TESTING.md):
 *   npm run fixture:store & npm run worker & npm run dev:standalone
 */
export default defineConfig({
  testDir: "test/e2e",
  timeout: 240_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
    launchOptions: process.env.RENDER_BROWSER_PATH ? { executablePath: process.env.RENDER_BROWSER_PATH } : {},
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
