import { expect, type Page, test } from '@playwright/test';
import { anglesFor } from '../../src/body/logic/exercise-angles';
import { EXERCISES } from '../../src/shared/platform/exercises';

const DEGREE = Math.PI / 180;
const THREE_QUARTERS = [-150, -135, -120, -60, -45, -30].flatMap((azimuth) =>
  [8, 18, 28].map((elevation) => ({ azimuth: azimuth * DEGREE, elevation: elevation * DEGREE })),
);
const COVERED_MUSCLE_PIXELS = 40;
const CLOSE_TO_BEST = 0.85;
const LEAST_PER_MUSCLE = 0.15;
const BRIGHT = 62;
const ABOVE_BACKGROUND = 48;

async function open(page: Page, exerciseId: string): Promise<void> {
  await page.goto(`/?ejercicio=${exerciseId}`);
  await page.locator('[data-ready="true"]').waitFor({ timeout: 30_000 });
}

test('cada ejercicio abre donde se ven sus músculos principales', async ({ page, isMobile }) => {
  test.skip(isMobile, 'El ángulo no depende de la pantalla');
  test.setTimeout(240_000);
  for (const { id } of EXERCISES) {
    await open(page, id);
    const opening = anglesFor(id, { cameras: [], equipment: [] }).free;
    const [seen = {}, ...others] = await page.evaluate(
      ([exercise, angles]) => window.measureVisibility(exercise, angles),
      [id, [opening, ...THREE_QUARTERS]] as const,
    );
    const best = Object.keys(seen)
      .map((muscle) => ({
        muscle,
        pixels: Math.max(...[seen, ...others].map((view) => view[muscle] ?? 0)),
      }))
      .filter(({ pixels }) => pixels >= COVERED_MUSCLE_PIXELS);
    expect(best.length, id).toBeGreaterThan(0);
    const score = (view: Readonly<Record<string, number>>) =>
      best.reduce((sum, { muscle, pixels }) => sum + Math.sqrt((view[muscle] ?? 0) / pixels), 0);
    expect.soft(score(seen) / Math.max(...others.map(score)), id).toBeGreaterThan(CLOSE_TO_BEST);
    for (const { muscle, pixels } of best) {
      expect
        .soft((seen[muscle] ?? 0) / pixels, `${id}: ${muscle}`)
        .toBeGreaterThan(LEAST_PER_MUSCLE);
    }
  }
});

interface Area {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

type PixelKind = 'bright' | 'content' | 'highlighted';

const WHOLE: Area = { left: 0, right: 1, top: 0, bottom: 1 };

async function findPixels(page: Page, kind: PixelKind, area: Area) {
  const image = (await page.locator('canvas').screenshot()).toString('base64');
  return page.evaluate(
    async ([data, wanted, { left, right, top, bottom }, bright]) => {
      const bitmap = await createImageBitmap(
        new Blob([Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))]),
      );
      const { width, height } = bitmap;
      const context = new OffscreenCanvas(width, height).getContext('2d');
      if (!context) throw new Error('No se pudo leer la captura');
      context.drawImage(bitmap, 0, 0);
      const { data: pixels } = context.getImageData(0, 0, width, height);
      let count = 0;
      const box = { left: width, right: 0, top: height, bottom: 0 };
      for (let y = Math.ceil(top * height); y < bottom * height; y += 1) {
        for (let x = Math.ceil(left * width); x < right * width; x += 1) {
          const at = (y * width + x) * 4;
          const [red = 0, green = 0, blue = 0] = pixels.slice(at, at + 3);
          const isWanted =
            wanted === 'highlighted'
              ? green >= red && green > 80 && blue < green * 0.75
              : red >= bright;
          if (!isWanted) continue;
          count += 1;
          box.left = Math.min(box.left, x);
          box.right = Math.max(box.right, x);
          box.top = Math.min(box.top, y);
          box.bottom = Math.max(box.bottom, y);
        }
      }
      return {
        count,
        width: (box.right - box.left) / width,
        height: (box.bottom - box.top) / height,
      };
    },
    [image, kind, area, kind === 'content' ? ABOVE_BACKGROUND : BRIGHT] as const,
  );
}

test('el remo abre mostrando la espalda, que de frente no se ve', async ({ page }) => {
  await open(page, 'remo-barra');
  await page.getByRole('button', { name: 'Pausar' }).click();
  const opening = await findPixels(page, 'highlighted', WHOLE);
  await page.getByRole('button', { name: 'Frente', exact: true }).click();
  await page.waitForTimeout(1200);
  const front = await findPixels(page, 'highlighted', WHOLE);
  expect(opening.count).toBeGreaterThan(front.count * 3);
});

test('la figura llena su cuadro', async ({ page, isMobile }) => {
  await open(page, isMobile ? 'abdominal-crunch' : 'curl-mancuernas');
  await page.getByRole('button', { name: 'Pausar' }).click();
  if (isMobile) {
    const { width } = await findPixels(page, 'content', {
      left: 0,
      right: 1,
      top: 0.22,
      bottom: 0.85,
    });
    expect(width).toBeGreaterThan(0.7);
    expect(width).toBeLessThan(0.98);
  } else {
    const { height } = await findPixels(page, 'bright', {
      left: 0.3,
      right: 0.7,
      top: 0,
      bottom: 1,
    });
    expect(height).toBeGreaterThan(0.8);
  }
});

test('en celular los controles no pisan la figura ni el piso', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Es del celular');
  await page.goto('/');
  await page.locator('[data-ready="true"]').waitFor({ timeout: 30_000 });
  const canvas = await page.locator('canvas').boundingBox();
  const layers = await page.getByRole('group', { name: 'Capa de músculos' }).boundingBox();
  const sides = await page.getByRole('group', { name: 'Lado del cuerpo' }).boundingBox();
  if (!canvas || !layers || !sides) throw new Error('Falta un control');
  expect(sides.y).toBeGreaterThanOrEqual(canvas.y + canvas.height);
  const controlsShare = (layers.y + layers.height - canvas.y) / canvas.height;
  const beside = await findPixels(page, 'bright', {
    left: 0,
    right: 1,
    top: controlsShare,
    bottom: 1,
  });
  const figureHeight = await findPixels(page, 'bright', { ...WHOLE, left: 0.55, right: 0.65 });
  expect(beside.height).toBeGreaterThan(0.7);
  expect(figureHeight.height).toBeLessThan(1 - controlsShare);
});
