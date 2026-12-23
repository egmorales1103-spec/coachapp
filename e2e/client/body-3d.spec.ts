import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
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

const savedPaths = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    const names = await caches.keys();
    const requests = await Promise.all(names.map(async (name) => (await caches.open(name)).keys()));
    return requests.flat().map(({ url }) => new URL(url).pathname);
  });

const isEngine = (path: string) => /engine-.*\.js$/.test(path);
const isBody = (path: string) => /\/body-.*\.glb$/.test(path);
const QUIET_LIMIT = 30_000;

test('sin haber abierto Cuerpo, el 3D y los ejercicios funcionan sin internet', async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await enterWithLink(page);
  await waitForWorker(page);
  await expect
    .poll(async () => (await savedPaths(page)).filter((path) => path.endsWith('.glb')).length, {
      timeout: QUIET_LIMIT,
    })
    .toBe(16);
  const saved = await savedPaths(page);
  expect(saved.filter(isEngine)).toHaveLength(1);
  expect(saved.filter(isBody)).toHaveLength(1);
  await context.setOffline(true);
  await page.reload();
  await openSection(page, 'Cuerpo');
  await expect(page.locator('[data-ready="true"] canvas')).toBeVisible({ timeout: 20_000 });
  await openSection(page, 'Rutinas');
  await page.getByRole('link', { name: /Pierna y glúteo/ }).click();
  await page.getByRole('button', { name: /Sentadilla con barra/ }).click();
  await expect(page.locator('dialog [data-ready="true"] canvas')).toBeVisible({ timeout: 20_000 });
  await context.setOffline(false);
});

for (const [name, connection] of [
  ['con ahorro de datos', { saveData: true, effectiveType: '4g' }],
  ['con conexión lenta', { saveData: false, effectiveType: '3g' }],
] as const) {
  test(`${name} no se baja el motor ni el modelo hasta abrir Cuerpo`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.addInitScript((hints) => {
      Object.defineProperty(navigator, 'connection', { value: hints });
    }, connection);
    await enterWithLink(page);
    await waitForWorker(page);
    await page.waitForTimeout(12_000);
    const before = await savedPaths(page);
    expect(before.filter((path) => isEngine(path) || path.endsWith('.glb'))).toEqual([]);
    await openSection(page, 'Cuerpo');
    await expect(page.locator('[data-ready="true"] canvas')).toBeVisible({ timeout: 20_000 });
    await expect
      .poll(async () => (await savedPaths(page)).filter((path) => isEngine(path) || isBody(path)))
      .toHaveLength(2);
  });
}
