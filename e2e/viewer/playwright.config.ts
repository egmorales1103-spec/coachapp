import { defineConfig } from '@playwright/test';

const ADDRESS = 'http://127.0.0.1:4330';

export default defineConfig({
  testDir: import.meta.dirname,
  outputDir: '../../test-results/viewer',
  workers: 1,
  timeout: 60_000,
  reporter: 'list',
  use: {
    baseURL: ADDRESS,
    channel: process.env.NAVEGADOR_E2E ?? 'chrome',
    locale: 'es-CR',
    launchOptions: { args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] },
  },
  webServer: {
    command: 'npm run lab:visor',
    cwd: '../..',
    url: ADDRESS,
    reuseExistingServer: true,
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
