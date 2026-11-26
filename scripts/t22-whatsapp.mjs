// T-22: prueba MANUAL y descartable. No es parte de la app ni se empaqueta en el instalador.
// Uso:   npx electron scripts/t22-whatsapp.mjs <caso> [--dry]
// Casos: 1 | 2 | 3 (mismo enlace; cambia tu entorno), 4a (8 dígitos), 4b (teléfono inválido),
//        5 (texto con caracteres especiales), 6 (enlace que no es de WhatsApp).
// --dry: arma y valida, pero NO llama a shell.openExternal.
// Los datos son ficticios: el número 8888 7777 no pertenece a nadie conocido.
import { app, shell } from 'electron';
import { buildReminderText, buildWhatsAppLink, isWhatsAppLink } from '../src/main/whatsapp/link.ts';

const reminder = buildReminderText({
  name: 'Ana Ficticia',
  amount: '₡25 000',
  dueDate: '5 de diciembre de 2026',
});
const special = 'Año ñandú, canción\nSegunda línea: plan A&B #1 al 100% ¿listo?';

// Cada caso devuelve el resultado de armar el enlace (o uno ajeno, en el caso 6).
const cases = {
  1: () => buildWhatsAppLink('+506 8888 7777', reminder),
  2: () => buildWhatsAppLink('+506 8888 7777', reminder),
  3: () => buildWhatsAppLink('+506 8888 7777', reminder),
  '4a': () => buildWhatsAppLink('8888 7777', reminder),
  '4b': () => buildWhatsAppLink('123', reminder),
  5: () => buildWhatsAppLink('+506 8888 7777', special),
  6: () => ({ ok: true, url: 'https://example.com/50688887777?text=hola' }),
};

const caseId = process.argv.slice(2).find((arg) => !arg.startsWith('--'));
const dry = process.argv.includes('--dry');

async function run() {
  const build = cases[caseId];
  if (!build) {
    console.log(`Caso desconocido: ${caseId}. Casos válidos: ${Object.keys(cases).join(', ')}`);
    return;
  }

  const built = build();
  if (!built.ok) {
    console.log(`Caso ${caseId}: la función rechazó armar el enlace (${built.reason}).`);
    console.log('openExternal NO se llamó.');
    return;
  }

  console.log(`Caso ${caseId}: enlace = ${built.url}`);
  // Misma barrera que usará la app: nada que no sea WhatsApp llega a openExternal.
  if (!isWhatsAppLink(built.url)) {
    console.log('Rechazado: no es un enlace de WhatsApp. openExternal NO se llamó.');
    return;
  }
  if (dry) {
    console.log('--dry: enlace válido, no se abrió nada.');
    return;
  }

  const start = Date.now();
  try {
    await shell.openExternal(built.url);
    console.log(`openExternal RESOLVIÓ a los ${Date.now() - start} ms. Anotá qué viste en pantalla.`);
  } catch (error) {
    console.log(`openExternal LANZÓ ERROR a los ${Date.now() - start} ms: ${error.message}`);
  }
}

app.whenReady().then(async () => {
  try {
    await run();
  } finally {
    app.quit();
  }
});
