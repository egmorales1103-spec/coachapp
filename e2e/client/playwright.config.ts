import { defineConfig } from '@playwright/test';

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };

export default defineConfig({
  testDir: import.meta.dirname,
  outputDir: '../../test-results/client',
  workers: 1,
  timeout: 60_000,
  reporter: 'list',
  use: {
    channel: process.env.NAVEGADOR_E2E ?? 'chrome',
    locale: 'es-CR',
    timezoneId: 'America/Costa_Rica',
    colorScheme: 'dark',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'celular', use: { viewport: PHONE, hasTouch: true, isMobile: true } },
    { name: 'computadora', use: { viewport: DESKTOP } },
  ],
});
