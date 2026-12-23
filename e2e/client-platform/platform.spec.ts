import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  acceptConsent,
  enterWithLink,
  expect,
  GABRIELA,
  HUGO,
  openSection,
  test,
  waitForWorker,
} from './platform-test';

const NINETY_DAYS_SECONDS = 90 * 86_400;

test('recorre todo el espacio y cada registro llega una sola vez', async ({
  page,
  context,
  stack,
}) => {
  await page.goto(`/entrar#codigo=${GABRIELA.code}`);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Acepto y quiero entrar' })).toBeVisible();
  const [cookie, ...otherCookies] = await context.cookies();
  expect(otherCookies).toEqual([]);
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/' });
  const remainingSeconds = (cookie?.expires ?? 0) - Date.now() / 1000;
  expect(Math.abs(remainingSeconds - NINETY_DAYS_SECONDS)).toBeLessThan(120);
  await page.reload();
  await acceptConsent(page);
  await waitForWorker(page);
  await page.reload();
  await expect(page.getByText('Te toca entrenar')).toBeVisible();

  await openSection(page, 'Dieta');
  await page.getByRole('button', { name: 'Desayuno: marcar como hecha' }).click();
  await expect.poll(() => stack.storedEvents().map(({ type }) => type)).toEqual(['meal-check']);

  await openSection(page, 'Hoy');
  await page.getByRole('button', { name: 'Empezar' }).click();
  await page.getByRole('button', { name: /^Registrar serie/ }).click();
  await expect(page.getByRole('timer')).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('timer')).toBeVisible();
  const save = page.getByRole('button', { name: 'Guardar entrenamiento' });
  const log = page.getByRole('button', { name: /^Registrar serie/ });
  const skipRest = page.getByRole('button', { name: 'Saltar descanso' });
  while (!(await save.isVisible())) {
    await skipRest.click();
    await log.click();
    await expect(skipRest.or(save)).toBeVisible();
  }
  await save.click();
  await expect(page.getByText(/Sin conexión · 1 por enviar/)).toBeVisible();
  let lostAnswers = 0;
  await page.route(
    '**/api/client/events',
    async (route) => {
      await route.fetch();
      lostAnswers += 1;
      await route.abort();
    },
    { times: 1 },
  );
  await context.setOffline(false);
  await expect.poll(() => lostAnswers).toBe(1);
  await expect(page.getByText(/por enviar/)).toHaveCount(0, { timeout: 20_000 });

  await openSection(page, 'Cuenta');
  await expect(page.getByRole('heading', { name: 'Membresía' })).toBeVisible();
  await page
    .getByRole('button', { name: /^Pedir este plan/ })
    .first()
    .click();
  await page.getByRole('dialog').getByRole('button', { name: 'Pedir este plan' }).click();
  await expect(page.getByText('Pedido hoy')).toBeVisible();

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: /Descargar mis datos/ }).click();
  await page.getByRole('button', { name: 'Descargar', exact: true }).click();
  const copy = await readFile(await (await downloading).path(), 'utf8');
  expect(copy).toContain(GABRIELA.name);
  expect(copy).toContain('"workout"');
  expect(copy).toContain('"plan-request"');

  await page.getByRole('button', { name: /Pedir que borren mis datos/ }).click();
  await page.getByRole('button', { name: 'Pedir el borrado' }).click();
  await expect(page.getByText('Pediste borrar tus datos')).toBeVisible();
  await expect.poll(() => stack.storedEvents().length).toBe(4);

  const events = stack.storedEvents();
  expect(events.map(({ type }) => type)).toEqual([
    'meal-check',
    'workout',
    'plan-request',
    'deletion-request',
  ]);
  const workout = events.find((event) => event.type === 'workout');
  expect(workout?.sets).toHaveLength(workout?.plannedSets ?? -1);

  await stack.sync();
  const seenByCoach = await stack.readClient(GABRIELA.name);
  expect(seenByCoach).toMatchObject({ access: 'active', asksDeletion: true });
  expect(seenByCoach.workouts.filter(({ uid }) => uid === workout?.id)).toHaveLength(1);
  expect(seenByCoach.planRequests).toHaveLength(1);

  await page.getByRole('button', { name: /Cerrar sesión/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByRole('heading', { name: 'Cerraste la sesión' })).toBeVisible();
  await expect.poll(() => stack.sessionCount()).toBe(0);
  expect(await context.cookies()).toEqual([]);
  await page.reload();
  await expect(page.getByLabel('Código de invitación')).toHaveValue('');
});

test('entra escribiendo el código y puede irse sin aceptar', async ({ page, stack }) => {
  await page.goto('/entrar');
  const code = page.getByLabel('Código de invitación');
  const enter = page.getByRole('button', { name: 'Entrar', exact: true });
  await code.fill('ABCD-EFGH-JKMN-PQRS');
  await enter.click();
  await expect(page.getByText('El código no es válido. Revisalo o pedile')).toBeVisible();
  await code.fill(HUGO.code.toLowerCase().replaceAll('-', ' '));
  await enter.click();
  await page.getByRole('button', { name: 'Pedir que borren mis datos' }).click();
  await page.getByRole('button', { name: 'Pedir el borrado' }).click();
  await expect(page.getByText('El pedido está enviado.')).toBeVisible();
  expect(stack.storedEvents().map(({ type }) => type)).toEqual(['deletion-request']);
  await page.getByRole('button', { name: 'No acepto, salir' }).click();
  await expect(page.getByRole('heading', { name: 'Cerraste la sesión' })).toBeVisible();
});

