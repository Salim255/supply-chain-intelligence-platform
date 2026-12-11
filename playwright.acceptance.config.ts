import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * Acceptance scenario (specification §21). Run by scripts/acceptance.mjs in two
 * phases around a backend restart; it is not meant to be run on its own.
 */
export default defineConfig({
  ...base,
  testDir: './tests/acceptance',
  reporter: [['list']],
});
