import { join } from 'node:path';
import { expect, type Page, type Request, type Route } from '@playwright/test';
import type { AppApi } from '../../src/shared/ipc';
import { CLIENT_API } from '../../src/shared/platform/api';
import {
  assignTemplate,
  button,
  createDiet,
  createPlan,
  createRoutine,
  inviteWithLink,
  publish,
  publishNaming,
} from '../support/coach-steps';
import type { DesktopApp } from '../support/desktop-app';
import { capture } from './captures';
import { CONNECTION_CUT, CONNECTION_REFUSED, statusError } from './console-watch';
import { checkIsolation } from './isolation';
import { ResponseLog } from './response-log';
import { ServerRecords } from './server-records';
import { ENTRY_ERRORS, enterAsClient, openSection, test, type World } from './world';

const CLIENT = 'Clienta Ficticia Rojas';
const OTHER_CLIENT = 'Tomás Inventado Quirós';
const OTHER_ROUTINE = 'Rutina ajena de Tomás';
const PRIVATE_NOTE = 'Nota privada: paga tarde';
const PRIVATE_TEMPLATE = 'Plantilla que nadie recibe';
const SECRETS = [OTHER_CLIENT, 'Tomás', OTHER_ROUTINE, PRIVATE_NOTE, PRIVATE_TEMPLATE];
const SECRETS_FROM_OTHER = [
  CLIENT,
  'Fuerza inicial',
  'Fuerza segunda etapa',
  'Semana tranquila',
  PRIVATE_NOTE,
  PRIVATE_TEMPLATE,
];

async function noteFollowUp(coach: DesktopApp, note: string): Promise<void> {
  await button(coach.page, 'Fijar seguimiento').click();
  await coach.page.getByLabel('Nota').fill(note);
  await button(coach.page, 'Guardar').click();
  await expect(coach.page.getByText(note)).toBeVisible();
}

async function prepareOther(coach: DesktopApp): Promise<string> {
  await createRoutine(coach, PRIVATE_TEMPLATE);
  await createRoutine(coach, OTHER_ROUTINE);
  await coach.createClient(OTHER_CLIENT);
  await coach.goTo('Rutinas');
  await button(coach.page, `Asignar ${OTHER_ROUTINE}`).click();
  await coach.page.getByRole('dialog').getByText(OTHER_CLIENT).click();
  await coach.openContact(OTHER_CLIENT);
  await publishNaming(coach.page);
  return (await inviteWithLink(coach.page)).link;
}

async function train(page: Page, weights: readonly string[]): Promise<void> {
  await openSection(page, 'Rutinas');
  await page.getByRole('main').getByRole('link').first().click();
  await page.getByRole('button', { name: 'Empezar', exact: true }).click();
  for (const [index, weight] of weights.entries()) {
    await page.getByLabel('Repeticiones', { exact: true }).fill(String(10 - index));
    await page.getByLabel('Kilos', { exact: true }).fill(weight);
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: /^Registrar serie/ }).click();
    if (index < weights.length - 1) {
      await page.getByRole('button', { name: 'Saltar descanso' }).click();
    }
  }
}

const saveWorkout = (page: Page) =>
  page.getByRole('button', { name: 'Guardar entrenamiento' }).click();

const readSpace = (coach: DesktopApp, name: string) =>
  coach.page.evaluate(async (clientName) => {
    const { api } = globalThis as unknown as { api: AppApi };
    const contacts = await api.listContacts();
    const contact = contacts.ok && contacts.value.find((item) => item.name === clientName);
    if (!contact) throw new Error('Falta el contacto');
    const space = await api.getClientSpace({ contactId: contact.id });
    if (!space.ok) throw new Error('No se pudo leer el espacio');
    return space.value;
  }, name);

async function readOwnSpace(page: Page): Promise<string> {
  const spaceId = await page.evaluate(async (path) => {
    const response = await fetch(path);
    return ((await response.json()) as { spaceId: string }).spaceId;
  }, CLIENT_API.me);
  expect(spaceId).toMatch(/^[\w-]{16,}$/);
  return spaceId;
}

const sentEventIds = (request: Request): string[] =>
  (request.postDataJSON() as { events: { id: string }[] }).events.map(({ id }) => id);

