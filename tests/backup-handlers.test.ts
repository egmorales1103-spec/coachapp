import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backUpThenGenerateCharges } from '../src/main/backup/daily';
import {
  type BackupContext,
  chooseBackupFolderHandler,
  getBackupStatusHandler,
  runBackupNowHandler,
} from '../src/main/backup/handlers';
import {
  BACKUP_SETTINGS_FILE,
  readBackupFolder,
  saveBackupFolder,
} from '../src/main/backup/settings';
import type { BackupStatus } from '../src/shared/backup';
import type { Result } from '../src/shared/result';
import { openTestDatabase } from './support/test-database';

const overrides = vi.hoisted(() => ({
  resolve: undefined as ((path: string) => string) | undefined,
  failProbe: false,
}));

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  const realpathSync = Object.assign(
    (...args: Parameters<typeof real.realpathSync>) => real.realpathSync(...args),
    {
      native: (path: string) => overrides.resolve?.(path) ?? real.realpathSync.native(path),
    },
  );
  const writeFileSync: typeof real.writeFileSync = (path, data, options) => {
    if (overrides.failProbe && String(path).includes('.coachdesk-prueba')) {
      throw Object.assign(new Error('simulado'), { code: 'EACCES' });
    }
    real.writeFileSync(path, data, options);
  };
  return { ...real, realpathSync, writeFileSync };
});

const TODAY = '2026-12-11';
const TODAY_COPY = 'coachapp-respaldo-2026-12-11.db';

let root: string;
let dataFolder: string;
let backupFolder: string;
let picked: string | null;
let context: BackupContext;
let consoleSpies: ReturnType<typeof vi.spyOn>[];

const settingsPath = () => join(dataFolder, BACKUP_SETTINGS_FILE);
const files = (folder: string) => readdirSync(folder).sort();

function statusOf(result: Result<BackupStatus>): BackupStatus {
  if (!result.ok) throw new Error(`Se esperaba éxito y llegó ${result.errors[0]?.code}`);
  return result.value;
}

function errorOf(result: Result<BackupStatus>) {
  if (result.ok) throw new Error('Se esperaba un error y no ocurrió');
  return result.errors[0] ?? { code: '', message: '' };
}

const makeContext = (overridesOf: Partial<BackupContext> = {}): BackupContext => ({
  db: openTestDatabase(),
  settingsPath: settingsPath(),
  dataFolder,
  isDevelopment: false,
  usesFictitiousData: false,
  pickFolder: () => Promise.resolve(picked),
  today: () => TODAY,
  ...overridesOf,
});

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'coachdesk-canales-'));
  dataFolder = join(root, 'datos');
  backupFolder = join(root, 'respaldo');
  mkdirSync(dataFolder);
  mkdirSync(backupFolder);
  picked = backupFolder;
  context = makeContext();
  consoleSpies = (['log', 'info', 'warn', 'error'] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => {}),
  );
});

afterEach(() => {
  overrides.resolve = undefined;
  overrides.failProbe = false;
  vi.restoreAllMocks();
  context.db.close();
  rmSync(root, { recursive: true, force: true });
});

describe('backup:chooseFolder: caso normal', () => {
  it('guarda la carpeta, hace la copia de hoy y devuelve el estado nuevo', async () => {
    const status = statusOf(await chooseBackupFolderHandler(context));

    expect(readBackupFolder(settingsPath(), dataFolder)).toBe(status.folder);
    expect(status.folder).toMatch(/respaldo$/);
    expect(status).toMatchObject({
      lastBackupOn: TODAY,
      today: TODAY,
      lastAttempt: { outcome: 'created', pruneFailed: false },
    });
    expect(files(backupFolder)).toEqual([TODAY_COPY]);
  });

  it('elegir otra carpeta reemplaza la anterior y respalda allí', async () => {
    await chooseBackupFolderHandler(context);
    const other = join(root, 'otra');
    mkdirSync(other);
    picked = other;

    const status = statusOf(await chooseBackupFolderHandler(context));

    expect(status.folder).toMatch(/otra$/);
    expect(files(other)).toEqual([TODAY_COPY]);
  });

  it('una carpeta hermana cuyo nombre empieza por «..» se acepta', async () => {
    picked = join(root, '..otra');
    mkdirSync(picked);

    expect(statusOf(await chooseBackupFolderHandler(context)).lastAttempt?.outcome).toBe('created');
  });

  it('una carpeta cerca de la de datos pero fuera de ella se acepta', async () => {
    picked = `${dataFolder}-copias`;
    mkdirSync(picked);

    expect(statusOf(await chooseBackupFolderHandler(context)).lastAttempt?.outcome).toBe('created');
  });
});

