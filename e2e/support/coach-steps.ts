import { expect, type Page } from '@playwright/test';
import type { DesktopApp } from './desktop-app';
import type { PlatformServerProcess } from './platform-server';

export const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });

export async function createRoutine(app: DesktopApp, name: string): Promise<void> {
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

export async function createPlan(app: DesktopApp, name: string, amount: string): Promise<void> {
  const { page } = app;
  await app.goTo('Planes');
  await button(page, 'Crear plan').first().click();
  await page.getByLabel('Nombre del plan').fill(name);
  await page.getByLabel('Precio mensual (₡)').fill(amount);
  await button(page, 'Guardar').click();
  await expect(page.getByRole('cell', { name, exact: true })).toBeVisible();
}

export async function createDiet(app: DesktopApp, name: string): Promise<void> {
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

export async function saveProgram(page: Page): Promise<void> {
  await page.keyboard.press('Control+s');
  await expect(page.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible();
}

export async function assignTemplate(
  app: DesktopApp,
  section: string,
  client: string,
): Promise<void> {
  await app.goTo(section);
  await button(app.page, /^Asignar/)
    .first()
    .click();
  const dialog = app.page.getByRole('dialog');
  await dialog.getByText(client).click();
  await expect(app.page.getByText(client).first()).toBeVisible();
}

export async function publish(page: Page): Promise<void> {
  await button(page, /^Publicar/).click();
}

export async function publishNaming(page: Page): Promise<void> {
  await publish(page);
  await page.getByRole('dialog').getByRole('textbox').fill('Coach Ficticio');
  await button(page, 'Guardar y publicar').click();
}

export async function inviteWithLink(page: Page): Promise<{ code: string; link: string }> {
  await button(page, /^(Invitar|Generar otro código|Volver a invitar)/).click();
  const code = await page.getByLabel(/^Código/).inputValue();
  const link = await page.getByLabel('Enlace', { exact: true }).inputValue();
  await expect(page.getByText('El código ya sirve')).toBeVisible();
  await button(page, 'Listo, ya lo copié').click();
  return { code, link };
}

export const invite = async (page: Page): Promise<string> => (await inviteWithLink(page)).code;

export async function openNewInstallation(
  app: DesktopApp,
  server: PlatformServerProcess | null,
): Promise<void> {
  await app.open(server);
  await app.createPassword();
}
