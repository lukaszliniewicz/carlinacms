import { defineConfig, devices } from '@playwright/test';

// The suite runs against the production build served by
// scripts/verify-browser.mjs, which sets BROWSER_TEST_BASE_URL and the
// generated administrator credentials. A single worker keeps the tests in
// declaration order: the first test changes the administrator's temporary
// password, and the later tests sign in with the chosen one.
export default defineConfig({
  testDir: './apps/reference-site/tests/e2e',
  testMatch: '**/*.spec.ts',
  timeout: 180_000,
  expect: { timeout: 15_000 },
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? 'line' : 'list',
  outputDir: 'test-results/browser',
  use: {
    baseURL: process.env.BROWSER_TEST_BASE_URL ?? 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 }
      }
    }
  ]
});
