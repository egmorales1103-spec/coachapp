import { cp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { FAKE_CODE, fakeInvitationPath } from '../../tests/support/fake-client-platform';
import { startFakeServer } from '../../tests/support/fake-client-server';
import { BUILD_ROOT, expect, test, waitForWorker } from './client-test';

test('una versión nueva espera a que la persona la acepte', async ({ page, platform }, info) => {
  const root = info.outputPath('sitio');
  await cp(BUILD_ROOT, root, { recursive: true });
  const server = await startFakeServer(root, platform);
  try {
    await page.goto(server.origin + fakeInvitationPath(FAKE_CODE));
    await page.getByRole('button', { name: 'Entrar' }).click();
    await page.getByRole('button', { name: 'Acepto y quiero entrar' }).click();
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    const [previousCache] = await page.evaluate(() => caches.keys());

    const workerPath = join(root, 'service-worker.js');
    const worker = await readFile(workerPath, 'utf8');
    const updated = worker.replace(/(version\\?":\\?")[0-9a-f]+/, '$1version-nueva');
    expect(updated).not.toBe(worker);
    await writeFile(workerPath, updated);
    await page.reload();

    const update = page.getByRole('button', { name: 'Actualizar' });
    await expect(update).toBeVisible();
    await expect.poll(() => page.evaluate(() => caches.keys())).toContain(previousCache);
    const reloaded = page.waitForEvent('load');
    await update.click();
    await reloaded;
    await expect
      .poll(() => page.evaluate(() => caches.keys()))
      .toEqual(['coachdesk-cliente-version-nueva']);
    await expect(update).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Hoy', level: 1 })).toBeVisible();
  } finally {
    await server.close();
  }
});

test('en la primera visita «Actualizar» también recarga', async ({ page, platform }, info) => {
  const root = info.outputPath('sitio');
  await cp(BUILD_ROOT, root, { recursive: true });
  const server = await startFakeServer(root, platform);
  try {
    await page.goto(`${server.origin}/`);
    await waitForWorker(page);
    const workerPath = join(root, 'service-worker.js');
    const worker = await readFile(workerPath, 'utf8');
    await writeFile(workerPath, worker.replace(/(version\\?":\\?")[0-9a-f]+/, '$1version-nueva'));
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      await registration?.update();
    });
    const update = page.getByRole('button', { name: 'Actualizar' });
    const reloaded = page.waitForEvent('load');
    await update.click();
    await reloaded;
    await expect(page.getByLabel('Código de invitación')).toBeVisible();
    await expect(update).toHaveCount(0);
  } finally {
    await server.close();
  }
});
