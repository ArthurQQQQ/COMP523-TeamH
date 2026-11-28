import { defineConfig, devices } from '@playwright/test';

const externalServer = process.env.COMP523_E2E_BASE_URL;

/**
 * End-to-end tests for the scheduling app (tech talk demo).
 * The app runs on dummy data only: `npm run dev:demo` uses the scheduling_demo database,
 * the mock calendar and 25Live data, and leaves the Google Sheet alone.
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  globalSetup: './e2e/global-setup.ts',
  reporter: 'html',
  use: {
    baseURL: externalServer ?? 'http://127.0.0.1:3000',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    // CI includes WebKit; local acceptance can opt in when its binary is installed.
    ...(process.env.CI || process.env.COMP523_E2E_WEBKIT === 'true' ? [{ name: 'webkit', use: { ...devices['Desktop Safari'] } }] : []),
  ],
  webServer: externalServer ? undefined : {
    command: 'npm run dev:demo',
    url: 'http://127.0.0.1:3000',
    reuseExistingServer: false,
  },
});
