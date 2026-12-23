import { statSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { inviteWithLink } from '../support/coach-steps';
import { stage } from './body-tour';
import { captureFolder } from './captures';
import { enterAsClient, openSection, test } from './world';

const CLIENT = 'Clienta Ficticia Rojas';
const MAX_VIDEO_BYTES = 5_000_000;

test('graba el cuerpo: girar, tocar un músculo y abrir la sentadilla', async ({
  world: { coach, consoleWatch },
  browser,
  page,
  viewport,
}, { project }) => {
  if (!viewport) throw new Error('Falta el tamaño de pantalla');
  await coach.createClient(CLIENT);
  await coach.openContact(CLIENT);
  const { link } = await inviteWithLink(coach.page);
  consoleWatch.watch(page, 'cliente');
  await enterAsClient(page, link, consoleWatch);
  const context = await browser.newContext({
    ...project.use,
    storageState: await page.context().storageState({ indexedDB: true }),
    recordVideo: { dir: test.info().outputDir, size: viewport },
  });
  const recorded = await context.newPage();
  consoleWatch.watch(recorded, 'grabación');
  await recorded.goto(new URL('/', link).href);
  await openSection(recorded, 'Cuerpo');
  const canvas = stage(recorded);
  await expect(canvas).toBeVisible({ timeout: 60_000 });
  await recorded.waitForTimeout(1200);
  const box = await canvas.boundingBox();
  if (!box) throw new Error('Falta el lienzo');
  const middle = { x: box.x + box.width / 2, y: box.y + box.height * 0.45 };
  for (const direction of [1, -1]) {
    await recorded.mouse.move(middle.x - direction * box.width * 0.3, middle.y);
    await recorded.mouse.down();
    await recorded.mouse.move(middle.x + direction * box.width * 0.3, middle.y, { steps: 50 });
    await recorded.waitForTimeout(150);
    await recorded.mouse.up();
    await recorded.waitForTimeout(700);
  }
  await recorded.getByRole('button', { name: 'Frente' }).click();
  await recorded.waitForTimeout(1300);
  await recorded.mouse.click(box.x + box.width / 2 - box.height * 0.055, box.y + box.height * 0.55);
  await expect(recorded.getByRole('heading', { level: 1, name: 'Cuádriceps' })).toBeVisible();
  await recorded.mouse.move(box.x + 4, box.y + 4);
  await recorded.waitForTimeout(2000);
  await recorded.getByRole('main').getByText('Sentadilla con barra', { exact: true }).click();
  await expect(recorded.getByRole('slider', { name: 'Avance del movimiento' })).toBeVisible();
  await recorded.waitForTimeout(6500);
  const video = recorded.video();
  await context.close();
  const file = join(captureFolder(project.name), 'cuerpo.webm');
  await video?.saveAs(file);
  expect(statSync(file).size).toBeLessThan(MAX_VIDEO_BYTES);
});
