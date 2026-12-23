import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: import.meta.dirname,
  outputDir: '../../test-results/coach',
  workers: 1,
  timeout: 20_000,
  expect: { timeout: 4_000 },
  use: {
    baseURL: 'http://127.0.0.1:5199',
    channel: 'chrome',
    viewport: { width: 1366, height: 768 },
  },
  webServer: {
    command: 'npx vite --config e2e/coach/vite.config.ts',
    cwd: '../..',
    url: 'http://127.0.0.1:5199',
    reuseExistingServer: false,
  },
});
