import type { Page } from '@playwright/test';
import { FAKE_CODE, fakeInvitationPath } from '../../tests/support/fake-client-platform';
import { enterWithLink, expect, openSection, test } from './client-test';

const WIDTH = 320;

test.use({ viewport: { width: WIDTH, height: 640 } });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = '200%';
    });
  });
});

async function expectNothingCut(page: Page, place: string): Promise<void> {
  const report = await page.evaluate((screenWidth) => {
    const isScrollable = (element: Element | null): boolean =>
      element !== null &&
      (getComputedStyle(element).overflowX === 'auto' || isScrollable(element.parentElement));
    const isHidden = (element: Element): boolean =>
      element.closest('.visually-hidden, input') !== null ||
      getComputedStyle(element).clipPath === 'inset(50%)' ||
      getComputedStyle(element).textOverflow === 'ellipsis';
    const root = document.querySelector('dialog[open]') ?? document.body;
    const outside = [...root.querySelectorAll('*')].filter((element) => {
      const { right, left, width } = element.getBoundingClientRect();
      const isOutside = right > screenWidth + 1 || left < -1;
      const isCut = element.scrollWidth > element.clientWidth + 1 && element.clientWidth > 0;
      const isText = [...element.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
      );
      return (
        width > 0 &&
        !isHidden(element) &&
        !isScrollable(element) &&
        (isOutside || (isText && isCut))
      );
    });
    return {
      overflow: Math.max(0, document.documentElement.scrollWidth - screenWidth),
      outside: outside.map(
        (element) => `${element.tagName}.${element.getAttribute('class')}: ${element.textContent}`,
      ),
    };
  }, WIDTH);
  expect.soft(report, place).toEqual({ overflow: 0, outside: [] });
}

test('con letra al 200 % en 320 px todo cabe', async ({ page }) => {
  test.setTimeout(90_000);
  const check = (place: string) => expectNothingCut(page, place);
  await page.goto(fakeInvitationPath(FAKE_CODE));
  await check('entrada');
  expect(
    await page.getByRole('button', { name: 'Entrar' }).evaluate((button) => {
      return Number.parseFloat(getComputedStyle(button).fontSize);
    }),
  ).toBe(36);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('button', { name: 'Acepto y quiero entrar' })).toBeVisible();
  await check('permiso');
  await page.getByRole('button', { name: 'Pedir que borren mis datos' }).click();
  await check('pedido de borrado');
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('button', { name: 'Acepto y quiero entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Hoy', level: 1 })).toBeVisible();
  for (const name of ['Hoy', 'Rutinas', 'Dieta', 'Cuerpo', 'Cuenta']) {
    await openSection(page, name);
    await check(name);
  }
  await page.getByRole('button', { name: 'Pedir este plan: Pareja' }).click();
  await check('pedir plan');
  await page.getByRole('button', { name: 'Ahora no' }).click();
  await page.getByRole('button', { name: /Cerrar sesión/ }).click();
  await check('cerrar sesión');
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await openSection(page, 'Cuerpo');
  await page.getByRole('link', { name: /Glúteo mayor/ }).click();
  await expect(page.locator('[data-ready="true"] canvas')).toBeVisible({ timeout: 20_000 });
  await check('músculo');
  await openSection(page, 'Rutinas');
  await page.getByRole('link', { name: /Pierna y glúteo/ }).click();
  await check('día');
  await page.getByRole('button', { name: /Sentadilla con barra/ }).click();
  await check('ejercicio');
  await page.getByRole('button', { name: 'Cerrar' }).click();
  await openSection(page, 'Hoy');
  await page.getByRole('button', { name: 'Empezar' }).click();
  await check('serie');
  await page.getByRole('button', { name: 'Registrar serie 1' }).click();
  await check('descanso');
  await page.getByRole('button', { name: 'Ver lo que sigue' }).click();
  await check('lo que sigue');
  await page.getByRole('button', { name: 'Terminar antes' }).click();
  await check('terminar');
  await page.getByRole('button', { name: 'Terminar', exact: true }).click();
  await check('resumen');
  await page.getByRole('button', { name: 'Guardar entrenamiento' }).click();
  await expect(page.getByText('Entrenamiento guardado.')).toBeVisible();
  await check('aviso');
});

test('entra igual en 320 px con letra normal', async ({ page }) => {
  await enterWithLink(page);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '';
  });
  await expectNothingCut(page, 'Hoy');
});
