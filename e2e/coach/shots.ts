import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Page } from '@playwright/test';

const BASE_URL = 'http://127.0.0.1:5199/';
const output = resolve(process.argv[2] ?? 'test-results/capturas-coach');
const SIZES = [
  { width: 1366, height: 768 },
  { width: 1000, height: 640 },
] as const;

mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });

async function open(page: Page, section: string, scenario = 'normal') {
  await page.goto(`${BASE_URL}?escenario=${scenario}`);
  await page
    .getByRole('navigation', { name: 'Secciones' })
    .getByRole('button', { name: section, exact: true })
    .click();
}

async function openClient(page: Page, scenario = 'normal') {
  await open(page, 'Contactos', scenario);
  await page.getByRole('button', { name: 'Gabriela Ficticia Núñez' }).click();
  await page.getByRole('heading', { name: 'Entrenamientos' }).waitFor();
}

async function openLongNamedClient(page: Page) {
  await open(page, 'Contactos');
  await page.getByRole('button', { name: 'N'.repeat(80) }).click();
  await page.getByRole('heading', { name: 'Entrenamientos' }).waitFor();
}

const problems: string[] = [];

for (const viewport of SIZES) {
  const page = await browser.newPage({ viewport });
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(error.message));
  const shot = (name: string, fullPage = false) =>
    page.screenshot({ path: resolve(output, `${name}-${viewport.width}.png`), fullPage });

  await open(page, 'Rutinas');
  await page.getByRole('button', { name: 'Torso y pierna', exact: true }).waitFor();
  await shot('rutinas');
  await page.getByRole('button', { name: 'Torso y pierna', exact: true }).click();
  await page.getByLabel('Nombre de la rutina').waitFor();
  await shot('constructor');
  await page.getByRole('button', { name: 'Quitar Zancada' }).click();
  await page.getByLabel('Series de Sentadilla con barra').fill('0');
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await shot('constructor-errores');

  await open(page, 'Dietas');
  await page.getByRole('button', { name: 'Semana laboral', exact: true }).click();
  await page.getByLabel('Nombre de la dieta').waitFor();
  await shot('dieta');

  await openClient(page);
  await shot('cliente-completo', true);
  await page
    .getByRole('heading', { name: 'Espacio del cliente' })
    .evaluate((heading) => window.scrollTo(0, heading.getBoundingClientRect().top - 24));
  await shot('cliente');
  await page.getByRole('button', { name: 'Invitar otro dispositivo' }).click();
  await page.getByRole('dialog').waitFor();
  await shot('invitacion');
  await openClient(page, 'pide-borrado');
  await page.getByRole('button', { name: 'Revocar acceso' }).first().click();
  await shot('revocar');

  await open(page, 'Actividad', 'sin-internet');
  await page.getByRole('heading', { name: 'Entrenamientos' }).waitFor();
  await shot('actividad');

  await open(page, 'Inicio', 'cambio-servidor');
  await page.getByText('La sincronización está en pausa').waitFor();
  await shot('servidor');
  await page.getByRole('button', { name: 'Usar la conexión nueva' }).click();
  await shot('servidor-confirmar');
  await open(page, 'Actividad', 'sin-dueno');
  await page.getByRole('heading', { name: 'Entrenamientos' }).waitFor();
  await shot('sin-dueno');

  await open(page, 'Cuerpo');
  await page
    .getByRole('button', { name: /^Dorsal ancho/ })
    .first()
    .click();
  await shot('cuerpo');
  await page.getByRole('button', { name: /^Dominada/ }).click();
  await page.getByRole('button', { name: 'Agregar a una rutina' }).click();
  await page.getByLabel('Día', { exact: true }).waitFor();
  await shot('agregar');
  await page.close();
}

const zoomed = await browser.newPage({ viewport: { width: 667, height: 427 } });
const zoomedShot = (name: string) =>
  zoomed.screenshot({ path: resolve(output, `${name}-zoom.png`), fullPage: true });
await openLongNamedClient(zoomed);
await zoomedShot('nombre-largo');
await openClient(zoomed, 'ex-cliente');
await zoomedShot('ex-cliente');
await open(zoomed, 'Cuerpo', 'pide-borrado');
await zoomed.getByRole('heading', { level: 1 }).waitFor();
await zoomedShot('cuerpo');
await open(zoomed, 'Inicio', 'pide-borrado');
await zoomed.getByText(/plazo de 5/).waitFor();
await zoomedShot('inicio');
await zoomed.close();

await browser.close();
process.stdout.write(
  `${problems.length} errores de consola\n${[...new Set(problems)].join('\n')}\n`,
);
