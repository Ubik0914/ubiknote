import { defineConfig, devices } from "@playwright/test";

// End-to-end tests (#888): the app in a real browser, against the local
// workspace — notes in the browser's own storage, so no GitHub account or
// network is needed. CI builds the app and runs these against `next start`.
//
//   npm run build && npm run test:e2e
//
// E2E_BASE_URL runs them against a server that is already up instead (a
// `next dev`, say). PW_CHROMIUM_PATH points at a Chrome of your own when
// Playwright's browsers are not installed.

const port = Number(process.env.E2E_PORT ?? 3100);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${port}`;

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL,
    locale: "en-US",
    trace: "retain-on-failure",
    ...(process.env.PW_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH, args: ["--no-sandbox"] } } : {}),
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } }],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `npx next start -p ${port}`,
        url: `${baseURL}/local`,
        timeout: 120_000,
        reuseExistingServer: !process.env.CI,
        env: { AUTH_SECRET: process.env.AUTH_SECRET ?? "e2e-only-secret-not-for-production-00" },
      },
});
