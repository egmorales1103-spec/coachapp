import type { Page } from '@playwright/test';
import {
  FAKE_CODE,
  fakeInvitationPath,
  OTHER_FAKE_CODE,
} from '../../tests/support/fake-client-platform';
import { enterWithLink, expect, openSection, test } from './client-test';

const eventsOf = (platform: { clients: Map<string, { events: { type: string }[] }> }) =>
  platform.clients.get(FAKE_CODE)?.events ?? [];

async function waitForOfflineReady(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }),
      );
    }
  });
}

const progressText = (page: Page, done: number) =>
  page.getByText(`${done} de 16 series`, { exact: true });

test('entra con el enlace, consiente y ve Hoy', async ({ page, platform }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/status of 40[13]/.test(message.text())) {
      problems.push(message.text());
    }
  });
  await page.goto(fakeInvitationPath(FAKE_CODE));
  await expect(page.getByLabel('Código de invitación')).toHaveValue('F1CT-1C1A-0001-AAAA');
  expect(page.url()).not.toContain('codigo');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Antes de empezar, tus datos' })).toBeVisible();
  await expect(page.getByText('Pierna y glúteo')).toHaveCount(0);
  await page.getByRole('button', { name: 'Acepto y quiero entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Pierna y glúteo' })).toBeVisible();
  await expect(page.getByText('Vencido')).toBeVisible();
  expect(platform.clients.get(FAKE_CODE)?.consentVersion).toBe(1);
  expect(problems).toEqual([]);
});

test('puede llevarse sus datos y pedir el borrado sin aceptar', async ({ page, platform }) => {
  await page.goto(fakeInvitationPath(FAKE_CODE));
  await page.getByRole('button', { name: 'Entrar' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar mis datos' }).click();
  await page.getByRole('button', { name: 'Descargar', exact: true }).click();
  await download;
  await page.getByRole('button', { name: 'Pedir que borren mis datos' }).click();
  await page.getByRole('button', { name: 'Pedir el borrado' }).click();
  await expect(page.getByText('El pedido está enviado.')).toBeVisible();
  expect(eventsOf(platform).at(-1)?.type).toBe('deletion-request');
  expect(platform.clients.get(FAKE_CODE)?.consentVersion).toBeNull();
  await page.getByRole('button', { name: 'No acepto, salir' }).click();
  await expect(page.getByRole('heading', { name: 'Cerraste la sesión' })).toBeVisible();
});

test('explica un código mal escrito y uno que no sirve', async ({ page }) => {
  await page.goto('/entrar');
  const field = page.getByLabel('Código de invitación');
  await field.fill('ABC');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('form', { name: 'Entrar' }).getByRole('alert')).toBeVisible();
  await field.fill('ABCD-EFGH-JKMN-PQRS');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('form', { name: 'Entrar' }).getByRole('alert')).toContainText(
    'El código no es válido',
  );
});

test('entrena completo con recarga a la mitad y un corte de internet', async ({
  page,
  context,
  platform,
}) => {
  await enterWithLink(page);
  await waitForOfflineReady(page);
  await page.getByRole('button', { name: 'Empezar' }).click();
  await page.getByRole('button', { name: 'Una repetición más' }).click();
  await page.getByRole('button', { name: 'Registrar serie 1' }).click();
  await expect(progressText(page, 1)).toBeVisible();
  const timer = page.getByRole('timer');
  await expect(timer).toBeVisible();

  await page.waitForTimeout(2_000);
  await page.reload();
  await expect(progressText(page, 1)).toBeVisible();
  await expect(timer).toContainText(/1:5\d/);
  await expect(page.getByText('11 × 40 kg')).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(progressText(page, 1)).toBeVisible();
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(progressText(page, 0)).toBeVisible();

  for (let done = 0; done < 16; done += 1) {
    await page.getByRole('button', { name: /^Registrar serie/ }).click();
    if (done === 15) break;
    await expect(progressText(page, done + 1)).toBeVisible();
    await page.getByRole('button', { name: 'Saltar descanso' }).click();
  }
  await page.getByRole('button', { name: 'Guardar entrenamiento' }).click();
  await expect(page.getByText('Entrenamiento hecho')).toBeVisible();
  await expect(page.getByText(/Sin conexión · 1 por enviar/)).toBeVisible();
  const workoutsBefore = eventsOf(platform).filter(({ type }) => type === 'workout').length;

  await context.setOffline(false);
  await expect(page.getByText(/por enviar/)).toHaveCount(0);
  await expect
    .poll(() => eventsOf(platform).filter(({ type }) => type === 'workout').length)
    .toBe(workoutsBefore + 1);
});

test('termina antes solo con confirmación y puede retomar', async ({ page }) => {
  await enterWithLink(page);
  await page.getByRole('button', { name: 'Empezar' }).click();
  await page.getByRole('button', { name: 'Registrar serie 1' }).click();
  await page.getByRole('button', { name: 'Cerrar y seguir después' }).click();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('button', { name: 'Saltar ejercicio' }).click();
  await expect(page.getByRole('heading', { name: 'Peso muerto rumano' })).toBeVisible();
  await page.getByRole('button', { name: 'Ver lo que sigue' }).click();
  await page.getByRole('button', { name: 'Terminar antes' }).click();
  await page.getByRole('button', { name: 'Terminar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Hasta aquí hoy' })).toBeVisible();
  await page.getByRole('button', { name: 'Seguir entrenando' }).click();
  await expect(progressText(page, 1)).toBeVisible();
});

