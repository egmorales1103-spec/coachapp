import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { parseManifest } from '../../src/body/logic/manifest';
import { EXERCISES, type Exercise } from '../../src/shared/platform/exercises';
import { MUSCLES, type Muscle, type MuscleId } from '../../src/shared/platform/muscles';

const ASSETS = join(import.meta.dirname, '..', '..', 'src', 'body-assets');
const TRAVEL_MS = 1100;
const GRID_PIXELS = 13;
const ATTEMPTS = 6;
const STATIONS = [
  { side: 'Frente', turns: 0 },
  { side: 'Frente', turns: 3 },
  { side: 'Espalda', turns: 0 },
  { side: 'Espalda', turns: 2 },
  { side: 'Frente', turns: 5 },
  { side: 'Frente', turns: 7 },
  { side: 'Frente', turns: 9 },
] as const;

type Station = (typeof STATIONS)[number];

interface Point {
  x: number;
  y: number;
}

interface Sample extends Point {
  name: string;
}

export interface BodySurface {
  page: Page;
  isTouch: boolean;
  chosenMuscle: () => Promise<string | null>;
  chooseFromList: (name: string) => Promise<void>;
  openExercise: (exercise: Exercise) => Promise<void>;
  closeExercise: () => Promise<void>;
  leaveMuscle: () => Promise<void>;
  capture: (name: string) => Promise<void>;
}

const readyExercises = (): ReadonlySet<string> => {
  const { exercises } = parseManifest(
    JSON.parse(readFileSync(join(ASSETS, 'manifest.json'), 'utf8')),
  );
  return new Set(
    [...exercises]
      .filter(([, { isReady, file }]) => isReady && existsSync(join(ASSETS, file)))
      .map(([id]) => id),
  );
};

export const stage = (page: Page) => page.locator('[data-ready="true"] canvas').first();
const slider = (page: Page) => page.getByRole('slider', { name: /^Cuerpo en 3D/ });