test('al retirar el acceso desde el escritorio el celular queda limpio', async ({
  page,
  context,
  stack,
}) => {
  await enterWithLink(page, GABRIELA.code);
  await openSection(page, 'Dieta');
  await page.getByRole('button', { name: 'Desayuno: marcar como hecha' }).click();
  await expect.poll(() => stack.storedEvents().length).toBe(1);
  await stack.sync();
  await stack.revoke(GABRIELA.name);
  expect(stack.storedEvents()).toEqual([]);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tu sesión terminó' })).toBeVisible();
  await expect(page.getByText(GABRIELA.name)).toHaveCount(0);
  await page.getByLabel('Código de invitación').fill(GABRIELA.code);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByText('El código no es válido. Revisalo o pedile')).toBeVisible();

  await enterWithLink(page, HUGO.code);
  await openSection(page, 'Cuenta');
  await expect(page.getByRole('heading', { name: HUGO.name })).toBeVisible();
  await expect(page.getByText('Gabriela')).toHaveCount(0);
  expect(await context.cookies()).toHaveLength(1);
});

test('si se pierde la respuesta del canje, lo de una persona no llega al espacio de la otra', async ({
  page,
  context,
  stack,
}) => {
  await enterWithLink(page, GABRIELA.code);
  await openSection(page, 'Dieta');
  await page.getByRole('button', { name: 'Desayuno: marcar como hecha' }).click();
  await expect.poll(() => stack.storedEvents().length).toBe(1);
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Cena: marcar como hecha' }).click();
  await expect(page.getByText(/1 por enviar/)).toBeVisible();
  const blockEvents = '**/api/client/events';
  await page.route(blockEvents, (route) => route.abort());
  await context.setOffline(false);
  await page.route('**/api/client/redeem', async (route) => {
    await route.fetch();
    await route.abort();
  });
  await page.goto(`/entrar#codigo=${HUGO.code}`);
  await page.getByRole('button', { name: 'Soy otra persona: usar el código nuevo' }).click();
  await page.unroute(blockEvents);
  await expect(page.getByText('En este dispositivo ya hay un espacio abierto.')).toBeVisible();
  await page.getByRole('button', { name: 'Seguir', exact: true }).click();
  await acceptConsent(page);
  await expect(page.getByText('1 registro no se puede enviar')).toBeVisible();
  await openSection(page, 'Dieta');
  await expect(page.getByRole('button', { name: 'Desayuno: hecha' })).toHaveCount(0);
  await openSection(page, 'Cuenta');
  await expect(page.getByRole('heading', { name: HUGO.name })).toBeVisible();
  expect(stack.storedEvents()).toHaveLength(1);
});

test('la app instalada funciona con los encabezados del servidor', async ({
  page,
  context,
  request,
  stack,
}) => {
  const shell = await request.get('/entrar');
  expect(shell.headers()['content-security-policy']).toContain("default-src 'none'");
  expect(shell.headers()['cache-control']).toBe('no-cache');
  const worker = await request.get('/service-worker.js');
  expect(worker.headers()['content-type']).toContain('javascript');
  expect(worker.headers()['cache-control']).toBe('no-cache');
  const manifest = await request.get('/manifest.webmanifest');
  expect(manifest.headers()['content-type']).toContain('application/manifest+json');
  for (const { src } of (await manifest.json()).icons) {
    expect((await request.get(src)).headers()['content-type']).toBe('image/png');
  }
  const [script] = /\/assets\/[\w-]+\.js/.exec(await shell.text()) ?? [];
  expect((await request.get(script ?? '')).headers()['cache-control']).toContain('immutable');

  await enterWithLink(page, GABRIELA.code);
  await waitForWorker(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Te toca entrenar')).toBeVisible();
  await expect(page.getByText('Sin conexión')).toBeVisible();
  await context.setOffline(false);

  const workerPath = join(stack.clientFolder, 'service-worker.js');
  const source = await readFile(workerPath, 'utf8');
  await writeFile(workerPath, source.replace(/(version\\?":\\?")[0-9a-f]+/, '$1nueva'));
  await stack.restartServer();
  await page.reload();
  const reloaded = page.waitForEvent('load');
  await page.getByRole('button', { name: 'Actualizar' }).click();
  await reloaded;
  await expect(page.getByRole('heading', { name: 'Hoy', level: 1 })).toBeVisible();
  await expect.poll(() => page.evaluate(() => caches.keys())).toEqual(['coachdesk-cliente-nueva']);
  await expect(page.getByText('Sin conexión')).toHaveCount(0);
});