test('marca comidas, cambia de día y pide un plan', async ({ page, platform }) => {
  await enterWithLink(page);
  await openSection(page, 'Dieta');
  await expect(page.getByText('Medio aguacate')).toBeVisible();
  await page.getByRole('button', { name: 'Almuerzo: marcar como hecha' }).click();
  await expect(page.getByRole('button', { name: 'Almuerzo: hecha' })).toBeVisible();
  await expect.poll(() => eventsOf(platform).at(-1)?.type).toBe('meal-check');

  await openSection(page, 'Cuenta');
  await page.getByRole('button', { name: 'Pedir este plan: Pareja' }).click();
  await expect(page.getByText('Aquí no se cobra nada')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Pedir este plan' }).click();
  await expect(page.getByText('Pedido hoy')).toBeVisible();
  await expect.poll(() => eventsOf(platform).at(-1)?.type).toBe('plan-request');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Descargar mis datos/ }).click();
  await page.getByRole('button', { name: 'Descargar', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('mis-datos-coachdesk.json');
});

test('un registro rechazado queda a la vista', async ({ page, platform }) => {
  await enterWithLink(page);
  await page.route('**/api/client/events', (route) =>
    route.fulfill({ status: 400, json: { error: { code: 'x', message: 'Dato no válido.' } } }),
  );
  await openSection(page, 'Dieta');
  await page.getByRole('button', { name: 'Cena: marcar como hecha' }).click();
  await openSection(page, 'Cuenta');
  await expect(page.getByText('Dato no válido.')).toBeVisible();
  await page.unroute('**/api/client/events');
  await page.getByRole('button', { name: /Reintentar/ }).click();
  await expect(page.getByText('Dato no válido.')).toHaveCount(0);
  expect(eventsOf(platform).at(-1)?.type).toBe('meal-check');
});

test('al retirar el acceso borra los datos y no los mezcla con otro cliente', async ({
  page,
  platform,
}) => {
  await enterWithLink(page);
  platform.closeSessions();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tu sesión terminó' })).toBeVisible();
  const stored = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open('coachdesk-cliente');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const all = request.result.transaction('state').objectStore('state').getAllKeys();
          all.onsuccess = () => resolve(all.result);
        };
      }),
  );
  expect(stored).toEqual([]);
  await enterWithLink(page, OTHER_FAKE_CODE);
  await openSection(page, 'Cuenta');
  await expect(page.getByRole('heading', { name: 'Hugo Ficticio Araya' })).toBeVisible();
  await expect(page.getByText('Gabriela')).toHaveCount(0);
});

test('nunca guarda respuestas de la API en la caché', async ({ page }) => {
  await enterWithLink(page);
  await waitForOfflineReady(page);
  await page.reload();
  const cached = await page.evaluate(async () => {
    const names = await caches.keys();
    const requests = await Promise.all(names.map(async (name) => (await caches.open(name)).keys()));
    return requests.flat().map(({ url }) => new URL(url).pathname);
  });
  expect(cached).toContain('/');
  expect(cached.filter((path) => path.startsWith('/api/'))).toEqual([]);
});

test('Cuerpo funciona sin 3D y con teclado', async ({ page }) => {
  await enterWithLink(page);
  await openSection(page, 'Cuerpo');
  await page.getByRole('radio', { name: 'Peso corporal' }).press('Space');
  await page.getByRole('link', { name: /Pectoral mayor/ }).press('Enter');
  await expect(page.getByRole('button', { name: /Flexión de brazos/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Press de banca/ })).toHaveCount(0);
});

test('nada se sale a lo ancho y todo lo tocable mide 44 px', async ({ page }) => {
  await enterWithLink(page);
  for (const name of ['Hoy', 'Rutinas', 'Dieta', 'Cuerpo', 'Cuenta']) {
    await openSection(page, name);
    const report = await page.evaluate(() => {
      const isSmall = (element: Element) => {
        const { width, height } = element.getBoundingClientRect();
        return width > 1 && height > 1 && (width < 43.5 || height < 43.5);
      };
      return {
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        small: [...document.querySelectorAll('button, a[href], label:has(input)')]
          .filter(isSmall)
          .map((element) => element.textContent),
      };
    });
    expect(report, name).toEqual({ overflow: 0, small: [] });
  }
});

test.describe('día sin entrenamiento', () => {
  test.use({ trainsToday: false });

  test('dice que descansa y cuándo sigue', async ({ page }) => {
    await enterWithLink(page);
    await expect(page.getByRole('heading', { name: 'Hoy descansás' })).toBeVisible();
    await expect(page.getByText('Mañana te toca Pierna y glúteo.')).toBeVisible();
  });
});
