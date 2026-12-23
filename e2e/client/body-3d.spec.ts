import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { enterWithLink, expect, openSection, test, waitForWorker } from './client-test';

const ASSETS = join(import.meta.dirname, '..', '..', 'dist-plataforma', 'client', 'assets');
const hasModels = readdirSync(ASSETS).some((file) => /^body-.*\.glb$/.test(file));

test.skip(!hasModels, 'Esta compilación no trae modelos 3D');

test('el cuerpo en 3D se descarga al abrirlo y después funciona sin internet', async ({
  page,
  context,
}) => {
  await enterWithLink(page);
  await waitForWorker(page);
  await page.reload();
  const savedModels = () =>
    page.evaluate(async () => {
      if (!(await caches.has('coachdesk-modelos-3d'))) return [];
      const saved = await (await caches.open('coachdesk-modelos-3d')).keys();
      return saved.map(({ url }) => new URL(url).pathname);
    });
  expect(await savedModels()).toEqual([]);
  await openSection(page, 'Cuerpo');
  await expect(page.locator('canvas')).toBeVisible();
  await expect.poll(savedModels).toHaveLength(1);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('[data-ready="true"] canvas')).toBeVisible({ timeout: 20_000 });
  await context.setOffline(false);
});

test('el motor 3D queda guardado sin haber abierto el cuerpo, y los modelos no', async ({
  page,
}) => {
  await enterWithLink(page);
  await waitForWorker(page);
  const saved = () =>
    page.evaluate(async () => {
      const names = await caches.keys();
      const requests = await Promise.all(
        names.map(async (name) => (await caches.open(name)).keys()),
      );
      return requests.flat().map(({ url }) => new URL(url).pathname);
    });
  await expect
    .poll(async () => (await saved()).some((path) => /engine-.*\.js$/.test(path)))
    .toBe(true);
  expect((await saved()).filter((path) => path.endsWith('.glb'))).toEqual([]);
});
