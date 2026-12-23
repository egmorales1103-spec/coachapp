import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { button } from '../support/coach-steps';
import type { DesktopApp } from '../support/desktop-app';
import { capture } from './captures';
import { test } from './world';

const LEAD = 'Ana Inventada Solano';
const LATE_CONTACT = 'Contacto posterior a la copia';

async function addContact({ page }: DesktopApp, name: string, phone: string): Promise<void> {
  await page.getByLabel('Nombre del contacto').fill(name);
  await page.getByLabel('Teléfono').fill(phone);
  await button(page, 'Guardar').click();
  await expect(button(page, name)).toBeVisible();
}

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

test('contactos, pipeline, seguimientos, planes, cobros, respaldo y restauración', async ({
  world: { coach, folder },
}, { project }) => {
  test.skip(project.name === 'celular', 'La app del coach es de escritorio');
  const shot = (name: string) => capture(coach.page, project.name, `negocio-${name}`);
  await coach.resize(1366, 768);

  await test.step('contactos y seguimientos', async () => {
    const { page } = coach;
    await coach.goTo('Contactos');
    await page.getByLabel('Origen').selectOption('Instagram');
    await addContact(coach, LEAD, '1000 0001');
    await page.getByRole('searchbox').fill('inventada');
    await button(page, LEAD).click();
    await button(page, 'Fijar seguimiento').click();
    await page.getByLabel('Nota').fill('Enviar precios');
    await button(page, 'Guardar').click();
    await coach.goTo('Seguimientos');
    await expect(page.getByText('Enviar precios')).toBeVisible();
    await shot('01-seguimientos');
    await button(page, new RegExp(`^${LEAD}`)).click();
    await button(page, 'Marcar como hecho').click();
    await expect(page.getByText('Sin seguimiento pendiente')).toBeVisible();
  });

  await test.step('pipeline', async () => {
    const { page } = coach;
    await coach.goTo('Pipeline');
    await region(page, 'Lead').getByText('Mover a…').click();
    await region(page, 'Lead')
      .getByRole('button', { name: /Contactado/ })
      .click();
    await expect(
      region(page, 'Contactado').getByRole('button', { name: new RegExp(`^${LEAD}`) }),
    ).toBeVisible();
    await shot('02-pipeline');
  });

  await test.step('planes y conversión a cliente', async () => {
    const { page } = coach;
    await coach.goTo('Planes');
    await button(page, 'Crear plan').first().click();
    await page.getByLabel('Nombre del plan').fill('Mensual');
    await page.getByLabel('Precio mensual (₡)').fill('25000');
    await button(page, 'Guardar').click();
    await expect(page.getByRole('cell', { name: '₡25 000' })).toBeVisible();
    await shot('03-planes');
    await coach.openContact(LEAD);
    await button(page, 'Convertir a cliente').click();
    await page.getByLabel('Plan', { exact: true }).selectOption({ index: 1 });
    await button(page, 'Convertir y crear 1 cobro').click();
    await expect(page.getByRole('heading', { name: 'Membresías y cobros' })).toBeVisible();
    await shot('04-cliente');
  });

  await test.step('cobros', async () => {
    const { page } = coach;
    await coach.goTo('Cobros');
    await expect(page.getByText('1 cobro · ₡25 000')).toBeVisible();
    await button(page, /^Registrar pago: /).click();
    await button(page, 'Registrar el pago').click();
    await expect(page.getByText('Pago registrado.')).toBeVisible();
    await button(page, 'Pagados').click();
    await button(page, /^Anular pago: /).click();
    await page.getByLabel('Motivo').fill('Anotado por error');
    await button(page, 'Anular el pago').click();
    await button(page, 'Por cobrar').click();
    await button(page, /^Registrar pago: /).click();
    await button(page, 'Registrar el pago').click();
    await button(page, 'Pagados').click();
    await expect(page.getByRole('cell', { name: 'Pagado', exact: false }).first()).toBeVisible();
    await shot('05-cobros');
    await coach.goTo('Inicio');
    await expect(page.getByText('₡25 000').first()).toBeVisible();
    await shot('06-inicio');
  });

  await test.step('respaldo y restauración', async () => {
    const backups = join(folder, 'copias');
    mkdirSync(backups);
    await coach.answerFilePicker(backups);
    await coach.goTo('Respaldo');
    await region(coach.page, 'Respaldo')
      .getByRole('button', { name: 'Elegir carpeta' })
      .first()
      .click();
    const copies = coach.page.getByRole('table', { name: 'Copias para restaurar' });
    await expect(copies.getByRole('row')).toHaveCount(2);
    await shot('07-respaldo');
    await coach.goTo('Contactos');
    await addContact(coach, LATE_CONTACT, '1000 0002');
    await coach.goTo('Respaldo');
    await copies
      .getByRole('button', { name: /Restaurar/ })
      .first()
      .click();
    await shot('08-restaurar');
    await coach.restoreAndReopen(() => button(coach.page, 'Restaurar y reiniciar').click());
    await coach.goTo('Contactos');
    await expect(button(coach.page, LEAD)).toBeVisible();
    await expect(button(coach.page, LATE_CONTACT)).toBeHidden();
    await coach.goTo('Cobros');
    await button(coach.page, 'Pagados').click();
    await expect(coach.page.getByText('1 cobro · ₡25 000')).toBeVisible();
    await shot('09-restaurado');
  });
});
