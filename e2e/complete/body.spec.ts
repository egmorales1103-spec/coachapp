import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { MUSCLES } from '../../src/shared/platform/muscles';
import {
  assignTemplate,
  createRoutine,
  inviteWithLink,
  publishNaming,
} from '../support/coach-steps';
import { type BodySurface, touchEveryMuscle, visitFromList } from './body-tour';
import { capture } from './captures';
import { enterAsClient, openSection, test, watch } from './world';

const CLIENT = 'Clienta Ficticia Rojas';

const HIDDEN_UNDER_OTHERS = 'Romboides';

async function visitEveryMuscle(surface: BodySurface): Promise<void> {
  expect(await touchEveryMuscle(surface)).toEqual([HIDDEN_UNDER_OTHERS]);
  const hidden = MUSCLES.find(({ name }) => name === HIDDEN_UNDER_OTHERS);
  if (!hidden) throw new Error('Falta el músculo cubierto');
  await visitFromList(surface, hidden);
}

const headingOrNull = async (page: Page, level: number, resting: string) => {
  const text = await page.getByRole('main').getByRole('heading', { level }).first().textContent();
  return text === resting ? null : text;
};

test('el cliente toca los 29 músculos y abre un ejercicio de cada uno', async ({
  world: { coach, problems },
  page,
}, { project }) => {
  test.setTimeout(900_000);
  await createRoutine(coach, 'Fuerza inicial');
  await coach.createClient(CLIENT);
  await assignTemplate(coach, 'Rutinas', CLIENT);
  await coach.openContact(CLIENT);
  await publishNaming(coach.page);
  const { link } = await inviteWithLink(coach.page);
  watch(page, problems);
  await enterAsClient(page, link);
  await openSection(page, 'Cuerpo');
  await visitEveryMuscle({
    page,
    isTouch: project.name === 'celular',
    chosenMuscle: () => headingOrNull(page, 1, 'Cuerpo'),
    chooseFromList: (name) =>
      page
        .getByRole('main')
        .getByRole('link', { name: new RegExp(`^${name}`) })
        .click(),
    openExercise: ({ name }) => page.getByRole('main').getByText(name, { exact: true }).click(),
    closeExercise: async () => {
      await page.getByRole('dialog').getByRole('button', { name: 'Cerrar' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();
    },
    leaveMuscle: () => page.getByRole('link', { name: 'Cuerpo' }).first().click(),
    capture: (name) => capture(page, project.name, `cliente-${name}`),
  });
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
  await visitEveryMuscle({
    page,
    isTouch: false,
    chosenMuscle: async () =>
      (await panel.isVisible()) ? panel.getByRole('heading', { level: 2 }).textContent() : null,
    chooseFromList: (name) =>
      page
        .getByRole('navigation', { name: 'Músculos' })
        .getByRole('button', { name: new RegExp(`^${name}`) })
        .click(),
    openExercise: ({ name }) => panel.getByRole('button', { name: new RegExp(`^${name}`) }).click(),
    closeExercise: async () => {},
    leaveMuscle: () => page.getByRole('button', { name: 'Cerrar y ver todo el cuerpo' }).click(),
    capture: (name) => capture(page, project.name, `coach-${name}`),
  });
});