describe('backup:chooseFolder: dato inválido', () => {
  it('si se cancela el diálogo no cambia nada', async () => {
    saveBackupFolder(settingsPath(), backupFolder);
    const before = readFileSync(settingsPath(), 'utf8');
    picked = null;

    expect(errorOf(await chooseBackupFolderHandler(context)).code).toBe('folder-not-chosen');
    expect(readFileSync(settingsPath(), 'utf8')).toBe(before);
    expect(files(backupFolder)).toEqual([]);
  });

  it.each([
    ['la carpeta de datos', (data: string) => data],
    ['una subcarpeta de la de datos', (data: string) => join(data, 'sub', 'otra')],
    ['la de datos escrita en mayúsculas', (data: string) => data.toUpperCase()],
    ['la de datos con barra final', (data: string) => `${data}\\`],
    ['la de datos escrita con «..» al final', (data: string) => join(data, 'sub', '..')],
    ['una subcarpeta cuyo nombre empieza por «..»', (data: string) => join(data, '..foo')],
    ['una subcarpeta «..» anidada', (data: string) => join(data, '..foo', '..bar')],
  ])('rechaza %s sin guardar ni escribir', async (_name, pick) => {
    mkdirSync(join(dataFolder, 'sub', 'otra'), { recursive: true });
    mkdirSync(join(dataFolder, '..foo', '..bar'), { recursive: true });
    picked = pick(dataFolder);
    const before = files(dataFolder);

    expect(errorOf(await chooseBackupFolderHandler(context)).code).toBe('folder-is-data-folder');
    expect(files(dataFolder)).toEqual(before);
    expect(readBackupFolder(settingsPath(), dataFolder)).toBeNull();
  });

  it.each(['\\\\servidor\\respaldos\\coach', '//servidor/respaldos/coach'])(
    'rechaza la ruta de red %s',
    async (network) => {
      picked = network;

      expect(errorOf(await chooseBackupFolderHandler(context)).code).toBe('folder-is-network');
      expect(readBackupFolder(settingsPath(), dataFolder)).toBeNull();
    },
  );

  it('rechaza una unidad mapeada que resuelve a una ruta de red', async () => {
    overrides.resolve = () => '\\\\servidor\\respaldos\\coach';

    expect(errorOf(await chooseBackupFolderHandler(context)).code).toBe('folder-is-network');
    expect(readBackupFolder(settingsPath(), dataFolder)).toBeNull();
  });

  it.each([
    ['no existe', () => join(root, 'no-existe')],
    [
      'es un archivo',
      () => {
        writeFileSync(join(root, 'archivo'), 'x');
        return join(root, 'archivo');
      },
    ],
  ])('rechaza una ruta que %s', async (_name, pick) => {
    picked = pick();

    expect(errorOf(await chooseBackupFolderHandler(context)).code).toBe('folder-not-writable');
    expect(readBackupFolder(settingsPath(), dataFolder)).toBeNull();
  });
});

