import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import {
  ClientDevice,
  deletionRequest,
  mealCheckOf,
  planRequestOf,
  workoutOf,
} from '../support/client-device';
import { DesktopApp } from '../support/desktop-app';
import { PlatformServerProcess } from '../support/platform-server';
import { createTemporaryFolder, removeTemporaryFolder } from '../support/temporary-folder';

const CLIENT = 'Clienta Ficticia Rojas';

type World = {
  startServer: () => Promise<PlatformServerProcess>;
  installApp: (earlierCopyOf?: DesktopApp) => DesktopApp;
};

const it = test.extend<World & { folder: string }>({
  folder: async ({ browserName: _ }, use) => {
    const folder = createTemporaryFolder();
    await use(folder);
    removeTemporaryFolder(folder);
  },
  startServer: async ({ folder }, use) => {
    const servers: PlatformServerProcess[] = [];
    await use(async () => {
      const serverFolder = join(folder, `servidor-${servers.length}`);
      mkdirSync(serverFolder);
      const server = new PlatformServerProcess(serverFolder);
      servers.push(server);
      await server.start();
      return server;
    });
    await Promise.all(servers.map((server) => server.stop()));
  },
  installApp: async ({ folder }, use) => {
    const apps: DesktopApp[] = [];
    await use((earlierCopyOf) => {
      const appFolder = join(folder, `escritorio-${apps.length}`);
      mkdirSync(appFolder);
      const app = earlierCopyOf?.copyTo(appFolder) ?? new DesktopApp(appFolder);
      apps.push(app);
      return app;
    });
    await Promise.all(apps.map((app) => app.close()));
    expect(apps.flatMap(({ problems }) => problems)).toEqual([]);
  },
});

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });

async function createRoutine(app: DesktopApp, name: string): Promise<void> {
  const { page } = app;
  await app.goTo('Rutinas');
  await button(page, 'Crear rutina').first().click();
  await page.getByLabel('Nombre de la rutina').fill(name);
  await page.getByRole('searchbox').fill('press banca');
  await button(page, /Press de banca/)
    .first()
    .click();
  await page.getByLabel('Series de Press de banca').fill('3');
  await page.getByLabel('Repeticiones, mínimo de Press de banca').fill('8');
  await page.getByLabel('Repeticiones, máximo de Press de banca').fill('10');
  await page.getByLabel('Descanso en segundos de Press de banca').fill('90');
  await saveProgram(page);
}

async function createDiet(app: DesktopApp, name: string): Promise<void> {
  const { page } = app;
  await app.goTo('Dietas');
  await button(page, 'Crear dieta').first().click();
  await page.getByLabel('Nombre de la dieta').fill(name);
  await page.getByLabel('Comida', { exact: true }).fill('Desayuno');
  await page.getByLabel('Hora (opcional)').fill('730');
  await page.getByLabel('Indicaciones', { exact: true }).fill('Gallo pinto\nFruta');
  await expect(page.getByLabel('Hora (opcional)')).toHaveValue('07:30');
  await saveProgram(page);
}