async function saveWorkoutLosingTheAnswer(
  page: Page,
  { server }: World,
  records: ServerRecords,
): Promise<string> {
  const lost = new Promise<string[]>((resolve, reject) => {
    const loseAnswer = async (route: Route): Promise<void> => {
      const request = route.request();
      const headers = { ...(await request.allHeaders()), origin: server.url };
      const answer = await route.fetch({ headers });
      expect(answer.status()).toBe(200);
      const ids = sentEventIds(request);
      for (const id of ids) expect(records.timesSaved(id)).toBe(1);
      await server.cutPower();
      await route.abort('connectionreset');
      resolve(ids);
    };
    page
      .route(`**${CLIENT_API.events}`, (route) => loseAnswer(route).catch(reject), { times: 1 })
      .then(() => saveWorkout(page))
      .catch(reject);
  });
  const ids = await lost;
  expect(ids).toHaveLength(1);
  return String(ids[0]);
}

test('del coach al cliente y de vuelta, con aislamiento, corte y retiro', async ({
  world,
  page,
  context,
  browser,
}, { project }) => {
  const { coach, server, consoleWatch } = world;
  const records = new ServerRecords(join(world.folder, 'servidor'));
  const shot = (name: string) => capture(page, project.name, name);
  const coachShot = (name: string) => capture(coach.page, project.name, `coach-${name}`);
  const log = new ResponseLog(context);
  consoleWatch.watch(page, 'cliente');
  const otherContext = await browser.newContext();
  const otherLog = new ResponseLog(otherContext);
  const otherPage = await otherContext.newPage();
  consoleWatch.watch(otherPage, 'segundo cliente');
  await coach.resize(1366, 768);

  const { otherLink, link } = await test.step('el coach prepara, publica e invita', async () => {
    await createPlan(coach, 'Mensual', '25000');
    await createPlan(coach, 'Pareja', '40000');
    const other = await prepareOther(coach);
    await createRoutine(coach, 'Fuerza inicial');
    await coachShot('01-rutina');
    await createDiet(coach, 'Semana tranquila');
    await coachShot('02-dieta');
    await coach.createClient(CLIENT);
    await coach.goTo('Rutinas');
    await button(coach.page, 'Asignar Fuerza inicial').click();
    await expect(coach.page.getByRole('dialog').getByText(CLIENT)).toBeVisible();
    await coachShot('03-asignar');
    await coach.page.getByRole('dialog').getByText(CLIENT).click();
    await assignTemplate(coach, 'Dietas', CLIENT);
    await coach.openContact(CLIENT);
    await noteFollowUp(coach, PRIVATE_NOTE);
    await publish(coach.page);
    await expect(coach.page.getByText('Publicado hace un momento')).toBeVisible();
    await coach.page.getByRole('switch').click();
    await expect(coach.page.getByText(/^Su plan, sus fechas y sus cobros/)).toBeVisible();
    const invitation = await inviteWithLink(coach.page);
    await coachShot('04-ficha');
    return { otherLink: other, link: invitation.link };
  });

  const otherSpace = await test.step('otra persona entra a su propio espacio', async () => {
    await enterAsClient(otherPage, otherLink, consoleWatch);
    await openSection(otherPage, 'Rutinas');
    await expect(otherPage.getByText(OTHER_ROUTINE)).toBeVisible();
    return readOwnSpace(otherPage);
  });

  await test.step('el cliente entra, entrena, marca comidas y pide un plan', async () => {
    await consoleWatch.expecting(ENTRY_ERRORS, async () => {
      await page.goto(link);
      await shot('01-invitacion');
      await page.getByRole('button', { name: 'Entrar', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Acepto y quiero entrar' })).toBeVisible();
      await shot('02-consentimiento');
      await page.getByRole('button', { name: 'Acepto y quiero entrar' }).click();
      await expect(page.getByRole('heading', { name: 'Hoy', level: 1 })).toBeVisible();
      await expect(page.getByText('Entrená cuando querás')).toBeVisible();
    });
    await shot('03-hoy');
    await openSection(page, 'Rutinas');
    await expect(page.getByText('Fuerza inicial')).toBeVisible();
    await shot('04-rutinas');
    await openSection(page, 'Dieta');
    await expect(page.getByText('Semana tranquila')).toBeVisible();
    await page.getByRole('button', { name: 'Desayuno: marcar como hecha' }).click();
    await expect(page.getByRole('button', { name: /^Desayuno: hecha/ })).toBeVisible();
    await shot('05-dieta');
    await train(page, ['40', '42,5', '45']);
    await shot('06-resumen');
    await saveWorkout(page);
    await openSection(page, 'Cuenta');
    await page
      .getByRole('button', { name: /^Pedir este plan/ })
      .first()
      .click();
    await page.getByRole('dialog').getByRole('button', { name: 'Pedir este plan' }).click();
    await expect(page.getByText('Pedido hoy')).toBeVisible();
    await shot('07-cuenta');
    await expect(page.getByText(/por enviar/)).toHaveCount(0);
  });

  await test.step('el coach ve el resultado exacto', async () => {
    await coach.synchronize();
    await expect(coach.page.getByText('3 de 3 series')).toBeVisible();
    await expect(coach.page.getByText('1 de 1 comida marcada', { exact: true })).toBeVisible();
    const { workouts, planRequests, meals } = await readSpace(coach, CLIENT);
    expect(workouts).toHaveLength(1);
    expect(workouts[0]?.sets.map(({ reps, loadGrams }) => [reps, loadGrams])).toEqual([
      [10, 40_000],
      [9, 42_500],
      [8, 45_000],
    ]);
    expect(planRequests).toHaveLength(1);
    expect(meals.at(-1)).toMatchObject({ planned: 1, done: 1 });
    await coachShot('05-resultado');
    await coach.goTo('Actividad');
    await expect(coach.page.getByText(/^Pidió el plan Pareja/)).toBeVisible();
    await coachShot('06-actividad');
  });

  const checkLogs = async () => {
    expect(await log.problemsWith(SECRETS)).toEqual([]);
    expect(await otherLog.problemsWith(SECRETS_FROM_OTHER)).toEqual([]);
  };

  await test.step('nada ajeno ni privado llega a ninguno de los dos clientes', async () => {
    const ownSpace = await readOwnSpace(page);
    expect(ownSpace).not.toBe(otherSpace);
    await checkIsolation({
      page,
      server,
      records,
      ownName: CLIENT,
      ownSpace,
      otherUid: records.uidOf(OTHER_CLIENT),
      otherSpace,
      secrets: SECRETS,
    });
    await checkIsolation({
      page: otherPage,
      server,
      records,
      ownName: OTHER_CLIENT,
      ownSpace: otherSpace,
      otherUid: records.uidOf(CLIENT),
      otherSpace: ownSpace,
      secrets: SECRETS_FROM_OTHER,
    });
    await checkLogs();
    for (const [received, name] of [
      [log, CLIENT],
      [otherLog, OTHER_CLIENT],
    ] as const) {
      expect(received.apiBodies.length).toBeGreaterThan(2);
      expect(received.apiBodies.some(({ text }) => text.includes(name))).toBe(true);
    }
  });

  await test.step('sin servidor los dos siguen y todo llega una sola vez', async () => {
    await consoleWatch.expecting([CONNECTION_REFUSED], async () => {
      await server.stop();
      await train(page, ['47,5', '50', '50']);
      await saveWorkout(page);
      await expect(page.getByText(/1 por enviar/)).toBeVisible();
      await shot('08-sin-conexion');
      await coach.openContact(CLIENT);
      await button(coach.page, 'Editar Fuerza inicial').click();
      await coach.page.getByLabel('Nombre de la rutina').fill('Fuerza segunda etapa');
      await coach.page.keyboard.press('Control+s');
      await button(coach.page, /^Volver a la ficha/).click();
      await publish(coach.page);
      await expect(coach.page.getByText('Pendiente de subir', { exact: true })).toBeVisible();
      await coachShot('07-sin-conexion');
      await server.start();
      await expect(page.getByText(/por enviar/)).toHaveCount(0, { timeout: 90_000 });
    });
    await coach.synchronize();
    await expect(coach.page.getByText('Pendiente de subir', { exact: true })).toBeHidden();
    await coach.synchronize();
    await expect.poll(async () => (await readSpace(coach, CLIENT)).workouts.length).toBe(2);
    await log.settleBeforeLeaving(page);
    await page.reload();
    await openSection(page, 'Rutinas');
    await expect(page.getByText('Fuerza segunda etapa')).toBeVisible();
    await coach.synchronize();
    const { workouts } = await readSpace(coach, CLIENT);
    expect(new Set(workouts.map(({ uid }) => uid)).size).toBe(2);
  });

  await test.step('si se pierde la respuesta, el reintento no duplica', async () => {
    const before = records.totalEvents();
    await openSection(page, 'Rutinas');
    await train(page, ['52,5', '55', '55']);
    await consoleWatch.expecting([CONNECTION_CUT, CONNECTION_REFUSED], async () => {
      const id = await saveWorkoutLosingTheAnswer(page, world, records);
      await expect(page.getByText(/1 por enviar/)).toBeVisible();
      const retry = page.waitForResponse(
        (response) => response.url().endsWith(CLIENT_API.events) && response.ok(),
        { timeout: 90_000 },
      );
      await server.start();
      const accepted = await retry;
      expect(sentEventIds(accepted.request())).toEqual([id]);
      expect(await accepted.json()).toEqual({ accepted: [id] });
      await expect(page.getByText(/por enviar/)).toHaveCount(0);
      expect(records.timesSaved(id)).toBe(1);
      expect(records.totalEvents()).toBe(before + 1);
      await coach.synchronize();
      await expect.poll(async () => (await readSpace(coach, CLIENT)).workouts.length).toBe(3);
      const { workouts } = await readSpace(coach, CLIENT);
      expect(workouts.filter(({ uid }) => uid === id)).toHaveLength(1);
    });
  });

  await test.step('al revocar, el cliente queda afuera y el servidor lo borra', async () => {
    const uid = records.uidOf(CLIENT);
    const otherUid = records.uidOf(OTHER_CLIENT);
    const others = records.countsOf(otherUid);
    expect(records.countsOf(uid)).toMatchObject({ clients: 1, sessions: 1, invitations: 1 });
    expect(records.filesContaining(CLIENT)).not.toEqual([]);
    await consoleWatch.expecting([statusError(401), statusError(400)], async () => {
      await button(coach.page, 'Revocar acceso').click();
      await button(coach.page, 'Revocar y borrar lo publicado').click();
      await expect(coach.page.getByText('Acceso revocado', { exact: true })).toBeVisible();
      await coachShot('08-revocado');
      await log.settleBeforeLeaving(page);
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Tu sesión terminó' })).toBeVisible();
      await expect(page.getByText(CLIENT)).toHaveCount(0);
      await shot('09-sesion-terminada');
      await log.settleBeforeLeaving(page);
      await page.goto(link);
      await page.getByRole('button', { name: 'Entrar', exact: true }).click();
      await expect(page.getByText(/^El código no es válido/)).toBeVisible();
    });
    expect(records.isRevoked(uid)).toBe(true);
    await expect
      .poll(() => records.countsOf(uid))
      .toEqual({ clients: 0, sessions: 0, invitations: 0, events: 0 });
    await expect.poll(() => records.filesContaining(CLIENT)).toEqual([]);
    expect(records.isRevoked(otherUid)).toBe(false);
    expect(records.countsOf(otherUid)).toEqual(others);
    await otherLog.settleBeforeLeaving(otherPage);
    await otherPage.reload();
    await openSection(otherPage, 'Rutinas');
    await expect(otherPage.getByText(OTHER_ROUTINE)).toBeVisible();
    await checkLogs();
    expect((await readSpace(coach, CLIENT)).workouts).toHaveLength(3);
    await otherContext.close();
  });
});

test('retirar lo publicado a un ex cliente que nunca se invitó', async ({
  world: { coach, server },
}, { project }) => {
  test.skip(project.name === 'celular', 'La app del coach es de escritorio');
  const { page } = coach;
  await createRoutine(coach, 'Fuerza inicial');
  await coach.createClient(CLIENT);
  await assignTemplate(coach, 'Rutinas', CLIENT);
  await coach.openContact(CLIENT);
  await publishNaming(page);
  await expect(page.getByText('Publicado hace un momento')).toBeVisible();
  await button(page, /^Cerrar membresía/).click();
  await button(page, 'Ver efecto').click();
  await page.getByLabel('Pasar a ex cliente').check();
  await button(page, 'Confirmar').click();
  await expect(page.getByText(/lo que le publicaste sigue en internet/)).toBeVisible();
  await capture(page, project.name, 'coach-ex-cliente-publicado');
  await server.stop();
  await button(page, 'Retirar lo publicado').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Retirar lo publicado' }).click();
  await expect(page.getByText('Retiro pendiente', { exact: true })).toBeVisible();
  await expect(page.getByText(/Mientras tanto sigue guardado en internet/)).toBeVisible();
  await server.start();
  await coach.synchronize();
  await expect(page.getByText('Retirado', { exact: true })).toBeVisible();
  await expect(page.getByText('Se borró de internet lo que le habías publicado.')).toBeVisible();
});