describe('backup:chooseFolder: servicio externo caído', () => {
  it('una carpeta donde no se puede escribir se rechaza y no deja archivos', async () => {
    overrides.failProbe = true;

    expect(errorOf(await chooseBackupFolderHandler(context)).code).toBe('folder-not-writable');
    expect(files(backupFolder)).toEqual([]);
    expect(readBackupFolder(settingsPath(), dataFolder)).toBeNull();
  });

  it('con una carpeta que sí deja escribir no queda el archivo de prueba', async () => {
    await chooseBackupFolderHandler(context);

    expect(files(backupFolder)).toEqual([TODAY_COPY]);
  });

  it('si no se puede guardar el ajuste avisa y no respalda', async () => {
    context = makeContext({ settingsPath: join(dataFolder, 'no-existe', BACKUP_SETTINGS_FILE) });

    expect(errorOf(await chooseBackupFolderHandler(context)).code).toBe('settings-save-failed');
    expect(files(backupFolder)).toEqual([]);
  });
});

describe('backup:getStatus', () => {
  it('sin carpeta informa folder y lastBackupOn nulos', () => {
    expect(statusOf(getBackupStatusHandler(context))).toMatchObject({
      folder: null,
      lastBackupOn: null,
      today: TODAY,
    });
  });

  it('lastBackupOn es la copia diaria más nueva con fecha de hoy o anterior', () => {
    saveBackupFolder(settingsPath(), backupFolder);
    for (const name of [
      'coachapp-respaldo-2026-12-05.db',
      'coachapp-respaldo-2026-12-09.db',
      'coachapp-respaldo-2027-01-01.db',
      'coachapp-respaldo-2026-12-10.db.parcial',
      'datos.db.desde-v1-2026-12-10.bak',
      'foto.jpg',
    ]) {
      writeFileSync(join(backupFolder, name), name);
    }

    expect(statusOf(getBackupStatusHandler(context)).lastBackupOn).toBe('2026-12-09');
  });

  it('con la carpeta ausente informa lastBackupOn nulo y no falla', () => {
    saveBackupFolder(settingsPath(), join(root, 'usb'));

    expect(statusOf(getBackupStatusHandler(context))).toMatchObject({
      folder: join(root, 'usb'),
      lastBackupOn: null,
    });
  });

  it('con el reloj inválido responde un error de fecha', () => {
    context = makeContext({ today: () => '2026-02-30' });

    expect(errorOf(getBackupStatusHandler(context)).code).toBe('today-invalid');
  });
});

describe('backup:runNow', () => {
  it('usa las reglas del respaldo del arranque: copia, y la segunda vez no escribe', () => {
    saveBackupFolder(settingsPath(), backupFolder);

    expect(statusOf(runBackupNowHandler(context)).lastAttempt?.outcome).toBe('created');
    expect(statusOf(runBackupNowHandler(context)).lastAttempt?.outcome).toBe('already-today');
    expect(files(backupFolder)).toEqual([TODAY_COPY]);
  });

  it('sin carpeta y con la carpeta ausente trae mensajes en español sin la ruta', () => {
    const noFolder = statusOf(runBackupNowHandler(context)).lastAttempt;
    saveBackupFolder(settingsPath(), join(root, 'usb'));
    const missing = statusOf(runBackupNowHandler(context)).lastAttempt;

    expect(noFolder).toMatchObject({
      outcome: 'no-folder',
      message: expect.stringMatching(/carpeta/),
    });
    expect(missing).toMatchObject({
      outcome: 'folder-missing',
      message: expect.stringMatching(/USB/),
    });
    expect(JSON.stringify([noFolder, missing])).not.toContain(root);
  });

  it('con datos ficticios no respalda', () => {
    saveBackupFolder(settingsPath(), backupFolder);
    context = makeContext({ usesFictitiousData: true });

    expect(statusOf(runBackupNowHandler(context)).lastAttempt).toEqual({
      outcome: 'disabled-fictitious',
    });
    expect(files(backupFolder)).toEqual([]);
  });

  it('mientras el diálogo sigue abierto, otro respaldo corre completo sin mezclarse', async () => {
    let closeDialog: (path: string) => void = () => {};
    context = makeContext({
      pickFolder: () => new Promise((resolve) => (closeDialog = resolve)),
    });
    const choosing = chooseBackupFolderHandler(context);

    expect(statusOf(runBackupNowHandler(context)).lastAttempt?.outcome).toBe('no-folder');
    closeDialog(backupFolder);

    expect(statusOf(await choosing).lastAttempt?.outcome).toBe('created');
    expect(files(backupFolder)).toEqual([TODAY_COPY]);
  });
});

