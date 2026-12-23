import type { Page } from '@playwright/test';
import {
  FAKE_CODE,
  fakeInvitationPath,
  OTHER_FAKE_CODE,
} from '../../tests/support/fake-client-platform';
import { enterWithLink, expect, openSection, test } from './client-test';

async function fillStorage(page: Page): Promise<void> {
  await page.addInitScript(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('Sin espacio', 'QuotaExceededError');
    };
  });
}

const notSaving = (page: Page) => page.getByText(/no está guardando los cambios/);

test('sin espacio, la primera entrada sigue y avisa en cada paso', async ({ page }) => {
  await fillStorage(page);
  await page.goto(fakeInvitationPath(FAKE_CODE));
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('button', { name: 'Acepto y quiero entrar' })).toBeVisible();
  await expect(notSaving(page)).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await page.getByRole('button', { name: 'Acepto y quiero entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Pierna y glúteo' })).toBeVisible();
  await expect(page.getByText('Sin guardar aquí')).toBeVisible();
});

test('sin espacio, al reabrir sigue el entrenamiento y lo envía', async ({ page, platform }) => {
  await enterWithLink(page);
  await page.getByRole('button', { name: 'Empezar' }).click();
  await page.getByRole('button', { name: 'Registrar serie 1' }).click();
  await expect(page.getByRole('timer')).toBeVisible();
  await fillStorage(page);
  await page.reload();
  await expect(notSaving(page)).toBeVisible();
  await expect(page.getByText('1 de 16 series', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Saltar descanso' }).click();
  await page.getByRole('button', { name: 'Registrar serie 2' }).click();
  await page.getByRole('button', { name: 'Ver lo que sigue' }).click();
  await page.getByRole('button', { name: 'Terminar antes' }).click();
  await page.getByRole('button', { name: 'Terminar', exact: true }).click();
  await page.getByRole('button', { name: 'Guardar entrenamiento' }).click();
  await expect
    .poll(() => {
      const last = platform.clients.get(FAKE_CODE)?.events.at(-1);
      return last?.type === 'workout' ? last.sets.length : 0;
    })
    .toBe(2);
});

test('si el pedido de borrado no se guarda ni llega, lo dice en el diálogo', async ({
  page,
  context,
}) => {
  await enterWithLink(page);
  await openSection(page, 'Cuenta');
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('Sin espacio', 'QuotaExceededError');
    };
  });
  await context.setOffline(true);
  await page.getByRole('button', { name: /Pedir que borren mis datos/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Pedir el borrado' }).click();
  await expect(dialog.getByRole('alert')).toContainText('todavía no quedó guardado');
  await context.setOffline(false);
  await dialog.getByRole('button', { name: 'Probar de nuevo' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Pediste borrar tus datos')).toBeVisible();
});

test('recuerda el pedido de borrado sin aceptar al recargar', async ({ page }) => {
  await page.goto(fakeInvitationPath(FAKE_CODE));
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('button', { name: 'Pedir que borren mis datos' }).click();
  await page.getByRole('button', { name: 'Pedir el borrado' }).click();
  await expect(page.getByText('El pedido está enviado.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('El pedido está enviado.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pedir que borren mis datos' })).toHaveCount(0);
});

test('con el teclado, el foco pasa de registrar a descansar y a la serie que sigue', async ({
  page,
}) => {
  await enterWithLink(page);
  await page.getByRole('button', { name: 'Empezar' }).press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await page.getByRole('button', { name: 'Registrar serie 1' }).press('Enter');
  const skip = page.getByRole('button', { name: 'Saltar descanso' });
  await expect(skip).toBeFocused();
  await expect(page.getByText('Serie 1 registrada. Descanso de 2:00.')).toBeAttached();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Registrar serie 2' })).toBeFocused();
  await expect(page.getByText('Sigue Sentadilla con barra, serie 2 de 4.')).toBeAttached();
});

test('avisa que el espacio está lleno', async ({ page }) => {
  await enterWithLink(page);
  await page.route('**/api/client/events', (route) =>
    route.fulfill({ status: 507, json: { error: { code: 'storage-full', message: 'Lleno.' } } }),
  );
  await openSection(page, 'Dieta');
  await page.getByRole('button', { name: 'Cena: marcar como hecha' }).click();
  await expect(page.getByText('Tu espacio está lleno. Avisale a tu coach')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cena: hecha' })).toBeVisible();
});

test('cerrar sesión sin respuesta borra aquí y termina al volver la conexión', async ({
  page,
  context,
}) => {
  await enterWithLink(page);
  await openSection(page, 'Cuenta');
  await context.setOffline(true);
  await page.getByRole('button', { name: /Cerrar sesión/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByText('Falta avisarle al servidor')).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText('Falta avisarle al servidor')).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel('Código de invitación')).toBeVisible();
});

test('si el dispositivo no deja borrar al salir, al reabrir no muestra los datos', async ({
  page,
  context,
}) => {
  await enterWithLink(page);
  await openSection(page, 'Cuenta');
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('Sin espacio', 'QuotaExceededError');
    };
    IDBObjectStore.prototype.delete = () => {
      throw new DOMException('Sin espacio', 'QuotaExceededError');
    };
  });
  await context.setOffline(true);
  await page.getByRole('button', { name: /Cerrar sesión/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByLabel('Código de invitación')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Código de invitación')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Hoy', level: 1 })).toHaveCount(0);
  await context.setOffline(false);
  await expect(page.getByText('Falta avisarle al servidor')).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel('Código de invitación')).toBeVisible();
});

test('lo que quedó de otra persona se explica antes de borrarlo', async ({
  page,
  context,
  platform,
}) => {
  await enterWithLink(page);
  await context.setOffline(true);
  await openSection(page, 'Dieta');
  await page.getByRole('button', { name: 'Cena: marcar como hecha' }).click();
  await expect(page.getByText(/1 por enviar/)).toBeVisible();
  platform.closeSessions();
  await context.setOffline(false);
  await expect(page.getByText('1 registro quedó sin enviar')).toBeVisible();
  await enterWithLink(page, OTHER_FAKE_CODE);
  await expect(page.getByText('1 registro no se puede enviar')).toBeVisible();
  await page.getByRole('button', { name: 'Entendido, borrarlos' }).click();
  await expect(page.getByText('1 registro no se puede enviar')).toHaveCount(0);
  expect(platform.clients.get(OTHER_FAKE_CODE)?.events).toEqual([]);
});

test('dos pestañas no se pisan el entrenamiento', async ({ page, context }) => {
  await enterWithLink(page);
  await page.getByRole('button', { name: 'Empezar' }).click();
  const other = await context.newPage();
  await other.goto('/#/entrenar');
  await other.getByRole('button', { name: 'Registrar serie 1' }).click();
  await expect(page.getByText('1 de 16 series', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Saltar descanso' }).click();
  await expect(other.getByRole('button', { name: 'Registrar serie 2' })).toBeVisible();
});
