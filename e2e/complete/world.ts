import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';
import { openNewInstallation } from '../support/coach-steps';
import { DesktopApp } from '../support/desktop-app';
import { PlatformServerProcess } from '../support/platform-server';
import { createTemporaryFolder, removeTemporaryFolder } from '../support/temporary-folder';

const EXPECTED_CONSOLE = [/status of 40[0139] /, /net::ERR_CONNECTION_REFUSED/, /net::ERR_FAILED/];

export interface World {
  folder: string;
  server: PlatformServerProcess;
  coach: DesktopApp;
  problems: string[];
}

export const test = base.extend<{ world: World }>({
  world: async ({ browserName: _ }, use) => {
    const folder = createTemporaryFolder();
    const [serverFolder, coachFolder] = [join(folder, 'servidor'), join(folder, 'escritorio')];
    mkdirSync(serverFolder);
    mkdirSync(coachFolder);
    const server = new PlatformServerProcess(serverFolder);
    const coach = new DesktopApp(coachFolder);
    const problems: string[] = [];
    try {
      await server.start();
      await openNewInstallation(coach, server);
      await use({ folder, server, coach, problems });
      expect([...problems, ...coach.problems]).toEqual([]);
    } finally {
      await coach.close();
      await server.stop();
      removeTemporaryFolder(folder);
    }
  },
});

export function watch(page: Page, problems: string[]): void {
  page.on('pageerror', ({ message }) => problems.push(message));
  page.on('console', (message) => {
    const text = message.text();
    if (message.type() !== 'error' || EXPECTED_CONSOLE.some((pattern) => pattern.test(text)))
      return;
    problems.push(text);
  });
}

export async function enterAsClient(page: Page, link: string): Promise<void> {
  await page.goto(link);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.getByRole('button', { name: 'Acepto y quiero entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Hoy', level: 1 })).toBeVisible();
}

export const openSection = (page: Page, name: string): Promise<void> =>
  page
    .getByRole('navigation', { name: 'Secciones' })
    .getByRole('link', { name, exact: true })
    .click();
