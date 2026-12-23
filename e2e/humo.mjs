import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from '@playwright/test';

const SECTIONS = [
  'Inicio',
  'Contactos',
  'Pipeline',
  'Seguimientos',
  'Planes',
  'Cobros',
  'Rutinas',
  'Dietas',
  'Cuerpo',
  'Respaldo',
];
const profile = mkdtempSync(join(tmpdir(), 'coachdesk-humo-'));
const app = await _electron.launch({
  args: ['.'],
  env: { ...process.env, COACHDESK_CARPETA_DATOS: profile, COACHDESK_DATOS_FICTICIOS: '1' },
});
const problems = [];

try {
  const page = await app.firstWindow();
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  const dataPath = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'));
  if (!dataPath.startsWith(profile)) throw new Error('La prueba no quedó en su carpeta temporal');
  for (const name of SECTIONS) {
    await page.getByRole('button', { name, exact: true }).click();
    await page.getByRole('heading', { level: 1, name }).waitFor({ timeout: 10_000 });
  }
  await page.getByRole('button', { name: 'Contactos', exact: true }).click();
  await page.getByText('Gabriela Ficticia Núñez').first().waitFor();
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

if (problems.length > 0) throw new Error(`Errores en la interfaz: ${problems.join(' | ')}`);
console.log(`La app arranca y abre sus ${SECTIONS.length} secciones`);
