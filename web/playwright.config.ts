import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests for the scheduling app (tech talk demo).
 * The app runs on dummy data only: `npm run dev:demo` uses the scheduling_demo database,
 * the mock calendar and 25Live data, and leaves the Google Sheet alone.
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    // The WebKit build for macOS 14 crashes on launch on 14.1, so it runs on CI (Linux) only.
    ...(process.env.CI ? [{ name: 'webkit', use: { ...devices['Desktop Safari'] } }] : []),
  ],
  webServer: {
    command: 'npm run dev:demo',
    url: 'http://localhost:3000',
    reuseExistingServer: !process.env.CI,
  },
});
