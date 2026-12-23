import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: import.meta.dirname,
  outputDir: '../../out/platform-results',
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 10_000 },
});
