import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import {
  assignTemplate,
  createRoutine,
  inviteWithLink,
  publishNaming,
} from '../support/coach-steps';
import { touchEveryMuscle } from './body-tour';
import { capture } from './captures';
import { enterAsClient, openSection, test } from './world';

const CLIENT = 'Clienta Ficticia Rojas';

const headingOrNull = async (page: Page, level: number, resting: string) => {
  const text = await page.getByRole('main').getByRole('heading', { level }).first().textContent();
  return text === resting ? null : text;
};

test('el cliente toca los 29 músculos y abre un ejercicio de cada uno', async ({
  world: { coach, consoleWatch },
  page,
}, { project }) => {
  test.setTimeout(900_000);
  await createRoutine(coach, 'Fuerza inicial');
  await coach.createClient(CLIENT);
  await assignTemplate(coach, 'Rutinas', CLIENT);
  await coach.openContact(CLIENT);
  await publishNaming(coach.page);
  const { link } = await inviteWithLink(coach.page);
  consoleWatch.watch(page, 'cliente');
  await enterAsClient(page, link, consoleWatch);
  await openSection(page, 'Cuerpo');
  const missing = await touchEveryMuscle({
    page,
    isTouch: project.name === 'celular',
    chosenMuscle: () => headingOrNull(page, 1, 'Cuerpo'),
    openExercise: ({ name }) => page.getByRole('main').getByText(name, { exact: true }).click(),
    closeExercise: async () => {
      await page.getByRole('dialog').getByRole('button', { name: 'Cerrar' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();
    },
    leaveMuscle: () => page.getByRole('link', { name: 'Cuerpo' }).first().click(),
    capture: (name) => capture(page, project.name, `cliente-${name}`),
  });
  expect(missing).toEqual([]);
});

test('el coach toca los 29 músculos y abre un ejercicio de cada uno', async ({ world: { coach } }, {
  project,
}) => {
  test.skip(project.name === 'celular', 'La app del coach es de escritorio');
  test.setTimeout(900_000);
  await coach.resize(1366, 768);
  await coach.goTo('Cuerpo');
  const { page } = coach;
  const panel = page.getByRole('complementary', { name: 'Ejercicios' });
  const missing = await touchEveryMuscle({
    page,
    isTouch: false,
    chosenMuscle: async () =>
      (await panel.isVisible()) ? panel.getByRole('heading', { level: 2 }).textContent() : null,
    openExercise: ({ name }) => panel.getByRole('button', { name: new RegExp(`^${name}`) }).click(),
    closeExercise: async () => {},
    leaveMuscle: () => page.getByRole('button', { name: 'Cerrar y ver todo el cuerpo' }).click(),
    capture: (name) => capture(page, project.name, `coach-${name}`),
  });
  expect(missing).toEqual([]);
});
