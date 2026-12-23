import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: import.meta.dirname,
  outputDir: '../../test-results/client-platform',
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: {
    channel: process.env.NAVEGADOR_E2E ?? 'chrome',
    locale: 'es-CR',
    colorScheme: 'dark',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'celular',
      use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
    },
    { name: 'computadora', use: { viewport: { width: 1280, height: 800 } } },
  ],
});
