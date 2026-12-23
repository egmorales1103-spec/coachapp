import { join } from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';
import {
  createFakePlatform,
  FAKE_CODE,
  type FakePlatform,
  fakeInvitationPath,
} from '../../tests/support/fake-client-platform';
import { type FakeServer, startFakeServer } from '../../tests/support/fake-client-server';

export const BUILD_ROOT = join(import.meta.dirname, '..', '..', 'dist-plataforma', 'client');

interface ClientFixtures {
  trainsToday: boolean;
  platform: FakePlatform;
  server: FakeServer;
}

export const test = base.extend<ClientFixtures>({
  trainsToday: [true, { option: true }],
  platform: async ({ trainsToday }, use) => {
    await use(createFakePlatform({ trainsToday }));
  },
  server: async ({ platform }, use) => {
    const server = await startFakeServer(BUILD_ROOT, platform);
    await use(server);
    await server.close();
  },
  baseURL: async ({ server }, use) => {
    await use(server.origin);
  },
});

export { expect };

export async function enterWithLink(page: Page, code = FAKE_CODE): Promise<void> {
  await page.goto(fakeInvitationPath(code));
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('button', { name: 'Acepto y quiero entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Hoy', level: 1 })).toBeVisible();
}

export const openSection = (page: Page, name: string): Promise<void> =>
  page
    .getByRole('navigation', { name: 'Secciones' })
    .getByRole('link', { name, exact: true })
    .click();

export async function waitForOfflineReady(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }),
      );
    }
  });
}
