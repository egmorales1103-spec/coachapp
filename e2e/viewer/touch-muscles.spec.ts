import { expect, type Page, test } from '@playwright/test';
import { MUSCLES, type MuscleId } from '../../src/shared/platform/muscles';

type Side = 'Frente' | 'Espalda';
type Layer = 'Superficial' | 'Profunda';
type Spot = readonly [acrossByHeight: number, downByHeight: number];

const TOP_SHARE = 0.05;
const COMPACT_WIDTH = 520;
const COMPACT_BOTTOM_SHARE = 0.03;
const CONTROLS = 68;
const TRAVEL_MS = 1100;

const SPOTS: readonly {
  layer: Layer;
  side: Side;
  muscles: Partial<Record<MuscleId, Spot>>;
}[] = [
  {
    layer: 'Superficial',
    side: 'Frente',
    muscles: {
      'deltoid-anterior': [0.094, 0.208],
      'pectoralis-major': [0.053, 0.229],
      'biceps-brachii': [0.115, 0.27],
      obliques: [0.053, 0.374],
      'rectus-abdominis': [0.011, 0.374],
      brachioradialis: [0.146, 0.39],
      'forearm-flexors': [0.115, 0.395],
      quadriceps: [0.053, 0.644],
      adductors: [0.011, 0.561],
      'tibialis-anterior': [0.053, 0.83],
    },
  },
  {
    layer: 'Superficial',
    side: 'Espalda',
    muscles: {
      'trapezius-upper': [0.011, 0.146],
      'trapezius-middle': [0.011, 0.167],
      'trapezius-lower': [0.032, 0.229],
      'deltoid-posterior': [0.094, 0.208],
      'triceps-brachii': [0.115, 0.291],
      'latissimus-dorsi': [0.032, 0.353],
      'forearm-extensors': [0.136, 0.416],
      'gluteus-maximus': [0.053, 0.499],
      hamstrings: [0.032, 0.644],
      gastrocnemius: [0.053, 0.789],
    },
  },
  {
    layer: 'Profunda',
    side: 'Frente',
    muscles: {
      'deltoid-lateral': [0.115, 0.188],
      'serratus-anterior': [0.074, 0.229],
      brachialis: [0.115, 0.312],
    },
  },
  {
    layer: 'Profunda',
    side: 'Espalda',
    muscles: {
      rhomboids: [0.011, 0.188],
      infraspinatus: [0.074, 0.208],
      'teres-major': [0.053, 0.25],
      'erector-spinae': [0.032, 0.353],
      'gluteus-medius': [0.074, 0.457],
      soleus: [0.053, 0.83],
    },
  },
];

async function touch(page: Page, [across, down]: Spot, isMobile: boolean): Promise<void> {
  const box = await page.locator('canvas').boundingBox();
  if (!box) throw new Error('No hay lienzo');
  const isCompact = box.width <= COMPACT_WIDTH;
  const top = isCompact ? CONTROLS : box.height * TOP_SHARE;
  const bottom = isCompact ? box.height * COMPACT_BOTTOM_SHARE : CONTROLS;
  const figure = box.height - top - bottom;
  const x = box.x + box.width / 2 + across * figure;
  const y = box.y + top + down * figure;
  await (isMobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
}

test('la tabla de toques cubre los 29 músculos', () => {
  const covered = SPOTS.flatMap(({ muscles }) => Object.keys(muscles));
  expect(covered.sort()).toEqual(MUSCLES.map(({ id }) => id).sort());
});

for (const { layer, side, muscles } of SPOTS) {
  test(`capa ${layer}, ${side}: cada músculo se elige con un toque`, async ({ page, isMobile }) => {
    test.setTimeout(120_000);
    await page.goto('/');
    await page.locator('[data-ready="true"]').waitFor({ timeout: 30_000 });
    await page.getByRole('button', { name: layer }).click();
    await page.getByRole('button', { name: side }).click();
    await expect(page.getByRole('button', { name: layer })).toHaveAttribute('aria-pressed', 'true');
    for (const [id, spot] of Object.entries(muscles)) {
      const name = MUSCLES.find((muscle) => muscle.id === id)?.name;
      await page.waitForTimeout(TRAVEL_MS);
      await touch(page, spot, isMobile);
      await expect
        .soft(page.getByRole('status'), name)
        .toHaveText(`${name}, resaltado en el cuerpo`);
      await page.getByRole('button', { name: side }).click();
    }
  });
}

test('la capa se cambia con el teclado', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-ready="true"]').waitFor({ timeout: 30_000 });
  const deep = page
    .getByRole('group', { name: 'Capa de músculos' })
    .getByRole('button', { name: 'Profunda' });
  await deep.focus();
  await page.keyboard.press('Enter');
  await expect(deep).toHaveAttribute('aria-pressed', 'true');
});
