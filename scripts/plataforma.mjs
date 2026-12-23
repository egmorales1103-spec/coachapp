import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadHistory } from './plataforma-historial.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SERVER_ONLY_OPTION = '--solo-servidor';
const START_TIMEOUT_MS = 20_000;
const CLOSE_TIMEOUT_MS = 6000;
const PUBLISH_TIMEOUT_MS = 60_000;
const KEPT_LINES = 40;
const DETAIL_OPTION = '--detalle';
const PUBLISHED_LINE = /PUT \/api\/coach\/clients\/:cliente\/snapshot 200/g;
const DEMO_CLIENTS = [
  {
    name: 'Gabriela Ficticia Núñez',
    code: 'GABR-1E1A-F1CT-1C1A',
    summary: 'cuatro semanas de historial',
    history: { restEvery: 3, asksPlan: false },
  },
  {
    name: 'Hugo Ficticio Araya',
    code: 'HVG0-F1CT-1C10-ARAY',
    summary: 'cuatro semanas de historial y un plan pedido',
    history: { restEvery: 2, asksPlan: true },
  },
  {
    name: 'Karla Ficticia Brenes',
    code: 'KAR1-AF1C-T1C1-ABRE',
    summary: 'nunca entró: probá con ella la primera vez',
    history: null,
  },
];

const isServerOnly = process.argv.includes(SERVER_ONLY_OPTION);
const showsDetail = process.argv.includes(DETAIL_OPTION);
const running = new Set();
const outputs = new WeakMap();
let dataFolder = null;
let isClosing = false;

const inRoot = (path) => join(ROOT, path);

function assertRunning() {
  if (isClosing) throw new Error('El arranque se canceló.');
}

function startChild(name, args, { env = {}, stdio }) {
  assertRunning();
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio,
    detached: process.platform === 'win32',
    windowsHide: true,
  });
  running.add(child);
  child.on('error', (error) => {
    running.delete(child);
    console.error(`No se pudo iniciar ${name}: ${error.message}`);
    close(1);
  });
  child.on('exit', () => running.delete(child));
  keepOutput(child);
  return child;
}

function keepOutput(child) {
  const lines = [];
  outputs.set(child, lines);
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', (text) => {
      if (showsDetail) process.stdout.write(text);
      lines.push(...text.split(/\r?\n/).filter((line) => line.trim() !== ''));
      lines.splice(0, lines.length - KEPT_LINES);
    });
  }
}

function showOutput(child) {
  if (!showsDetail) console.error(outputs.get(child).join('\n'));
}

function runBuild(name, configFile) {
  return new Promise((resolve, reject) => {
    const child = startChild(
      name,
      [inRoot('node_modules/vite/bin/vite.js'), 'build', '--config', configFile],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    child.on('exit', (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      if (!isClosing) showOutput(child);
      reject(new Error(`No se pudo construir ${name}. Revisá el mensaje de arriba.`));
    });
  });
}

function startServer(enrollmentKey) {
  const child = startChild('el servidor', [inRoot('dist-plataforma/server/index.js')], {
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    env: {
      COACHDESK_ACCESO_CLIENTES: '1',
      COACHDESK_ENTORNO: 'desarrollo',
      COACHDESK_CLAVE_INSCRIPCION: enrollmentKey,
      COACHDESK_SERVIDOR_BASE: join(dataFolder, 'plataforma.db'),
    },
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('El servidor tardó demasiado en arrancar.')),
      START_TIMEOUT_MS,
    );
    child.once('message', ({ urls }) => {
      clearTimeout(timer);
      resolve({ child, urls });
    });
    child.once('exit', () => {
      clearTimeout(timer);
      if (!isClosing) showOutput(child);
      reject(new Error('El servidor se cerró antes de estar listo.'));
    });
  });
}

const startDesktop = (serverUrl, enrollmentKey) =>
  startChild('el escritorio', [inRoot('node_modules/electron-vite/bin/electron-vite.js'), 'dev'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      COACHDESK_DATOS_FICTICIOS: '1',
      COACHDESK_CARPETA_DATOS: join(dataFolder, 'escritorio'),
      COACHDESK_ACCESO_CLIENTES: '1',
      COACHDESK_SERVIDOR_URL: serverUrl,
      COACHDESK_CLAVE_INSCRIPCION: enrollmentKey,
    },
  });

function killTree(child) {
  if (process.platform !== 'win32') {
    child.kill('SIGTERM');
    return;
  }
  const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
    stdio: 'ignore',
    windowsHide: true,
  });
  killer.on('error', (error) => {
    console.error(`No se pudo cerrar el proceso ${child.pid}: ${error.message}`);
  });
}

function stopChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const forced = setTimeout(() => killTree(child), CLOSE_TIMEOUT_MS / 2);
    const abandoned = setTimeout(() => {
      console.error(`El proceso ${child.pid} no respondió al cierre.`);
      resolve();
    }, CLOSE_TIMEOUT_MS);
    child.once('exit', () => {
      clearTimeout(forced);
      clearTimeout(abandoned);
      resolve();
    });
    if (child.connected) child.send('cerrar');
    else killTree(child);
  });
}

async function close(exitCode) {
  if (isClosing) return;
  isClosing = true;
  await Promise.all([...running].map(stopChild));
  if (dataFolder !== null) {
    try {
      rmSync(dataFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch (error) {
      console.error(`No se pudo borrar la carpeta temporal ${dataFolder}: ${error.message}`);
      process.exit(1);
    }
  }
  process.exit(exitCode);
}

function waitForPublications(server) {
  return new Promise((resolve, reject) => {
    let published = 0;
    const finish = (settle) => {
      clearTimeout(timer);
      server.stdout.off('data', count);
      settle();
    };
    const count = (text) => {
      published += text.match(PUBLISHED_LINE)?.length ?? 0;
      if (published >= DEMO_CLIENTS.length) finish(resolve);
    };
    const timer = setTimeout(
      () => finish(() => reject(new Error('La app del coach no llegó a publicar los datos.'))),
      PUBLISH_TIMEOUT_MS,
    );
    server.stdout.on('data', count);
  });
}

async function loadHistories(serverUrl) {
  for (const client of DEMO_CLIENTS) {
    assertRunning();
    if (client.history) await loadHistory(serverUrl, client);
  }
}

function announce(urls, enrollmentKey) {
  const [localUrl] = urls;
  const lines = ['', 'CoachDesk está listo. Todo es ficticio.', ''];
  if (!isServerOnly) lines.push('  App del coach: ya se abrió en su ventana.');
  for (const url of urls) lines.push(`  App del cliente: ${url}`);
  lines.push('');
  if (isServerOnly) {
    lines.push(
      '  Para conectar el escritorio, abrilo con estas variables:',
      '    COACHDESK_DATOS_FICTICIOS=1',
      '    COACHDESK_ACCESO_CLIENTES=1',
      `    COACHDESK_SERVIDOR_URL=${localUrl}`,
      `    COACHDESK_CLAVE_INSCRIPCION=${enrollmentKey}`,
      '  Los códigos de demostración funcionan cuando el escritorio sincroniza.',
    );
  }
  lines.push('  Para entrar como cliente, abrí uno de estos enlaces en el navegador:');
  for (const { name, code, summary } of DEMO_CLIENTS) {
    lines.push(
      '',
      isServerOnly ? `    ${name}` : `    ${name} (${summary})`,
      `      Código: ${code}`,
      `      Enlace: ${localUrl}/entrar#codigo=${code}`,
    );
  }
  lines.push(
    '',
    '  Para ver a dos clientes a la vez, abrí el segundo en una ventana de incógnito.',
    '  Lo que hagan aparece en la app del coach en menos de un minuto.',
    '',
    `  Para cerrar todo: Ctrl+C${isServerOnly ? '' : ', o cerrá la ventana del coach'}.`,
    '  Al cerrar se borran los datos de esta prueba.',
    '',
  );
  console.log(lines.join('\n'));
}

async function main() {
  if (!existsSync(inRoot('vite.client.config.ts'))) {
    throw new Error(
      'Falta la app del cliente (vite.client.config.ts) en esta rama. Integrala y volvé a intentar.',
    );
  }
  console.log('Preparando la app del cliente y el servidor…');
  await runBuild('la app del cliente', 'vite.client.config.ts');
  assertRunning();
  await runBuild('el servidor', 'vite.server.config.ts');
  assertRunning();

  dataFolder = mkdtempSync(join(tmpdir(), 'coachdesk-plataforma-'));
  const enrollmentKey = randomBytes(32).toString('base64url');
  const { child: server, urls } = await startServer(enrollmentKey);
  assertRunning();
  server.on('exit', () => {
    if (!isClosing) console.error('El servidor se cerró.');
    close(1);
  });
  if (!isServerOnly) {
    console.log('Abriendo la app del coach con datos ficticios…');
    const published = waitForPublications(server);
    const desktop = startDesktop(urls[0], enrollmentKey);
    desktop.on('exit', (code) => {
      if (code && !isClosing) showOutput(desktop);
      close(code ?? 0);
    });
    await published;
    await loadHistories(urls[0]);
    assertRunning();
  }
  announce(urls, enrollmentKey);
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
  process.on(signal, () => close(0));
}

main().catch((error) => {
  if (!isClosing) console.error(error.message);
  close(1);
});
