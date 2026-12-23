import { chromium, expect, type Page, test } from '@playwright/test';

const READY = '[data-ready="true"]';

async function open(page: Page, query = ''): Promise<void> {
  await page.goto(`/${query}`);
  await page.locator(READY).first().waitFor({ timeout: 30_000 });
}

async function chestPoint(page: Page): Promise<{ x: number; y: number }> {
  const box = await page.locator('canvas').boundingBox();
  if (!box) throw new Error('No hay lienzo');
  const isCompact = box.width <= 520;
  const down = isCompact ? 68 + (box.height * 0.97 - 68) * 0.24 : box.height * 0.25;
  return { x: box.x + box.width / 2 - box.height * 0.045, y: box.y + down };
}

const announced = (page: Page) => page.getByRole('status');
const readStage = (page: Page) => page.evaluate(() => window.readStage());

test('tocar elige, tocar otra vez vuelve', async ({ page, isMobile }) => {
  await open(page);
  const { x, y } = await chestPoint(page);
  const touch = () => (isMobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  await touch();
  await expect(announced(page)).toHaveText('Pectoral mayor, resaltado en el cuerpo');
  await page.waitForTimeout(1200);
  const dot = await page.locator('[class*="labelDot"]').boundingBox();
  if (!dot) throw new Error('Falta la marca del músculo');
  if (isMobile) await page.touchscreen.tap(dot.x + 3, dot.y + 3);
  else await page.mouse.click(dot.x + 3, dot.y + 3);
  await expect(announced(page)).toHaveText('');
});

test('arrastrar gira y no elige', async ({ page, isMobile }) => {
  test.skip(isMobile, 'El arrastre con dedo se cubre en las pruebas de gestos');
  await open(page);
  const { x, y } = await chestPoint(page);
  await page.mouse.move(x - 300, y);
  await page.mouse.down();
  await page.mouse.move(x + 420, y, { steps: 14 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Espalda' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(announced(page)).toHaveText('');
  await page.getByRole('button', { name: 'Ver todo' }).click();
  await expect(page.getByRole('button', { name: 'Ver todo' })).toHaveCount(0);
});

test('el teclado gira, acerca y vuelve con Escape', async ({ page }) => {
  await open(page, '?musculo=biceps-brachii');
  await page.getByRole('slider', { name: /Cuerpo en 3D/ }).focus();
  for (let press = 0; press < 12; press += 1) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('+');
  await page.keyboard.press('Escape');
  await expect(announced(page)).toHaveText('');
});

test('en reposo no dibuja', async ({ page }) => {
  await open(page);
  await page.waitForTimeout(1500);
  const before = await readStage(page);
  await page.waitForTimeout(800);
  expect((await readStage(page))?.frames).toBe(before?.frames);
});

test('se recupera cuando el equipo pierde el contexto gráfico', async ({ page }) => {
  await open(page, '?musculo=quadriceps');
  await page.evaluate(() => {
    const restore = window.loseStage();
    window.setTimeout(restore, 700);
  });
  await expect(page.getByText('Recuperando la vista 3D…')).toBeVisible();
  await expect(page.getByText('Recuperando la vista 3D…')).toHaveCount(0);
  const { x, y } = await chestPoint(page);
  const before = (await readStage(page))?.frames ?? 0;
  await page.mouse.move(x, y);
  await page.getByRole('button', { name: 'Acercar' }).click();
  await expect.poll(async () => (await readStage(page))?.frames ?? 0).toBeGreaterThan(before);
});

test('montar y desmontar no acumula memoria gráfica', async ({ page }) => {
  await open(page);
  const first = await readStage(page);
  const toggle = page.getByRole('button', { name: 'Montar o desmontar' });
  for (let round = 0; round < 4; round += 1) {
    await toggle.click();
    await expect(page.locator('canvas')).toHaveCount(0);
    await toggle.click();
    await page.locator(READY).first().waitFor();
  }
  const last = await readStage(page);
  expect(last?.geometries).toBe(first?.geometries);
  expect(last?.textures).toBe(first?.textures);
});

test('el ejercicio se pausa, cambia de vista y avanza a mano', async ({ page }) => {
  await open(page, '?ejercicio=sentadilla-barra');
  const time = page.getByRole('slider', { name: 'Avance del movimiento' });
  const start = await time.inputValue();
  await expect.poll(() => time.inputValue()).not.toBe(start);
  await page.getByRole('button', { name: 'Lado' }).click();
  await expect(page.getByRole('button', { name: 'Lado' })).toHaveAttribute('aria-pressed', 'true');
  await time.fill('1');
  await expect(page.getByRole('button', { name: 'Reproducir' })).toBeVisible();
  await page.waitForTimeout(300);
  expect(Number(await time.inputValue())).toBe(1);
  await page.getByRole('button', { name: '0,25×' }).click();
  await page.getByRole('button', { name: 'Reproducir' }).click();
  await expect.poll(async () => Number(await time.inputValue())).toBeGreaterThan(1);
});

test.describe('con movimiento reducido', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('el ejercicio arranca en pausa y salta entre posiciones', async ({ page }) => {
    await open(page, '?ejercicio=sentadilla-barra');
    const time = page.getByRole('slider', { name: 'Avance del movimiento' });
    expect(Number(await time.inputValue())).toBe(0);
    await page.getByRole('button', { name: 'Posición siguiente' }).click();
    expect(Number(await time.inputValue())).toBeGreaterThan(0);
    await expect(page.getByRole('button', { name: 'Reproducir' })).toBeVisible();
  });
});

test('los créditos se abren y nombran la licencia', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Créditos' }).click();
  await expect(page.getByText('BodyParts3D, Copyright©')).toBeVisible();
});

test('sin WebGL queda el mapa plano, con músculos que se tocan', async ({ baseURL }) => {
  const browser = await chromium.launch({
    channel: process.env.NAVEGADOR_E2E ?? 'chrome',
    args: ['--disable-gpu', '--disable-3d-apis'],
  });
  try {
    const page = await browser.newPage();
    await page.goto(baseURL ?? '');
    const thighs = page.locator('fieldset path[data-muscle="quadriceps"]').first();
    const box = await thighs.boundingBox();
    if (!box) throw new Error('Falta el cuádriceps en el mapa plano');
    await page.mouse.click(box.x + box.width * 0.16, box.y + box.height * 0.45);
    await expect(announced(page)).toHaveText('Cuádriceps');
    await expect(page.getByRole('button', { name: 'Cuádriceps' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  } finally {
    await browser.close();
  }
});

const LOST_LIMIT = 15_000;

async function loseForever(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.loseStage();
  });
}

test('si el contexto no vuelve, «Probar 3D» dibuja de nuevo', async ({ page }) => {
  await open(page);
  await loseForever(page);
  const retry = page.getByRole('button', { name: 'Probar 3D' });
  await retry.click({ timeout: LOST_LIMIT });
  await expect(page.locator(`${READY} canvas`)).toBeVisible();
  await expect.poll(async () => (await readStage(page))?.frames ?? 0).toBeGreaterThan(0);
  expect((await readStage(page))?.triangles).toBeGreaterThan(10_000);
  const { x, y } = await chestPoint(page);
  await page.mouse.click(x, y);
  await expect(announced(page)).toHaveText('Pectoral mayor, resaltado en el cuerpo');
});

test('si al reintentar tampoco abre, vuelve la vista plana', async ({ page }) => {
  await open(page);
  await loseForever(page);
  const retry = page.getByRole('button', { name: 'Probar 3D' });
  await retry.waitFor({ timeout: LOST_LIMIT });
  await page.evaluate(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await retry.click();
  await expect(retry).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);
});

test('al abrir se puede desplazar la página, y al acercar el dedo gira el cuerpo', async ({
  page,
}) => {
  await open(page);
  const touchAction = () =>
    page
      .locator('[class*="canvasHost"]')
      .evaluate((element) => getComputedStyle(element).touchAction);
  await expect.poll(touchAction).toBe('pan-y');
  await page.getByRole('button', { name: 'Acercar' }).click();
  await expect.poll(touchAction).toBe('none');
  await page.getByRole('button', { name: 'Ver todo' }).click();
  await expect.poll(touchAction).toBe('pan-y');
  await page.setViewportSize({ width: 700, height: 420 });
  await expect.poll(touchAction).toBe('pan-y');
});

test('el mouse quieto no deja dos nombres a la vez', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Es del mouse');
  await open(page);
  const { x, y } = await chestPoint(page);
  await page.mouse.move(x, y);
  await expect(page.locator('[class*="labelHover"]')).toHaveAttribute('data-shown', 'true');
  await page.mouse.click(x, y);
  await expect(page.locator('[class*="labelName"]')).toHaveAttribute('data-shown', 'true');
  await expect(page.locator('[class*="labelHover"]')).toHaveAttribute('data-shown', 'false');
});

test('tras «Probar de nuevo» el ejercicio conserva pausa y velocidad', async ({ page }) => {
  await open(page, '?ejercicio=sentadilla-barra');
  await page.getByRole('button', { name: '0,25×' }).click();
  await page.getByRole('button', { name: 'Pausar' }).click();
  await loseForever(page);
  const retry = page.getByRole('button', { name: 'Probar de nuevo' });
  await retry.waitFor({ timeout: LOST_LIMIT });
  await expect(page.getByRole('button', { name: 'Créditos' })).toBeVisible();
  await expect(page.locator('path[data-role="secondary"][fill^="url("]').first()).toBeAttached();
  await retry.click();
  await page.locator(READY).first().waitFor();
  const time = page.getByRole('slider', { name: 'Avance del movimiento' });
  const paused = await time.inputValue();
  await page.waitForTimeout(500);
  expect(await time.inputValue()).toBe(paused);
  await page.getByRole('button', { name: 'Reproducir' }).click();
  await page.waitForTimeout(1200);
  const advanced = Number(await time.inputValue()) - Number(paused);
  expect(advanced).toBeGreaterThan(0.05);
  expect(advanced).toBeLessThan(0.7);
});

test('las licencias de terceros se leen desde los créditos', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Créditos' }).click();
  await page.getByRole('button', { name: 'Licencias de terceros' }).click();
  const dialog = page.getByRole('dialog', { name: 'Licencias de terceros' });
  await expect(dialog).toContainText('three.js authors');
  const text = dialog.locator('section');
  await expect(dialog.getByRole('button', { name: 'Cerrar' })).toBeFocused();
  await page.keyboard.press('PageDown');
  await expect.poll(() => text.evaluate((element) => element.scrollTop)).toBeGreaterThan(100);
  await page.keyboard.press('Home');
  await expect.poll(() => text.evaluate((element) => element.scrollTop)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Licencias de terceros' })).toBeFocused();
});
