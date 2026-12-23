import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { FAKE_CODE, fakeInvitationPath } from '../../tests/support/fake-client-platform';
import { enterWithLink, expect, openSection, test } from './client-test';

const FOLDER =
  process.env.CAPTURAS_CLIENTE ??
  join(import.meta.dirname, '..', '..', 'docs', 'plataforma', 'capturas', 'cliente');

test.skip(!process.env.CAPTURAS, 'Las capturas se generan solo con CAPTURAS=1');

async function capture(page: Page, name: string, fullPage = false): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  await page.screenshot({
    path: join(FOLDER, `${test.info().project.name}-${name}.png`),
    fullPage,
  });
}

test('recorrido para las capturas', async ({ page }) => {
  await page.goto(fakeInvitationPath(FAKE_CODE));
  await capture(page, 'entrar');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('button', { name: 'Acepto y quiero entrar' })).toBeVisible();
  await capture(page, 'permiso', true);
  await page.getByRole('button', { name: 'Acepto y quiero entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Hoy', level: 1 })).toBeVisible();
  await capture(page, 'hoy');
  await capture(page, 'hoy-completo', true);
  await openSection(page, 'Rutinas');
  await capture(page, 'rutinas');
  await page.getByRole('link', { name: /Pierna y glúteo/ }).click();
  await capture(page, 'dia');
  await page.getByRole('button', { name: /Sentadilla con barra/ }).click();
  await capture(page, 'ejercicio');
  await page.getByRole('button', { name: 'Cerrar' }).click();
  await openSection(page, 'Dieta');
  await capture(page, 'dieta');
  await openSection(page, 'Cuerpo');
  await capture(page, 'cuerpo', true);
  await page.getByRole('link', { name: /Glúteo mayor/ }).click();
  await capture(page, 'musculo');
  await openSection(page, 'Cuenta');
  await capture(page, 'cuenta', true);
  await page.getByRole('button', { name: 'Pedir este plan: Pareja' }).click();
  await capture(page, 'plan');
  await page.getByRole('button', { name: 'Ahora no' }).click();
  await openSection(page, 'Hoy');
  await page.getByRole('button', { name: 'Empezar' }).click();
  await capture(page, 'serie');
  await page.getByRole('button', { name: 'Registrar serie 1' }).click();
  await page.waitForTimeout(1500);
  await capture(page, 'descanso');
  await page.getByRole('button', { name: 'Ver lo que sigue' }).click();
  await capture(page, 'plan-entrenamiento');
  await page.getByRole('button', { name: 'Terminar antes' }).click();
  await page.getByRole('button', { name: 'Terminar', exact: true }).click();
  await capture(page, 'resumen');
});

test('entrar en otra sesión no hace falta con el mismo enlace', async ({ page }) => {
  await enterWithLink(page);
  await page.goto('/');
  await page.goto(fakeInvitationPath(FAKE_CODE));
  await capture(page, 'ya-entraste');
});
