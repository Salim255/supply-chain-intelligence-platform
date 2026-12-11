import { defineConfig } from '@playwright/test';

/**
 * Browser end-to-end tests. They run against an already running stack
 * (scripts/acceptance.mjs starts PostgreSQL, the API and the Angular dev
 * server on an isolated e2e database and provides credentials via env vars).
 * The locally installed Google Chrome is used: no browser download is needed.
 */
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4202',
    channel: 'chrome',
    headless: process.env.E2E_HEADED !== '1',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: { width: 1400, height: 900 },
  },
});
