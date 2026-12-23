import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';
import { openNewInstallation } from '../support/coach-steps';
import { DesktopApp } from '../support/desktop-app';
import { PlatformServerProcess } from '../support/platform-server';
import { createTemporaryFolder, removeTemporaryFolder } from '../support/temporary-folder';
import { ConsoleWatch, statusError } from './console-watch';

export const ENTRY_ERRORS = [statusError(401), statusError(403)];

export interface World {
  folder: string;
  server: PlatformServerProcess;
  coach: DesktopApp;
  consoleWatch: ConsoleWatch;
}

export const test = base.extend<{ world: World }>({
  world: async ({ browserName: _ }, use) => {
    const folder = createTemporaryFolder();
    const [serverFolder, coachFolder] = [join(folder, 'servidor'), join(folder, 'escritorio')];
    mkdirSync(serverFolder);
    mkdirSync(coachFolder);
    const server = new PlatformServerProcess(serverFolder);
    const coach = new DesktopApp(coachFolder);
    const consoleWatch = new ConsoleWatch();
    try {
      await server.start();
      await openNewInstallation(coach, server);
      await use({ folder, server, coach, consoleWatch });
      expect([...consoleWatch.problems, ...coach.problems]).toEqual([]);
    } finally {
      await coach.close();
      await server.stop();
      removeTemporaryFolder(folder);
    }
  },
});

export async function enterAsClient(
  page: Page,
  link: string,
  consoleWatch: ConsoleWatch,
): Promise<void> {
  await consoleWatch.expecting(ENTRY_ERRORS, async () => {
    await page.goto(link);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.getByRole('button', { name: 'Acepto y quiero entrar' }).click();
    await expect(page.getByRole('heading', { name: 'Hoy', level: 1 })).toBeVisible();
  });
}

export const openSection = (page: Page, name: string): Promise<void> =>
  page
    .getByRole('navigation', { name: 'Secciones' })
    .getByRole('link', { name, exact: true })
    .click();