describe('respaldo.json escrito a mano con la carpeta de datos', () => {
  const writeByHand = (folder: string) => {
    const content = JSON.stringify({ version: 1, folder });
    writeFileSync(settingsPath(), content);
    return content;
  };

  it.each([
    ['la carpeta de datos', (data: string) => data],
    ['la de datos en mayúsculas', (data: string) => data.toUpperCase()],
    ['una subcarpeta', (data: string) => join(data, 'sub')],
    ['una subcarpeta «..foo»', (data: string) => join(data, '..foo')],
    ['una subcarpeta que todavía no existe', (data: string) => join(data, 'futura')],
  ])('con %s cuenta como sin carpeta en el estado, el reintento y el arranque', (_name, pick) => {
    mkdirSync(join(dataFolder, 'sub'));
    mkdirSync(join(dataFolder, '..foo'));
    const content = writeByHand(pick(dataFolder));

    expect(statusOf(getBackupStatusHandler(context)).folder).toBeNull();
    expect(statusOf(runBackupNowHandler(context)).lastAttempt?.outcome).toBe('no-folder');
    backUpThenGenerateCharges(context.db, { ...context, today: () => TODAY });

    expect(files(dataFolder).filter((name) => name.startsWith('coachapp'))).toEqual([]);
    expect(files(join(dataFolder, 'sub'))).toEqual([]);
    expect(files(join(dataFolder, '..foo'))).toEqual([]);
    expect(readFileSync(settingsPath(), 'utf8')).toBe(content);
  });

  it('una subcarpeta inexistente bajo un alias de la carpeta de datos cuenta como dentro', () => {
    const alias = join(root, 'alias');
    symlinkSync(dataFolder, alias, 'junction');
    const content = writeByHand(join(alias, 'futura', 'mas'));

    expect(statusOf(getBackupStatusHandler(context)).folder).toBeNull();
    expect(statusOf(runBackupNowHandler(context)).lastAttempt?.outcome).toBe('no-folder');
    expect(files(dataFolder)).toEqual([BACKUP_SETTINGS_FILE]);
    expect(readFileSync(settingsPath(), 'utf8')).toBe(content);
  });

  it('elegir por un alias de la carpeta de datos se rechaza', async () => {
    const alias = join(root, 'alias');
    symlinkSync(dataFolder, alias, 'junction');
    mkdirSync(join(dataFolder, 'sub'));
    picked = join(alias, 'sub');

    expect(errorOf(await chooseBackupFolderHandler(context)).code).toBe('folder-is-data-folder');
  });

  it('una subcarpeta inexistente bajo una carpeta hermana válida sigue siendo válida', () => {
    writeByHand(join(backupFolder, 'futura'));

    expect(statusOf(getBackupStatusHandler(context)).folder).toBe(join(backupFolder, 'futura'));
  });

  it('una carpeta hermana válida sigue funcionando', () => {
    writeByHand(backupFolder);

    expect(statusOf(runBackupNowHandler(context)).lastAttempt?.outcome).toBe('created');
    expect(files(backupFolder)).toEqual([TODAY_COPY]);
  });
});

describe('ruta fuera de logs y mensajes', () => {
  it('ningún error ni la actividad de los canales escribe en consola ni nombra la ruta', async () => {
    const messages: string[] = [];
    for (const pick of [
      null,
      dataFolder,
      '\\\\servidor\\x',
      join(root, 'no-existe'),
      backupFolder,
    ]) {
      picked = pick;
      const result = await chooseBackupFolderHandler(context);
      if (!result.ok) messages.push(...result.errors.map((error) => error.message));
    }
    overrides.failProbe = true;
    picked = backupFolder;
    messages.push(errorOf(await chooseBackupFolderHandler(context)).message);

    expect(messages.length).toBeGreaterThan(0);
    for (const message of messages) {
      expect(message).not.toContain(root);
      expect(message).not.toContain('servidor');
    }
    for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled();
  });
});
