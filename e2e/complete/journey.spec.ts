import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, type Page } from '@playwright/test';
import type { AppApi } from '../../src/shared/ipc';
import { CLIENT_API, COACH_API, SPACE_HEADER } from '../../src/shared/platform/api';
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
import { ResponseLog } from './response-log';
import { enterAsClient, openSection, test, type World, watch } from './world';

const CLIENT = 'Clienta Ficticia Rojas';
const OTHER_CLIENT = 'Tomás Inventado Quirós';
const OTHER_ROUTINE = 'Rutina ajena de Tomás';
const PRIVATE_NOTE = 'Nota privada: paga tarde';
const PRIVATE_TEMPLATE = 'Plantilla que nadie recibe';
const SECRETS = [OTHER_CLIENT, 'Tomás', OTHER_ROUTINE, PRIVATE_NOTE, PRIVATE_TEMPLATE];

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

function otherClientUid({ folder }: World): string {
  const database = new DatabaseSync(join(folder, 'servidor', 'plataforma.db'), { readOnly: true });
  try {
    const row = database
      .prepare('SELECT uid FROM clients WHERE published_name = ?')
      .get(OTHER_CLIENT);
    if (!row) throw new Error('Falta la otra persona en el servidor');
    return String(row.uid);
  } finally {
    database.close();
  }
}

async function checkIsolation(page: Page, world: World, otherSpace: string): Promise<void> {
  const uid = otherClientUid(world);
  const own = { Origin: world.server.url };
  const attempts: { method: string; path: string; headers?: Record<string, string> }[] = [
    { method: 'GET', path: CLIENT_API.me, headers: { [SPACE_HEADER]: otherSpace } },
    { method: 'GET', path: CLIENT_API.export, headers: { [SPACE_HEADER]: otherSpace } },
    { method: 'POST', path: CLIENT_API.events, headers: { [SPACE_HEADER]: otherSpace } },
    { method: 'GET', path: COACH_API.status },
    { method: 'GET', path: COACH_API.events },
    { method: 'POST', path: COACH_API.acknowledge },
    { method: 'PUT', path: COACH_API.snapshot(uid) },
    { method: 'GET', path: COACH_API.snapshot(uid) },
    { method: 'PUT', path: COACH_API.invitation(uid) },
    { method: 'DELETE', path: COACH_API.access(uid) },
    { method: 'POST', path: COACH_API.enroll },
    { method: 'GET', path: `/api/client/${uid}` },
    { method: 'GET', path: `/api/client/clients/${uid}/snapshot` },
    { method: 'GET', path: '/api/client/contacts' },
    { method: 'GET', path: '/api/inventada' },
    { method: 'GET', path: '/api/client/%2e%2e/coach/status' },
  ];
  for (const { method, path, headers } of attempts) {
    const response = await page.request.fetch(new URL(path, world.server.url).href, {
      method,
      headers: { ...own, ...headers },
      ...(method !== 'GET' && { data: { events: [], through: 1, code: 'x', enrollmentKey: 'x' } }),
    });
    const text = await response.text();
    expect(response.status(), `${method} ${path}`).toBeGreaterThanOrEqual(400);
    expect(response.status(), `${method} ${path}`).toBeLessThan(500);
    for (const secret of SECRETS) expect(text, `${method} ${path}`).not.toContain(secret);
  }
  for (const path of [
    `${CLIENT_API.me}?clientId=${uid}`,
    '/plataforma.db',
    '/%2e%2e/plataforma.db',
    '/server/index.js',
    '/admin',
  ]) {
    const response = await page.request.get(new URL(path, world.server.url).href, { headers: own });
    const text = await response.text();
    expect(text, path).not.toContain('SQLite format');
    for (const secret of [...SECRETS, uid]) expect(text, path).not.toContain(secret);
  }
}

test('del coach al cliente y de vuelta, con aislamiento, corte y retiro', async ({
  world,
  page,
  context,
  browser,
}, { project }) => {
  const { coach, server, problems } = world;
  const shot = (name: string) => capture(page, project.name, name);
  const coachShot = (name: string) => capture(coach.page, project.name, `coach-${name}`);
  const log = new ResponseLog(context);
  watch(page, problems);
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
    const otherContext = await browser.newContext();
    const otherPage = await otherContext.newPage();
    const answer = otherPage.waitForResponse((response) => response.url().endsWith(CLIENT_API.me));
    await enterAsClient(otherPage, otherLink);
    await answer;
    const spaceId = await otherPage.evaluate(async (path) => {
      const response = await fetch(path);
      return ((await response.json()) as { spaceId: string }).spaceId;
    }, CLIENT_API.me);
    await otherContext.close();
    return spaceId;
  });

  await test.step('el cliente entra, entrena, marca comidas y pide un plan', async () => {
    await page.goto(link);
    await shot('01-invitacion');
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Acepto y quiero entrar' })).toBeVisible();
    await shot('02-consentimiento');
    await page.getByRole('button', { name: 'Acepto y quiero entrar' }).click();
    await expect(page.getByRole('heading', { name: 'Hoy', level: 1 })).toBeVisible();
    await expect(page.getByText('Entrená cuando querás')).toBeVisible();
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

  await test.step('nada ajeno ni privado llega al cliente', async () => {
    await checkIsolation(page, world, otherSpace);
    expect(await log.leaksOf(SECRETS)).toEqual([]);
    expect(log.apiBodies.length).toBeGreaterThan(5);
    expect(log.apiBodies.some(({ text }) => text.includes(CLIENT))).toBe(true);
  });

  await test.step('sin servidor los dos siguen y todo llega una sola vez', async () => {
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
    await coach.synchronize();
    await expect(coach.page.getByText('Pendiente de subir', { exact: true })).toBeHidden();
    await coach.synchronize();
    await expect.poll(async () => (await readSpace(coach, CLIENT)).workouts.length).toBe(2);
    await page.reload();
    await openSection(page, 'Rutinas');
    await expect(page.getByText('Fuerza segunda etapa')).toBeVisible();
    await coach.synchronize();
    const { workouts } = await readSpace(coach, CLIENT);
    expect(new Set(workouts.map(({ uid }) => uid)).size).toBe(2);
  });

  await test.step('al revocar, el cliente queda afuera', async () => {
    await button(coach.page, 'Revocar acceso').click();
    await button(coach.page, 'Revocar y borrar lo publicado').click();
    await expect(coach.page.getByText('Acceso revocado', { exact: true })).toBeVisible();
    await coachShot('08-revocado');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Tu sesión terminó' })).toBeVisible();
    await expect(page.getByText(CLIENT)).toHaveCount(0);
    await shot('09-sesion-terminada');
    await page.goto(link);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page.getByText(/^El código no es válido/)).toBeVisible();
    expect(await log.leaksOf(SECRETS)).toEqual([]);
    expect((await readSpace(coach, CLIENT)).workouts).toHaveLength(2);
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
