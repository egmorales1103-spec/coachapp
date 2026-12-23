import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: import.meta.dirname,
  outputDir: '../../test-results/complete',
  workers: 1,
  timeout: 240_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  use: {
    channel: process.env.NAVEGADOR_E2E ?? 'chrome',
    locale: 'es-CR',
    colorScheme: 'dark',
    trace: 'retain-on-failure',
    launchOptions: { args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] },
  },
  projects: [
    { name: 'escritorio', use: { viewport: { width: 1366, height: 768 } } },
    {
      name: 'celular',
      use: {
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        hasTouch: true,
        isMobile: true,
      },
    },
  ],
});
