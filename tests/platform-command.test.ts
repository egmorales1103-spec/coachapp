import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const WAIT = { timeout: 20_000, interval: 10 };
const INTERRUPT = `process.on('message', () => process.emit('SIGINT'));`;

const FAKE_BUILD = `
import { appendFileSync } from 'node:fs';
const name = process.argv.at(-1);
appendFileSync(process.env.REGISTRO, name + ' ' + process.pid + '\\n');
setTimeout(() => {}, 300);
`;

const FAKE_SERVER = `
import { appendFileSync, writeFileSync } from 'node:fs';
const announce = () => process.send({ urls: ['http://127.0.0.1:1'] });
writeFileSync(process.env.COACHDESK_SERVIDOR_BASE, '');
process.on('message', () => {
  announce();
  setTimeout(() => process.exit(0), 200);
});
appendFileSync(process.env.REGISTRO, 'servidor ' + process.pid + '\\n');
if (process.env.SERVIDOR_LENTO !== '1') announce();
`;

const FAKE_DESKTOP = `
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
appendFileSync(process.env.REGISTRO, 'ventana ' + child.pid + '\\n');
appendFileSync(process.env.REGISTRO, 'escritorio ' + process.pid + '\\n');
setInterval(() => {}, 1000);
`;

let folder: string;
let temporary: string;
let registry: string;
let launcher: ChildProcess | null;

const addFile = (path: string, contents: string): void => {
  mkdirSync(dirname(join(folder, path)), { recursive: true });
  writeFileSync(join(folder, path), contents);
};

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-comando-'));
  temporary = join(folder, 'temporal');
  registry = join(folder, 'registro.txt');
  launcher = null;
  mkdirSync(temporary);
  addFile('package.json', '{"type":"module"}');
  addFile('interrupt.mjs', INTERRUPT);
  addFile('vite.client.config.ts', '');
  addFile('node_modules/vite/bin/vite.js', FAKE_BUILD);
  addFile('dist-plataforma/server/index.js', FAKE_SERVER);
  addFile('node_modules/electron-vite/bin/electron-vite.js', FAKE_DESKTOP);
  mkdirSync(join(folder, 'scripts'));
  for (const script of ['plataforma.mjs', 'plataforma-historial.mjs']) {
    copyFileSync(join(import.meta.dirname, '../scripts', script), join(folder, 'scripts', script));
  }
});

const started = (): Map<string, number> =>
  new Map(
    (existsSync(registry) ? readFileSync(registry, 'utf8') : '')
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split(' '))
      .map(([name = '', pid]) => [name, Number(pid)]),
  );

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH') return false;
    throw error;
  }
}

afterEach(() => {
  if (launcher?.exitCode === null) launcher.kill();
  for (const pid of started().values()) if (isAlive(pid)) process.kill(pid);
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

function launch(isServerSlow: boolean): ChildProcess {
  const preload = new URL(`file:///${join(folder, 'interrupt.mjs').replaceAll('\\', '/')}`).href;
  return spawn(process.execPath, ['--import', preload, join(folder, 'scripts/plataforma.mjs')], {
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    env: {
      ...process.env,
      TEMP: temporary,
      TMP: temporary,
      TMPDIR: temporary,
      REGISTRO: registry,
      SERVIDOR_LENTO: isServerSlow ? '1' : '0',
    },
  });
}

describe('cerrar el comando de la plataforma', () => {
  it.each([
    ['vite.client.config.ts', ['vite.client.config.ts'], true],
    ['vite.server.config.ts', ['vite.client.config.ts', 'vite.server.config.ts'], true],
    ['servidor', ['vite.client.config.ts', 'vite.server.config.ts', 'servidor'], true],
    [
      'escritorio',
      ['vite.client.config.ts', 'vite.server.config.ts', 'servidor', 'ventana', 'escritorio'],
      false,
    ],
  ])(
    'durante %s no deja procesos ni carpeta temporal',
    async (stage, expected, isServerSlow) => {
      const command = launch(isServerSlow);
      launcher = command;
      await vi.waitFor(() => expect(started().has(stage)).toBe(true), WAIT);
      const exit = once(command, 'exit');
      command.send('interrumpir');
      expect(await exit).toEqual([0, null]);
      expect([...started().keys()]).toEqual(expected);
      await vi.waitFor(() => expect([...started().values()].filter(isAlive)).toEqual([]), WAIT);
      expect(readdirSync(temporary)).toEqual([]);
    },
    30_000,
  );
});
