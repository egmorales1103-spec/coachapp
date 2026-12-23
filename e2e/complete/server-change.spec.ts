import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import {
  assignTemplate,
  button,
  createRoutine,
  inviteWithLink,
  publishNaming,
} from '../support/coach-steps';
import { PlatformServerProcess } from '../support/platform-server';
import { capture } from './captures';
import { ServerRecords } from './server-records';
import { enterAsClient, openSection, test } from './world';

const CLIENT = 'Clienta Ficticia Rojas';
const UNCONFIRMED_TITLE = `El retiro de ${CLIENT} quedó sin confirmar`;

test('un retiro sin enviar queda sin confirmar al cambiar de servidor y sale al volver', async ({
  world: { folder, server: first, coach, consoleWatch },
  page,
}, { project }) => {
  test.skip(project.name === 'celular', 'La app del coach es de escritorio');
  const secondFolder = join(folder, 'servidor-nuevo');
  mkdirSync(secondFolder);
  const second = new PlatformServerProcess(secondFolder);
  const [oldRecords, newRecords] = [
    new ServerRecords(join(folder, 'servidor')),
    new ServerRecords(secondFolder),
  ];
  const reopenWith = async (server: PlatformServerProcess) => {
    await coach.close();
    await coach.open(server);
    await coach.unlock();
  };
  consoleWatch.watch(page, 'cliente');

  await createRoutine(coach, 'Fuerza inicial');
  await coach.createClient(CLIENT);
  await assignTemplate(coach, 'Rutinas', CLIENT);
  await coach.openContact(CLIENT);
  await publishNaming(coach.page);
  const { link } = await inviteWithLink(coach.page);
  await enterAsClient(page, link, consoleWatch);
  await openSection(page, 'Cuenta');
  await page.getByRole('button', { name: /^Pedir que borren mis datos/ }).click();
  await page.getByRole('button', { name: 'Pedir el borrado' }).click();
  await expect(page.getByText(/Falta que tu coach lo cumpla/)).toBeVisible();
  await coach.synchronize();
  await expect(coach.page.getByText(/pidió (que )?borr/i).first()).toBeVisible();
  const uid = oldRecords.uidOf(CLIENT);

  try {
    await page.goto('about:blank');
    await first.stop();
    await button(coach.page, 'Revocar acceso').first().click();
    await button(coach.page, 'Revocar y borrar lo publicado').click();
    await expect(coach.page.getByText('Retiro pendiente', { exact: true })).toBeVisible();

    await second.start();
    await reopenWith(second);
    await button(coach.page, 'Usar la conexión nueva').first().click();
    const dialog = coach.page.getByRole('dialog');
    await expect(dialog.getByText(/quedan anotados como sin confirmar/)).toBeVisible();
    await capture(coach.page, project.name, 'coach-cambio-confirmar');
    await dialog.getByRole('button', { name: 'Usar la conexión nueva' }).click();
    await expect(coach.page.getByText(UNCONFIRMED_TITLE)).toBeVisible();
    await capture(coach.page, project.name, 'coach-cambio-inicio');
    await coach.goTo('Actividad');
    await expect(coach.page.getByText(UNCONFIRMED_TITLE)).toBeVisible();
    await capture(coach.page, project.name, 'coach-cambio-actividad');
    await coach.openContact(CLIENT);
    await expect(coach.page.getByText('Retiro sin confirmar', { exact: true })).toBeVisible();
    await expect(coach.page.getByText('Acceso revocado', { exact: true })).toBeHidden();
    await expect(coach.page.getByText(/sus datos pueden seguir ahí/)).toBeVisible();
    await capture(coach.page, project.name, 'coach-cambio-ficha');
    expect(newRecords.isRevoked(uid)).toBe(false);

    await button(coach.page, 'Dejar de avisar').click();
    const dismissal = coach.page.getByRole('dialog');
    await expect(dismissal.getByText(/^No pudimos confirmar que perdió el acceso/)).toBeVisible();
    await capture(coach.page, project.name, 'coach-cambio-dejar-de-avisar');
    await dismissal.getByRole('button', { name: 'Dejar de avisar' }).click();
    await expect(coach.page.getByText(UNCONFIRMED_TITLE)).toBeHidden();
    await expect(coach.page.getByText('Retiro sin confirmar', { exact: true })).toBeVisible();
    await expect(coach.page.getByText(/Dejaste de recibir avisos/)).toBeVisible();
    await capture(coach.page, project.name, 'coach-cambio-sin-avisos');
    for (const section of ['Inicio', 'Actividad']) {
      await coach.goTo(section);
      await expect(coach.page.getByRole('heading', { level: 1, name: section })).toBeVisible();
      await expect(coach.page.getByText(UNCONFIRMED_TITLE)).toBeHidden();
      await expect(coach.page.getByText(/pidió que borrés sus datos/)).toBeHidden();
    }

    await first.start();
    expect(oldRecords.countsOf(uid)).toMatchObject({ clients: 1, sessions: 1 });
    await page.goto(new URL('/', link).href);
    await expect(page.getByRole('heading', { name: 'Hoy', level: 1 })).toBeVisible();
    await page.goto('about:blank');

    await reopenWith(first);
    await expect.poll(() => oldRecords.isRevoked(uid)).toBe(true);
    await expect
      .poll(() => oldRecords.countsOf(uid))
      .toEqual({ clients: 0, sessions: 0, invitations: 0, events: 0 });
    await coach.openContact(CLIENT);
    await expect(coach.page.getByText('Acceso revocado', { exact: true })).toBeVisible();
    await expect(coach.page.getByText(UNCONFIRMED_TITLE)).toBeHidden();
  } finally {
    await second.stop();
  }
});