async function saveProgram(page: Page): Promise<void> {
  await page.keyboard.press('Control+s');
  await expect(page.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible();
}

async function assignTemplate(app: DesktopApp, section: string, client: string): Promise<void> {
  await app.goTo(section);
  await button(app.page, /^Asignar/)
    .first()
    .click();
  const dialog = app.page.getByRole('dialog');
  await dialog.getByText(client).click();
  await expect(app.page.getByText(client).first()).toBeVisible();
}

async function publish(page: Page): Promise<void> {
  await button(page, /^Publicar/).click();
}

async function publishNaming(page: Page): Promise<void> {
  await publish(page);
  await page.getByRole('dialog').getByRole('textbox').fill('Coach Ficticio');
  await button(page, 'Guardar y publicar').click();
}

async function invite(page: Page): Promise<string> {
  await button(page, /^(Invitar|Generar otro código|Volver a invitar)/).click();
  const code = await page.getByLabel(/^Código/).inputValue();
  await expect(page.getByText('El código ya sirve')).toBeVisible();
  await button(page, 'Listo, ya lo copié').click();
  return code;
}

async function openNewInstallation(
  app: DesktopApp,
  server: PlatformServerProcess | null,
): Promise<void> {
  await app.open(server);
  await app.createPassword();
}

async function prepareClient(app: DesktopApp, server: PlatformServerProcess) {
  const { page } = app;
  await createRoutine(app, 'Fuerza inicial');
  await createDiet(app, 'Semana tranquila');
  await app.createClient(CLIENT);
  await assignTemplate(app, 'Rutinas', CLIENT);
  await assignTemplate(app, 'Dietas', CLIENT);
  await app.openContact(CLIENT);
  await publishNaming(page);
  await expect(page.getByText('Publicado hace un momento')).toBeVisible();
  const device = new ClientDevice(server.url);
  await device.join(await invite(page));
  return device;
}

it('el coach publica, el cliente entrena y el coach ve el resultado', async ({
  startServer,
  installApp,
}) => {
  const server = await startServer();
  const app = installApp();
  await openNewInstallation(app, server);
  const device = await prepareClient(app, server);
  const { page } = app;

  const snapshot = await device.readSnapshot();
  expect(snapshot).toMatchObject({
    clientName: CLIENT,
    coachName: 'Coach Ficticio',
    diet: { name: 'Semana tranquila', body: { meals: [{ time: '07:30' }] } },
  });
  if (snapshot.diet === null) throw new Error('Falta la dieta publicada');
  await device.send([workoutOf(snapshot, 1), mealCheckOf(snapshot.diet), planRequestOf(snapshot)]);

  await app.synchronize();
  await expect(page.getByText('Ya entró a su espacio desde el celular.')).toBeVisible();
  await expect(page.getByText('2 de 3 series')).toBeVisible();
  await expect(page.getByText('Sin hacer', { exact: true })).toBeVisible();
  await expect(page.getByText('1 de 1 comida marcada', { exact: true })).toBeVisible();

  await app.goTo('Actividad');
  await expect(page.getByText(/^Pidió el plan Mensual/)).toBeVisible();
  await button(page, /^Marcar como atendido/).click();
  await expect(button(page, /^Marcar como atendido/)).toBeHidden();
  await expect(page.getByText('2 de 3 series')).toBeVisible();

  await app.openContact(CLIENT);
  await button(page, 'Revocar acceso').click();
  await button(page, 'Revocar y borrar lo publicado').click();
  await expect(page.getByText('Acceso revocado', { exact: true })).toBeVisible();
  await expect.poll(() => device.statusOfMySpace()).toBe(401);
  await expect(page.getByText('2 de 3 series')).toBeVisible();
});

it('sin servidor se sigue trabajando y todo sube cuando vuelve', async ({
  startServer,
  installApp,
}) => {
  const server = await startServer();
  const app = installApp();
  await openNewInstallation(app, server);
  const device = await prepareClient(app, server);
  const { page } = app;

  await server.stop();
  await button(page, 'Editar Fuerza inicial').click();
  await page.getByLabel('Nombre de la rutina').fill('Fuerza nueva');
  await saveProgram(page);
  await button(page, /^Volver a la ficha/).click();
  await publish(page);
  await expect(page.getByText('Sin internet', { exact: true })).toBeVisible();
  await expect(page.getByText('Pendiente de subir', { exact: true })).toBeVisible();
  await expect(page.getByText('1 cambio pendiente de subir')).toBeVisible();

  await app.close();
  await app.open(server);
  await app.unlock();
  await app.openContact(CLIENT);
  await expect(app.page.getByText('Fuerza nueva', { exact: true })).toBeVisible();

  await server.start();
  await app.synchronize();
  await expect(app.page.getByText('Al día', { exact: true })).toBeVisible();
  await expect(app.page.getByText('Pendiente de subir', { exact: true })).toBeHidden();
  expect((await device.readSnapshot()).routines.map(({ name }) => name)).toEqual(['Fuerza nueva']);
});

it('un acceso que no está en esta computadora se avisa y se retira', async ({
  startServer,
  installApp,
}) => {
  const server = await startServer();
  const current = installApp();
  await openNewInstallation(current, server);
  await expect(current.page.getByText('Al día', { exact: true })).toBeVisible();
  await current.close();
  const app = installApp(current);
  await current.open(server);
  await current.unlock();
  const device = await prepareClient(current, server);
  await current.close();

  await app.open(server);
  await app.unlock();
  const { page } = app;
  await expect(page.getByText('Hay 1 acceso que no corresponde a ningún contacto')).toBeVisible();
  await button(page, 'Revisar').click();
  await expect(page.getByText(/^Ingresó hace/)).toBeVisible();
  expect(await device.statusOfMySpace()).toBe(200);
  await button(page, `Retirar el acceso de ${CLIENT}`).click();
  await button(page, 'Retirar y borrar lo publicado').click();
  await expect(page.getByRole('heading', { name: 'Accesos sin dueño' })).toBeHidden();
  await expect.poll(() => device.statusOfMySpace()).toBe(401);
});

it('si falta el nombre del coach, el aviso permite escribirlo y se envía solo', async ({
  startServer,
  installApp,
}) => {
  const server = await startServer();
  const current = installApp();
  await openNewInstallation(current, server);
  await current.createClient(CLIENT);
  await current.openContact(CLIENT);
  await invite(current.page);
  await current.close();
  const app = installApp(current);
  await current.open(server);
  await current.unlock();
  await createRoutine(current, 'Fuerza inicial');
  await assignTemplate(current, 'Rutinas', CLIENT);
  await current.openContact(CLIENT);
  await publishNaming(current.page);
  await expect(current.page.getByText('Al día', { exact: true })).toBeVisible();
  await expect(current.page.getByText('Publicado hace un momento')).toBeVisible();
  await current.close();

  await app.open(server);
  await app.unlock();
  const { page } = app;
  await button(page, 'Escribir tu nombre').click();
  await page.getByRole('dialog').getByRole('textbox').fill('Coach Ficticio');
  await button(page, 'Guardar').click();
  await expect(page.getByText('Al día', { exact: true })).toBeVisible();
  await expect(button(page, 'Escribir tu nombre')).toBeHidden();
});

it('un retiro pendiente frena el cambio de servidor hasta confirmarlo', async ({
  startServer,
  installApp,
}) => {
  const server = await startServer();
  const app = installApp();
  await openNewInstallation(app, server);
  await prepareClient(app, server);
  await server.stop();
  await button(app.page, 'Revocar acceso').click();
  await button(app.page, 'Revocar y borrar lo publicado').click();
  await expect(app.page.getByText('Retiro pendiente', { exact: true })).toBeVisible();
  await app.close();

  await app.open(await startServer());
  await app.unlock();
  const { page } = app;
  await expect(page.getByText('La sincronización está en pausa')).toBeVisible();
  await button(page, 'Usar la conexión nueva').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Usar la conexión nueva' }).click();
  await expect(page.getByText('La sincronización está en pausa')).toBeHidden();
  await expect(page.getByText('Al día', { exact: true })).toBeVisible();
});

it('sin conexión, lo que se le quita al cliente queda pendiente hasta confirmarse', async ({
  startServer,
  installApp,
}) => {
  const server = await startServer();
  const app = installApp();
  await openNewInstallation(app, server);
  const device = await prepareClient(app, server);
  await app.page.getByRole('switch').click();
  await expect(app.page.getByText(/^Puede ver su plan/)).toBeVisible();
  expect((await device.readSnapshot()).memberships).toHaveLength(1);

  await server.stop();
  await app.page.getByRole('switch').click();
  await expect(
    app.page.getByText(/^Pendiente\. .*mientras tanto los sigue viendo\.$/),
  ).toBeVisible();
  await expect(app.page.getByText('No ve su plan ni sus cobros.')).toBeHidden();
  await app.close();
  await server.start();
  expect((await device.readSnapshot()).memberships).toHaveLength(1);
  await app.open(server);
  await app.unlock();
  await app.openContact(CLIENT);
  await expect(app.page.getByText('No ve su plan ni sus cobros.')).toBeVisible();
  expect((await device.readSnapshot()).memberships).toHaveLength(0);

  await server.stop();
  await button(app.page, 'Revocar acceso').click();
  await button(app.page, 'Revocar y borrar lo publicado').click();
  await expect(app.page.getByText('Retiro pendiente', { exact: true })).toBeVisible();
  await expect(
    app.page.getByText('Se retira cuando haya internet. Mientras tanto todavía puede entrar.'),
  ).toBeVisible();
  await expect(app.page.getByText('Acceso revocado')).toBeHidden();
  await app.close();
  await server.start();
  expect(await device.statusOfMySpace()).toBe(200);
  await app.open(server);
  await app.unlock();
  await app.openContact(CLIENT);
  await expect(app.page.getByText('Acceso revocado', { exact: true })).toBeVisible();
  expect(await device.statusOfMySpace()).toBe(401);
});

it('publica el retiro de la última rutina y la última dieta', async ({
  startServer,
  installApp,
}) => {
  const server = await startServer();
  const app = installApp();
  await openNewInstallation(app, server);
  const device = await prepareClient(app, server);
  const { page } = app;
  for (const name of ['Fuerza inicial', 'Semana tranquila']) {
    await button(page, `Quitar ${name}`).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Quitar', exact: true }).click();
    await expect(button(page, `Quitar ${name}`)).toBeHidden();
  }
  await button(page, 'Publicar cambios').click();
  await expect(page.getByText('Tu cliente ya puede ver la última versión.')).toBeVisible();
  expect(await device.readSnapshot()).toMatchObject({ routines: [], diet: null });
});

it('publicar antes de invitar avisa que falta la invitación', async ({
  startServer,
  installApp,
}) => {
  const app = installApp();
  await openNewInstallation(app, await startServer());
  await createRoutine(app, 'Fuerza inicial');
  await app.createClient(CLIENT);
  await assignTemplate(app, 'Rutinas', CLIENT);
  await app.openContact(CLIENT);
  await publishNaming(app.page);
  await expect(
    app.page.getByText('Quedó listo. Falta invitar a tu cliente para que lo vea.'),
  ).toBeVisible();
  await expect(app.page.getByText(/ya puede ver la última versión/)).toBeHidden();
});

it('a un ex cliente se le ofrece revocar y no se le retira solo', async ({
  startServer,
  installApp,
}) => {
  const server = await startServer();
  const app = installApp();
  await openNewInstallation(app, server);
  const device = await prepareClient(app, server);
  const { page } = app;
  await button(page, /^Cerrar membresía/).click();
  await button(page, 'Ver efecto').click();
  await page.getByLabel('Pasar a ex cliente').check();
  await button(page, 'Confirmar').click();
  await expect(
    page.getByText(`${CLIENT} ya no es cliente, pero todavía puede entrar`),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Espacio del cliente' })).toBeFocused();
  await expect(button(page, /^Publicar/)).toBeHidden();
  await app.synchronize();
  expect(await device.statusOfMySpace()).toBe(200);

  await device.send([deletionRequest()]);
  await app.synchronize();
  await expect(page.getByText(`${CLIENT} pidió que borrés sus datos`)).toBeVisible();
  for (const section of ['Inicio', 'Actividad']) {
    await app.goTo(section);
    await expect(page.getByText(/El plazo de 5 días hábiles vence/)).toBeVisible();
  }
  await button(page, `Ver ficha de ${CLIENT}`).first().click();
  await button(page, 'Revocar acceso').first().click();
  await button(page, 'Revocar y borrar lo publicado').click();
  await expect(page.getByText('Acceso revocado', { exact: true })).toBeVisible();
  await expect(page.getByText(/pidió que borrés sus datos/)).toBeHidden();
  expect(await device.statusOfMySpace()).toBe(401);
});

it('pega tabuladores, marca lo no permitido y recarga sin cerrar la app', async ({
  installApp,
}) => {
  const app = installApp();
  await openNewInstallation(app, null);
  await createRoutine(app, 'Fuerza inicial');
  const { page } = app;
  const load = page.getByLabel(/^Carga de /);
  await load.fill('40\u0007kg');
  await page.keyboard.press('Control+s');
  await expect(page.getByText('Carga: tiene caracteres que no se permiten.')).toBeVisible();
  await expect(load).toBeFocused();
  await load.fill('40\tkg');
  await expect(load).toHaveValue('40 kg');
  await saveProgram(page);

  await page.getByLabel('Nombre de la rutina').fill('Fuerza sin guardar');
  await app.reloadWindow();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Seguir editando' }).click();
  await expect(page.getByLabel('Nombre de la rutina')).toHaveValue('Fuerza sin guardar');
  await app.reloadWindow();
  await dialog.getByRole('button', { name: 'Salir sin guardar' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Inicio' })).toBeVisible();
  await app.goTo('Rutinas');
  await button(page, 'Fuerza inicial').click();
  await page.getByLabel('Nombre de la rutina').fill('Otra vez sin guardar');
  await app.closeWindow();
  const closed = page.waitForEvent('close');
  await dialog.getByRole('button', { name: 'Salir sin guardar' }).click();
  await closed;
});

it('con el acceso apagado quedan el cuerpo y las plantillas, sin nada de clientes', async ({
  installApp,
}) => {
  const app = installApp();
  await openNewInstallation(app, null);
  const { page } = app;
  await createRoutine(app, 'Rutina sin clientes');
  await createDiet(app, 'Dieta sin clientes');
  await app.goTo('Rutinas');
  await expect(button(page, 'Rutina sin clientes')).toBeVisible();
  await expect(button(page, /^Asignar/)).toBeHidden();
  await app.goTo('Cuerpo');
  await page.getByRole('button', { name: /^Cuádriceps/ }).click();
  await page.getByRole('button', { name: /^Sentadilla con barra/ }).click();
  await button(page, 'Agregar a una rutina').click();
  await button(page, 'Agregar').click();
  await expect(page.getByText(/^Agregaste /)).toBeVisible();
  await expect(app.navigation.getByRole('button', { name: 'Actividad' })).toBeHidden();
  await expect(page.getByRole('button', { name: /sincroni/i })).toBeHidden();
  await app.createClient(CLIENT);
  await app.openContact(CLIENT);
  await expect(page.getByRole('heading', { name: 'Membresías y cobros' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Espacio del cliente' })).toBeHidden();
});

it('el cuerpo y la sentadilla se dibujan en 3D dentro de la app', async ({
  installApp,
}, testInfo) => {
  const app = installApp();
  await openNewInstallation(app, null);
  const { page } = app;
  const isDrawn = page.locator('[data-ready="true"] canvas');
  await app.goTo('Cuerpo');
  await expect(isDrawn).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: /^Cuádriceps/ }).click();
  await page.waitForTimeout(2_000);
  await page.screenshot({ path: testInfo.outputPath('cuerpo-electron.png') });
  await page.getByRole('button', { name: /^Sentadilla con barra/ }).click();
  await expect(page.getByLabel('Avance del movimiento')).toBeVisible();
  await expect(isDrawn).toBeVisible();
  await page.waitForTimeout(2_300);
  await page.screenshot({ path: testInfo.outputPath('sentadilla-electron.png') });
  expect(app.problems).toEqual([]);
});