export async function turnBody(page: Page, { side, turns }: Station): Promise<void> {
  await page
    .getByRole('group', { name: 'Lado del cuerpo' })
    .getByRole('button', { name: side })
    .click();
  await page.waitForTimeout(TRAVEL_MS);
  if (turns === 0) return;
  await slider(page).focus();
  for (let turn = 0; turn < turns; turn += 1) {
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(TRAVEL_MS);
}

const readNames = (page: Page): Promise<Sample[]> =>
  stage(page).evaluate(async (canvas, step) => {
    const host = canvas.parentElement;
    const label = host?.parentElement?.querySelector<HTMLElement>('[class*="labelHover"]');
    if (!host || !label) throw new Error('Falta el visor del cuerpo');
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const { left, top, right, bottom } = canvas.getBoundingClientRect();
    const samples: Sample[] = [];
    const middle = (left + right) / 2;
    const reach = Math.min((right - left) / 2, (bottom - top) * 0.22);
    for (let y = top + step; y < Math.min(bottom, innerHeight); y += step) {
      for (let x = middle - reach; x < middle + reach; x += step) {
        if (!host.contains(document.elementFromPoint(x, y))) continue;
        host.dispatchEvent(
          new PointerEvent('pointermove', { clientX: x, clientY: y, pointerType: 'mouse' }),
        );
        await nextFrame();
        if (label.dataset.shown === 'true') samples.push({ x, y, name: label.textContent ?? '' });
      }
    }
    host.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
    return samples;
  }, GRID_PIXELS);

const isNear = (first: Point, second: Point): boolean =>
  Math.hypot(first.x - second.x, first.y - second.y) < GRID_PIXELS * 1.5;

function pointsOf(samples: readonly Sample[], name: string): Point[] {
  const own = samples.filter((sample) => sample.name === name);
  const support = (point: Point) => own.filter((other) => isNear(point, other)).length;
  return own.toSorted((first, second) => support(second) - support(first)).slice(0, ATTEMPTS);
}

async function touch({ page, isTouch }: BodySurface, { x, y }: Point): Promise<void> {
  if (isTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await page.waitForTimeout(400);
}

function exerciseFor(muscle: MuscleId, animated: ReadonlySet<string>): Exercise {
  const trains = (muscles: readonly MuscleId[]) => muscles.includes(muscle);
  const options = [
    ...EXERCISES.filter(({ primary }) => trains(primary)),
    ...EXERCISES.filter(({ secondary }) => trains(secondary)),
  ];
  const chosen = options.find(({ id }) => animated.has(id)) ?? options[0];
  if (!chosen) throw new Error(`Ningún ejercicio trabaja ${muscle}`);
  return chosen;
}

async function checkExercise(surface: BodySurface, exercise: Exercise, isAnimated: boolean) {
  const { page } = surface;
  await surface.openExercise(exercise);
  await expect(page.getByText('Cómo se hace')).toBeVisible();
  for (const step of exercise.steps) await expect(page.getByText(step)).toBeVisible();
  const progress = page.getByRole('slider', { name: 'Avance del movimiento' });
  if (isAnimated) {
    await expect(progress).toBeVisible({ timeout: 30_000 });
    const before = await progress.inputValue();
    await expect.poll(() => progress.inputValue(), { timeout: 30_000 }).not.toBe(before);
  } else {
    await expect(page.getByText(/todavía no tiene animación/i)).toBeVisible();
    await expect(progress).toBeHidden();
  }
}

async function visitMuscle(surface: BodySurface, muscle: MuscleId, animated: ReadonlySet<string>) {
  const { page } = surface;
  await page.waitForTimeout(TRAVEL_MS);
  await surface.capture(`musculo-${muscle}`);
  const exercise = exerciseFor(muscle, animated);
  await checkExercise(surface, exercise, animated.has(exercise.id));
  await page.waitForTimeout(TRAVEL_MS);
  await surface.capture(`ejercicio-${muscle}`);
  await surface.closeExercise();
}

export async function visitFromList(surface: BodySurface, muscle: Muscle): Promise<void> {
  const { page } = surface;
  await surface.chooseFromList(muscle.name);
  await expect(page.getByText(`${muscle.name}, resaltado en el cuerpo`)).toBeAttached();
  await visitMuscle(surface, muscle.id, readyExercises());
  await page.waitForTimeout(TRAVEL_MS);
  const mark = await page.locator('[class*="labelDot"]').first().boundingBox();
  if (!mark) throw new Error(`Falta la marca de ${muscle.name}`);
  await touch(surface, { x: mark.x + mark.width / 2, y: mark.y + mark.height / 2 });
  expect(await surface.chosenMuscle()).toBeNull();
}

export async function touchEveryMuscle(surface: BodySurface): Promise<string[]> {
  const { page } = surface;
  const animated = readyExercises();
  const pending = new Map<string, MuscleId>(MUSCLES.map(({ id, name }) => [name, id]));
  await expect(stage(page)).toBeVisible({ timeout: 60_000 });
  for (const station of STATIONS) {
    if (pending.size === 0) break;
    await turnBody(page, station);
    const samples = await readNames(page);
    let isPlaced = true;
    for (const name of new Set(samples.map((sample) => sample.name))) {
      const muscle = pending.get(name);
      if (!muscle) continue;
      for (const point of pointsOf(samples, name)) {
        if (!isPlaced) await turnBody(page, station);
        await touch(surface, point);
        const chosen = await surface.chosenMuscle();
        isPlaced = chosen === null;
        if (chosen === name) break;
        if (chosen !== null) await surface.leaveMuscle();
      }
      if ((await surface.chosenMuscle()) !== name) continue;
      await visitMuscle(surface, muscle, animated);
      await surface.leaveMuscle();
      pending.delete(name);
      isPlaced = false;
    }
  }
  return [...pending.keys()];
}
