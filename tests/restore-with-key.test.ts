import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeVerifiedCopy } from '../src/main/backup/verified-copy';
import { type DatabaseKey, toRawKeyPragma } from '../src/main/db/database-key';
import { openEncryptedReadOnly } from '../src/main/db/encrypted-export';
import { isPlainSqliteFile } from '../src/main/db/file-header';
import { MIGRATIONS } from '../src/main/db/migrations';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { loadFictitiousData } from '../src/main/dev/fictitious-data';
import {
  chooseRestoreFileHandler,
  createCopyTokens,
  listRestoreCopiesHandler,
  type RestoreContext,
  restoreCopyHandler,
  unlockRestoreCopyHandler,
} from '../src/main/restore/handlers';
import {
  CHECKING_FOLDER_NAME,
  inspectEncryptedCopy,
  listRestoreCandidates,
} from '../src/main/restore/inspect';
import { type RestoreOptions, restoreFromCopy } from '../src/main/restore/restore';
import { AttemptLimiter } from '../src/main/security/attempts';
import {
  createKeyMaterial,
  type KdfParams,
  KEY_FILE_NAME,
  writeKeyFile,
} from '../src/main/security/key-file';
import type { RestoreCandidateView } from '../src/shared/restore';
import type { Result } from '../src/shared/result';
import { SecurityError } from '../src/shared/security';

const faults = vi.hoisted(() => ({
  renameInto: null as string | null,
  beforeRename: null as null | ((from: string, to: string) => void),
  writeInto: null as string | null,
  copyInto: null as string | null,
  copyIntoFromCall: 1,
  copyIntoCalls: 0,
}));

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  const busy = () => Object.assign(new Error('simulado'), { code: 'EBUSY' });
  const full = () => Object.assign(new Error('simulado'), { code: 'ENOSPC' });
  return {
    ...real,
    renameSync: (from: string, to: string) => {
      faults.beforeRename?.(String(from), String(to));
      if (faults.renameInto !== null && String(to).endsWith(faults.renameInto)) throw busy();
      real.renameSync(from, to);
    },
    writeFileSync: (path: string, data: unknown, options?: unknown) => {
      if (faults.writeInto !== null && String(path).endsWith(faults.writeInto)) throw full();
      (real.writeFileSync as (...args: unknown[]) => void)(path, data, options);
    },
    copyFileSync: (from: string, to: string) => {
      if (faults.copyInto !== null && String(to).endsWith(faults.copyInto)) {
        faults.copyIntoCalls += 1;
        if (faults.copyIntoCalls >= faults.copyIntoFromCall) throw full();
      }
      real.copyFileSync(from, to);
    },
  };
});

const SMALL_PARAMS: KdfParams = { N: 1024, r: 8, p: 1 };
const TODAY = '2026-12-13';
const CURRENT_PASSWORD = 'contrasena-de-hoy-inventada';
const CURRENT_CODE = 'K7QD-9MXR-2HJN-P4TV-8WBC';
const OTHER_PASSWORD = 'contrasena-de-otro-dia-inventada';
const OTHER_CODE = 'A1B2-C3D4-E5F6-G7H8-J9KM';
const CHANGED_NAME = 'Cambiado después de la copia';

interface Installation {
  folder: string;
  key: DatabaseKey;
  keyFilePath: string;
}

let root: string;
let dataFolder: string;
let backupFolder: string;
let dataFile: string;
let current: Installation;
let opened: Database.Database[];
let calls: { restarts: number; notices: string[] };

const track = <T extends Database.Database>(database: T): T => {
  opened.push(database);
  return database;
};

async function makeInstallation(
  folder: string,
  password: string,
  recoveryCode: string,
): Promise<Installation> {
  mkdirSync(folder, { recursive: true });
  const material = await createKeyMaterial({ password, recoveryCode }, SMALL_PARAMS);
  const keyFilePath = join(folder, KEY_FILE_NAME);
  writeKeyFile(keyFilePath, material.keyFile);
  return { folder, key: material.key, keyFilePath };
}

function openInstallation(installation: Installation): AppDatabase {
  return track(
    openDatabase(join(installation.folder, 'datos.db'), MIGRATIONS, {
      isDevelopment: false,
      key: installation.key,
      keyFilePath: installation.keyFilePath,
    }),
  );
}

function openPlain(path: string): AppDatabase {
  return track(openDatabase(path, MIGRATIONS, { isDevelopment: false }));
}

function contactNamesIn(path: string, key: DatabaseKey): string[] {
  const database = new Database(path, { readonly: true, fileMustExist: true });
  try {
    database.pragma("cipher = 'sqlcipher'");
    database.pragma('legacy = 4');
    database.pragma(toRawKeyPragma(key));
    return database.prepare<[], string>('SELECT name FROM contacts ORDER BY id').pluck().all();
  } finally {
    database.close();
  }
}

function namesOf(database: AppDatabase): string[] {
  return database.prepare<[], string>('SELECT name FROM contacts ORDER BY id').pluck().all();
}

const protectionOf = (installation: Installation) => ({
  key: installation.key,
  keyFilePath: installation.keyFilePath,
});

function copyOf(
  database: AppDatabase,
  installation: Installation,
  folder: string,
  name: string,
): string {
  const path = join(folder, name);
  writeVerifiedCopy(database, path, protectionOf(installation));
  return path;
}

function optionsFor(copyPath: string, overrides: Partial<RestoreOptions> = {}): RestoreOptions {
  return {
    copyPath,
    dataFilePath: dataFile,
    today: TODAY,
    isDevelopment: false,
    usesFictitiousData: false,
    key: current.key,
    keyFilePath: current.keyFilePath,
    ...overrides,
  };
}

function contextFor(database: AppDatabase, overrides: Partial<RestoreContext> = {}) {
  writeFileSync(
    join(dataFolder, 'respaldo.json'),
    JSON.stringify({ version: 1, folder: backupFolder }),
  );
  const context: RestoreContext = {
    db: database,
    settingsPath: join(dataFolder, 'respaldo.json'),
    dataFolder,
    isDevelopment: false,
    usesFictitiousData: false,
    tokens: createCopyTokens(),
    pickFile: async () => null,
    showFailureNotice: async (message) => {
      calls.notices.push(message);
    },
    stopDayWatcher: () => undefined,
    restartApp: () => {
      calls.restarts += 1;
    },
    today: () => TODAY,
    key: current.key,
    keyFilePath: current.keyFilePath,
    attempts: new AttemptLimiter(),
    ...overrides,
  };
  return context;
}

function valueOfOk<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`Se esperaba un resultado correcto: ${JSON.stringify(result)}`);
  return result.value;
}

const errorCodeOf = (result: Result<unknown>) => (result.ok ? undefined : result.errors[0]?.code);

function viewByDate(views: RestoreCandidateView[], date: string): RestoreCandidateView {
  const view = views.find((candidate) => candidate.date === date);
  if (view === undefined) throw new Error('No se encontró la copia esperada');
  return view;
}

async function seedOtherInstallationCopy(
  date: string,
  options: { withKeyFile?: boolean } = {},
): Promise<{ path: string; installation: Installation; names: string[] }> {
  const installation = await makeInstallation(
    join(root, `otra-${date}`),
    OTHER_PASSWORD,
    OTHER_CODE,
  );
  const other = openInstallation(installation);
  loadFictitiousData(other, () => TODAY);
  const path = copyOf(other, installation, backupFolder, `coachapp-respaldo-${date}.db`);
  const names = namesOf(other);
  other.close();
  if (options.withKeyFile === false) rmSync(`${path}.clave`);
  return { path, installation, names };
}

function seedCurrent(): { db: AppDatabase; copyPath: string; copiedNames: string[] } {
  const database = openInstallation(current);
  loadFictitiousData(database, () => TODAY);
  const copyPath = copyOf(database, current, backupFolder, 'coachapp-respaldo-2026-12-10.db');
  const copiedNames = namesOf(database);
  database.prepare('UPDATE contacts SET name = ?').run(CHANGED_NAME);
  return { db: database, copyPath, copiedNames };
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'coachdesk-restaurar-clave-'));
  dataFolder = join(root, 'datos');
  backupFolder = join(root, 'respaldo');
  mkdirSync(backupFolder);
  dataFile = join(dataFolder, 'datos.db');
  opened = [];
  calls = { restarts: 0, notices: [] };
  current = await makeInstallation(dataFolder, CURRENT_PASSWORD, CURRENT_CODE);
});

afterEach(() => {
  faults.renameInto = null;
  faults.beforeRename = null;
  faults.writeInto = null;
  faults.copyInto = null;
  faults.copyIntoFromCall = 1;
  faults.copyIntoCalls = 0;
  vi.restoreAllMocks();
  for (const database of opened) if (database.open) database.close();
  rmSync(root, { recursive: true, force: true });
});

describe('qué falla con la imagen en memoria de una copia cifrada', () => {
  it('la cabecera cifrada no se puede parchear y la imagen no admite clave', () => {
    const { copyPath } = seedCurrent();
    const image = readFileSync(copyPath);
    expect(image.subarray(0, 15).toString('latin1')).not.toBe('SQLite format 3');
    expect(isPlainSqliteFile(copyPath)).toBe(false);
    const inMemory = new Database(Buffer.from(image));
    expect(() => inMemory.pragma('user_version', { simple: true })).toThrow(/not a database/);
    inMemory.close();
    const withKey = new Database(Buffer.from(image));
    withKey.pragma("cipher = 'sqlcipher'");
    withKey.pragma('legacy = 4');
    expect(() => withKey.pragma(toRawKeyPragma(current.key))).toThrow(/not supported by the VFS/);
    withKey.close();
  });
});

describe('listar copias con la base cifrada', () => {
  it('una copia de esta instalación muestra sus cantidades y no deja la carpeta de comprobación', () => {
    seedCurrent();

    const [candidate] = listRestoreCandidates({ dataFolder, backupFolder, key: current.key });

    expect(candidate).toMatchObject({
      protection: 'this-installation',
      problem: null,
      date: '2026-12-10',
    });
    expect(candidate?.contactCount).toBeGreaterThan(0);
    expect(existsSync(join(dataFolder, CHECKING_FOLDER_NAME))).toBe(false);
  });

  it('una copia sin cifrar se marca así y muestra sus cantidades', () => {
    const plainFolder = join(root, 'plano');
    mkdirSync(plainFolder);
    const plain = openPlain(join(plainFolder, 'datos.db'));
    loadFictitiousData(plain, () => TODAY);
    plain.prepare('VACUUM INTO ?').run(join(backupFolder, 'coachapp-respaldo-2026-12-09.db'));

    const [candidate] = listRestoreCandidates({ dataFolder, backupFolder, key: current.key });

    expect(candidate).toMatchObject({ protection: 'unencrypted', problem: null });
    expect(candidate?.contactCount).toBeGreaterThan(0);
  });

  it('una copia de otra clave con su .clave pide la contraseña de su día y no muestra cantidades', async () => {
    await seedOtherInstallationCopy('2026-12-08');

    const [candidate] = listRestoreCandidates({ dataFolder, backupFolder, key: current.key });

    expect(candidate).toMatchObject({
      protection: 'needs-secret',
      problem: null,
      contactCount: null,
      chargeCount: null,
      schemaVersion: null,
    });
  });

  it('una copia de otra clave sin su .clave sale como que le falta su archivo de clave', async () => {
    await seedOtherInstallationCopy('2026-12-08', { withKeyFile: false });

    const [candidate] = listRestoreCandidates({ dataFolder, backupFolder, key: current.key });

    expect(candidate?.protection).toBe('missing-key-file');
  });

  it('sin clave todo sigue como antes: las copias sin cifrar son de esta instalación', () => {
    const plain = openPlain(dataFile);
    loadFictitiousData(plain, () => TODAY);
    plain.prepare('VACUUM INTO ?').run(join(backupFolder, 'coachapp-respaldo-2026-12-09.db'));

    const [candidate] = listRestoreCandidates({ dataFolder, backupFolder });

    expect(candidate).toMatchObject({ protection: 'this-installation', problem: null });
  });

  it('una copia cifrada demasiado grande se descarta sin copiarla', () => {
    seedCurrent();

    const [candidate] = listRestoreCandidates({
      dataFolder,
      backupFolder,
      key: current.key,
      maxInspectableBytes: 1000,
    });

    expect(candidate?.problem).toBe('too-large');
    expect(existsSync(join(dataFolder, CHECKING_FOLDER_NAME))).toBe(false);
  });

  it('una copia cifrada de una versión más nueva se marca como tal', () => {
    seedCurrent();

    const [candidate] = listRestoreCandidates({
      dataFolder,
      backupFolder,
      key: current.key,
      appSchemaVersion: 1,
    });

    expect(candidate?.problem).toBe('newer-version');
  });

  it('si la carpeta de comprobación no se puede crear, la copia sale como no legible y sigue intacta', () => {
    const { copyPath } = seedCurrent();
    const before = readFileSync(copyPath);
    writeFileSync(join(dataFolder, CHECKING_FOLDER_NAME), 'no es una carpeta');

    const [candidate] = listRestoreCandidates({ dataFolder, backupFolder, key: current.key });

    expect(candidate?.problem).toBe('unreadable');
    expect(readFileSync(copyPath).equals(before)).toBe(true);
  });

  it('si no se puede copiar a la carpeta de comprobación por disco lleno, sale como no legible', () => {
    seedCurrent();
    faults.copyInto = 'copia.db';

    const [candidate] = listRestoreCandidates({ dataFolder, backupFolder, key: current.key });

    expect(candidate?.problem).toBe('unreadable');
    expect(existsSync(join(dataFolder, CHECKING_FOLDER_NAME))).toBe(false);
  });

  it('el listado borra una carpeta de comprobación que quedó de antes', () => {
    seedCurrent();
    const leftover = join(dataFolder, CHECKING_FOLDER_NAME, 'abandonada');
    mkdirSync(leftover, { recursive: true });
    writeFileSync(join(leftover, 'copia.db'), 'datos de un intento cortado');
    const database = openInstallation(current);

    valueOfOk(listRestoreCopiesHandler(contextFor(database)));

    expect(existsSync(join(dataFolder, CHECKING_FOLDER_NAME))).toBe(false);
  });

  it('una copia dañada no se confunde con una copia de otra clave que se pueda restaurar', async () => {
    const { path } = await seedOtherInstallationCopy('2026-12-08');
    const inspection = inspectEncryptedCopy(path, current.key, dataFolder);

    expect(inspection).toEqual({ ok: false, problem: 'wrong-key' });
  });
});

describe('restaurar con la clave actual', () => {
  it('una copia de esta instalación se restaura sin pedir nada y deja la clave de hoy', () => {
    const { db, copyPath, copiedNames } = seedCurrent();
    const keyFileBefore = readFileSync(current.keyFilePath);

    const result = restoreFromCopy(db, optionsFor(copyPath));

    expect(result).toMatchObject({
      ok: true,
      preRestoreCopy: 'datos.db.antes-de-restaurar-2026-12-13.bak',
    });
    expect(contactNamesIn(dataFile, current.key)).toEqual(copiedNames);
    expect(readFileSync(current.keyFilePath).equals(keyFileBefore)).toBe(true);
    expect(isPlainSqliteFile(dataFile)).toBe(false);
  });

  it('la copia previa a restaurar es cifrada y trae su .clave con los mismos bytes', () => {
    const { db, copyPath } = seedCurrent();

    restoreFromCopy(db, optionsFor(copyPath));

    const preCopy = join(dataFolder, 'datos.db.antes-de-restaurar-2026-12-13.bak');
    expect(isPlainSqliteFile(preCopy)).toBe(false);
    expect(readFileSync(`${preCopy}.clave`).equals(readFileSync(current.keyFilePath))).toBe(true);
    expect(contactNamesIn(preCopy, current.key)).toEqual(Array(namesLength()).fill(CHANGED_NAME));
  });

  it('antes de reemplazar los datos ya existen la copia previa y su .clave', () => {
    const { db, copyPath } = seedCurrent();
    faults.renameInto = 'datos.db';

    const result = restoreFromCopy(db, optionsFor(copyPath));

    expect(result).toMatchObject({ ok: false, code: 'restore-replace-failed' });
    const preCopy = join(dataFolder, 'datos.db.antes-de-restaurar-2026-12-13.bak');
    expect(existsSync(preCopy)).toBe(true);
    expect(existsSync(`${preCopy}.clave`)).toBe(true);
    expect(existsSync(`${dataFile}.restaurando`)).toBe(false);
  });

  it('restaurar dos veces no duplica la copia previa ni su .clave', () => {
    const { db, copyPath } = seedCurrent();
    expect(restoreFromCopy(db, optionsFor(copyPath))).toMatchObject({ ok: true });
    const again = openInstallation(current);

    const second = restoreFromCopy(again, optionsFor(copyPath));

    expect(second).toMatchObject({
      ok: true,
      preRestoreCopy: 'datos.db.antes-de-restaurar-2026-12-13-2.bak',
    });
    const files = readdirSync(dataFolder).filter((name) => name.includes('antes-de-restaurar'));
    expect(files.sort()).toEqual([
      'datos.db.antes-de-restaurar-2026-12-13-2.bak',
      'datos.db.antes-de-restaurar-2026-12-13-2.bak.clave',
      'datos.db.antes-de-restaurar-2026-12-13.bak',
      'datos.db.antes-de-restaurar-2026-12-13.bak.clave',
    ]);
  });

  it('un .restaurando de un intento cortado se reemplaza en el siguiente', () => {
    const { db, copyPath, copiedNames } = seedCurrent();
    writeFileSync(`${dataFile}.restaurando`, 'a medias');

    expect(restoreFromCopy(db, optionsFor(copyPath))).toMatchObject({ ok: true });

    expect(contactNamesIn(dataFile, current.key)).toEqual(copiedNames);
    expect(existsSync(`${dataFile}.restaurando`)).toBe(false);
  });

  it('un -journal que quedó junto al archivo preparado se borra', () => {
    const { db, copyPath } = seedCurrent();
    writeFileSync(`${dataFile}.restaurando-journal`, 'de un intento cortado');

    expect(restoreFromCopy(db, optionsFor(copyPath))).toMatchObject({ ok: true });

    expect(existsSync(`${dataFile}.restaurando-journal`)).toBe(false);
  });

  it('sin la ruta del archivo de clave no se arriesga: no hay copia previa y nada cambia', () => {
    const { db, copyPath } = seedCurrent();

    const result = restoreFromCopy(db, optionsFor(copyPath, { keyFilePath: undefined }));

    expect(result).toMatchObject({ ok: false, code: 'restore-pre-copy-failed' });
    expect(db.open).toBe(true);
    expect(namesOf(db)[0]).toBe(CHANGED_NAME);
    expect(readdirSync(dataFolder).some((name) => name.includes('antes-de-restaurar'))).toBe(false);
  });

  it('si no se puede escribir el .clave de la copia previa, no queda copia a medias ni se cambia nada', () => {
    const { db, copyPath } = seedCurrent();
    faults.writeInto = '.clave.parcial';

    const result = restoreFromCopy(db, optionsFor(copyPath));

    expect(result).toMatchObject({ ok: false, code: 'restore-pre-copy-failed' });
    expect(db.open).toBe(true);
    expect(namesOf(db)[0]).toBe(CHANGED_NAME);
    expect(
      readdirSync(dataFolder).filter(
        (name) => name.includes('antes-de-restaurar') || name.endsWith('.parcial'),
      ),
    ).toEqual([]);
  });
});

function namesLength(): number {
  const database = new Database(dataFile, { readonly: true });
  try {
    database.pragma("cipher = 'sqlcipher'");
    database.pragma('legacy = 4');
    database.pragma(toRawKeyPragma(current.key));
    return database.prepare<[], number>('SELECT COUNT(*) FROM contacts').pluck().get() ?? 0;
  } finally {
    database.close();
  }
}

describe('restaurar copias sin cifrar y de otra clave', () => {
  it('una copia sin cifrar queda cifrada con la clave actual y con los mismos datos', () => {
    const plainFolder = join(root, 'plano');
    mkdirSync(plainFolder);
    const plain = openPlain(join(plainFolder, 'datos.db'));
    loadFictitiousData(plain, () => TODAY);
    const copyPath = join(backupFolder, 'coachapp-respaldo-2026-12-09.db');
    plain.prepare('VACUUM INTO ?').run(copyPath);
    const plainNames = namesOf(plain);
    const database = openInstallation(current);

    const result = restoreFromCopy(database, optionsFor(copyPath));

    expect(result).toMatchObject({ ok: true });
    expect(isPlainSqliteFile(dataFile)).toBe(false);
    expect(contactNamesIn(dataFile, current.key)).toEqual(plainNames);
    expect(isPlainSqliteFile(copyPath)).toBe(true);
    expect(existsSync(join(dataFolder, CHECKING_FOLDER_NAME))).toBe(false);
  });

  it('una copia de otra clave pide su contraseña y, sin ella, no cambia nada', async () => {
    const { path } = await seedOtherInstallationCopy('2026-12-08');
    const database = openInstallation(current);

    const result = restoreFromCopy(database, optionsFor(path));

    expect(result).toMatchObject({ ok: false, code: 'restore-copy-needs-secret' });
    expect(database.open).toBe(true);
    expect(readdirSync(dataFolder).some((name) => name.includes('antes-de-restaurar'))).toBe(false);
  });

  it('con la clave de la copia se recifra con la clave actual y datos.db.clave no cambia', async () => {
    const { path, installation, names } = await seedOtherInstallationCopy('2026-12-08');
    const database = openInstallation(current);
    const keyFileBefore = readFileSync(current.keyFilePath);

    const result = restoreFromCopy(database, optionsFor(path, { copyKey: installation.key }));

    expect(result).toMatchObject({ ok: true });
    expect(contactNamesIn(dataFile, current.key)).toEqual(names);
    expect(() => contactNamesIn(dataFile, installation.key)).toThrow();
    expect(readFileSync(current.keyFilePath).equals(keyFileBefore)).toBe(true);
    expect(existsSync(join(dataFolder, CHECKING_FOLDER_NAME))).toBe(false);
    expect(existsSync(`${dataFile}.restaurando`)).toBe(false);
  });

  it('una clave que no es la de la copia da copia inválida y no cambia nada', async () => {
    const { path } = await seedOtherInstallationCopy('2026-12-08');
    const stranger = await makeInstallation(join(root, 'extrana'), OTHER_PASSWORD, OTHER_CODE);
    const database = openInstallation(current);

    const result = restoreFromCopy(database, optionsFor(path, { copyKey: stranger.key }));

    expect(result).toMatchObject({ ok: false, code: 'restore-copy-invalid' });
    expect(database.open).toBe(true);
  });

  it('una copia sin su .clave no se puede restaurar', async () => {
    const { path } = await seedOtherInstallationCopy('2026-12-08', { withKeyFile: false });
    const database = openInstallation(current);

    const result = restoreFromCopy(database, optionsFor(path));

    expect(result).toMatchObject({ ok: false, code: 'restore-copy-missing-key-file' });
    expect(database.open).toBe(true);
  });

  it('si falla el recifrado por disco lleno no se cierra la base ni se cambian los datos', async () => {
    const { path, installation } = await seedOtherInstallationCopy('2026-12-08');
    const database = openInstallation(current);
    faults.copyInto = 'copia.db';
    faults.copyIntoFromCall = 3;

    const result = restoreFromCopy(database, optionsFor(path, { copyKey: installation.key }));

    expect(result).toMatchObject({ ok: false, code: 'restore-failed', databaseClosed: false });
    expect(database.open).toBe(true);
    expect(existsSync(`${dataFile}.restaurando`)).toBe(false);
    expect(existsSync(join(dataFolder, CHECKING_FOLDER_NAME))).toBe(false);
  });

  it('si el archivo preparado no comprueba con la clave actual, no se reemplaza', async () => {
    const { path, installation } = await seedOtherInstallationCopy('2026-12-08');
    const database = openInstallation(current);

    const result = restoreFromCopy(
      database,
      optionsFor(path, { copyKey: installation.key, appSchemaVersion: 1 }),
    );

    expect(result).toMatchObject({ ok: false, code: 'restore-copy-newer-version' });
    expect(database.open).toBe(true);
  });
});

const INVENTED_MARK = 'nombre-inventado-en-claro';
const PLAIN_HEADER = 'SQLite format 3';

function makeRawWalCopy(fillerRows = 0): string {
  const plainFolder = join(root, 'plano');
  mkdirSync(plainFolder);
  const plainFile = join(plainFolder, 'datos.db');
  const plain = openPlain(plainFile);
  loadFictitiousData(plain, () => TODAY);
  plain.prepare('UPDATE contacts SET name = ?').run(INVENTED_MARK);
  plain.exec('CREATE TABLE relleno (id INTEGER PRIMARY KEY AUTOINCREMENT, texto TEXT)');
  plain.exec('CREATE INDEX relleno_por_texto ON relleno (texto)');
  const insert = plain.prepare('INSERT INTO relleno (texto) VALUES (?)');
  plain.transaction(() => {
    for (let row = 0; row < fillerRows + 3; row += 1) {
      insert.run(`${INVENTED_MARK}-${row}-${'x'.repeat(500)}`);
    }
  })();
  plain.prepare('DELETE FROM relleno WHERE id > ?').run(fillerRows + 1);
  plain.pragma('wal_checkpoint(TRUNCATE)');
  const copyPath = join(backupFolder, 'coachapp-respaldo-2026-12-09.db');
  writeFileSync(copyPath, readFileSync(plainFile));
  return copyPath;
}

function filesUnder(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [path];
  });
}

function plaintextFilesUnder(folder: string): string[] {
  return filesUnder(folder).filter((path) => {
    const bytes = readFileSync(path);
    return bytes.includes(PLAIN_HEADER) || bytes.includes(INVENTED_MARK);
  });
}

function logicalContents(database: Database.Database) {
  const schema = database
    .prepare<[], { type: string; name: string; sql: string | null }>(
      'SELECT type, name, sql FROM sqlite_master ORDER BY type, name',
    )
    .all();
  const tables = schema.filter((object) => object.type === 'table');
  return {
    schema,
    userVersion: database.pragma('user_version', { simple: true }),
    rows: tables.map(({ name }) => database.prepare(`SELECT * FROM "${name}" ORDER BY 1, 2`).all()),
  };
}

function contentsOfPlain(path: string) {
  const image = readFileSync(path);
  image[18] = 1;
  image[19] = 1;
  const database = new Database(image);
  try {
    return logicalContents(database);
  } finally {
    database.close();
  }
}

function contentsOfEncrypted(path: string, key: DatabaseKey) {
  const database = openEncryptedReadOnly(path, key);
  try {
    return logicalContents(database);
  } finally {
    database.close();
  }
}

describe('recifrar una copia sin cifrar desde la original', () => {
  it('una copia cruda en modo WAL queda byte a byte igual, sin -wal ni -shm, y entra completa', () => {
    const copyPath = makeRawWalCopy();
    const original = readFileSync(copyPath);
    expect([original[18], original[19]]).toEqual([2, 2]);
    const filesBefore = readdirSync(backupFolder);
    const expected = contentsOfPlain(copyPath);
    const database = openInstallation(current);

    const result = restoreFromCopy(database, optionsFor(copyPath));

    expect(result).toMatchObject({ ok: true });
    expect(readFileSync(copyPath).equals(original)).toBe(true);
    expect(readdirSync(backupFolder)).toEqual(filesBefore);
    expect(contentsOfEncrypted(dataFile, current.key)).toEqual(expected);
    expect(plaintextFilesUnder(dataFolder)).toEqual([]);
  });

  it('un corte a mitad del recifrado no deja ningún archivo en claro en la carpeta de datos', () => {
    const copyPath = makeRawWalCopy(40_000);
    const original = readFileSync(copyPath);
    const database = openInstallation(current);
    const exec = Database.prototype.exec;
    let stagingBytesAtCut = 0;
    let plaintextAtCut: string[] = ['no se llegó a cortar'];
    vi.spyOn(Database.prototype, 'exec').mockImplementation(function (
      this: Database.Database,
      sql: string,
    ) {
      if (sql.startsWith('CREATE INDEX relleno_por_texto')) {
        stagingBytesAtCut = statSync(`${dataFile}.restaurando`).size;
        plaintextAtCut = plaintextFilesUnder(dataFolder);
        throw new Error('corte simulado');
      }
      return exec.call(this, sql);
    });

    const result = restoreFromCopy(database, optionsFor(copyPath));

    expect(result).toMatchObject({ ok: false, code: 'restore-failed', databaseClosed: false });
    expect(stagingBytesAtCut).toBeGreaterThan(1_000_000);
    expect(plaintextAtCut).toEqual([]);
    expect(database.open).toBe(true);
    expect(existsSync(`${dataFile}.restaurando`)).toBe(false);
    expect(readFileSync(copyPath).equals(original)).toBe(true);
  }, 30_000);
});

const BEYOND_DOUBLE_PRECISION = 9_007_199_254_740_993n;
const VERSION_3_TABLES = ['contacts', 'plans', 'memberships', 'charges'] as const;

function makeVersion3Copy(): string {
  const plainFolder = join(root, 'plano-v3');
  mkdirSync(plainFolder);
  const plain = track(
    openDatabase(join(plainFolder, 'datos.db'), MIGRATIONS.slice(0, 3), { isDevelopment: false }),
  );
  plain.exec(`
    INSERT INTO contacts (id, name, stage, created_on)
      VALUES (1, 'Persona Inventada', 'cliente', '2026-10-01');
    INSERT INTO plans (id, name, price_cents, currency, created_on)
      VALUES (1, 'Plan Inventado', 2500000, 'CRC', '2026-10-01');
    INSERT INTO memberships
      (id, contact_id, plan_id, start_on, day_of_month, price_cents, currency, created_on)
      VALUES (1, 1, 1, '2026-10-01', 1, 2500000, 'CRC', '2026-10-01');
    INSERT INTO charges
      (id, membership_id, period, due_on, amount_cents, currency, created_on)
      VALUES (1, 1, '2026-10', '2026-10-01', 2500000, 'CRC', '2026-10-01');
  `);
  plain
    .prepare("UPDATE sqlite_sequence SET seq = ? WHERE name = 'contacts'")
    .run(BEYOND_DOUBLE_PRECISION);
  const copyPath = join(backupFolder, 'coachapp-respaldo-2026-12-09.db');
  plain.prepare('VACUUM INTO ?').run(copyPath);
  plain.close();
  return copyPath;
}

function version3DataOf(database: Database.Database) {
  return {
    rows: VERSION_3_TABLES.map((table) =>
      database.prepare(`SELECT * FROM ${table} ORDER BY id`).all(),
    ),
    contactSequence: database
      .prepare("SELECT seq FROM sqlite_sequence WHERE name = 'contacts'")
      .safeIntegers(true)
      .pluck()
      .get(),
  };
}

function encryptedSnapshotOf(path: string) {
  const database = openEncryptedReadOnly(path, current.key);
  try {
    return {
      plain: isPlainSqliteFile(path),
      userVersion: database.pragma('user_version', { simple: true }),
      data: version3DataOf(database),
    };
  } finally {
    database.close();
  }
}

describe('restaurar una copia sin cifrar de una versión anterior', () => {
  it('queda cifrada en la versión 3 y al abrir la app se migra con los mismos datos', () => {
    const copyPath = makeVersion3Copy();
    const image = readFileSync(copyPath);
    image[18] = 1;
    image[19] = 1;
    const original = new Database(image);
    const expected = version3DataOf(original);
    original.close();
    expect(expected.contactSequence).toBe(BEYOND_DOUBLE_PRECISION);
    let staged: ReturnType<typeof encryptedSnapshotOf> | undefined;
    faults.beforeRename = (from, to) => {
      if (to === dataFile) staged = encryptedSnapshotOf(from);
    };
    const database = openInstallation(current);

    const result = restoreFromCopy(database, optionsFor(copyPath));

    expect(result).toMatchObject({ ok: true });
    const atVersion3 = { plain: false, userVersion: 3, data: expected };
    expect(staged).toEqual(atVersion3);
    expect(encryptedSnapshotOf(dataFile)).toEqual(atVersion3);

    const migrated = openInstallation(current);

    expect(migrated.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length);
    expect(version3DataOf(migrated)).toMatchObject(expected);
    const preMigrationCopies = readdirSync(dataFolder).filter(
      (name) => name.startsWith('datos.db.desde-v3-') && name.endsWith('.bak'),
    );
    expect(preMigrationCopies).toHaveLength(1);
    const preMigrationCopy = join(dataFolder, preMigrationCopies[0] ?? '');
    expect(encryptedSnapshotOf(preMigrationCopy)).toEqual(atVersion3);
    expect(
      readFileSync(`${preMigrationCopy}.clave`).equals(readFileSync(current.keyFilePath)),
    ).toBe(true);
  });
});

describe('abrir una copia con la contraseña o el código de su día', () => {
  async function setUpOther() {
    const other = await seedOtherInstallationCopy('2026-12-08');
    const database = openInstallation(current);
    const context = contextFor(database);
    const views = valueOfOk(listRestoreCopiesHandler(context));
    const view = viewByDate(views, '2026-12-08');
    return { ...other, database, context, view };
  }

  it('con la contraseña de ese día abre la copia, muestra cantidades y se puede restaurar', async () => {
    const { database, context, view, names } = await setUpOther();
    expect(view.protection).toBe('needs-secret');

    const unlocked = valueOfOk(
      await unlockRestoreCopyHandler(context, { id: view.id, secret: OTHER_PASSWORD }),
    );

    expect(unlocked).toMatchObject({
      id: view.id,
      kind: 'daily',
      date: '2026-12-08',
      problem: null,
    });
    expect(unlocked.contactCount).toBe(names.length);
    const keyFileBefore = readFileSync(current.keyFilePath);

    const started = await restoreCopyHandler(context, { id: view.id });

    expect(valueOfOk(started)).toEqual({ restarting: true });
    expect(calls.restarts).toBe(1);
    expect(database.open).toBe(false);
    expect(contactNamesIn(dataFile, current.key)).toEqual(names);
    expect(readFileSync(current.keyFilePath).equals(keyFileBefore)).toBe(true);
  });

  it('con el código de recuperación de ese día también abre la copia, aunque se escriba distinto', async () => {
    const { context, view } = await setUpOther();

    const unlocked = valueOfOk(
      await unlockRestoreCopyHandler(context, {
        id: view.id,
        secret: ' a1b2 c3d4-e5f6-g7h8-j9km ',
      }),
    );

    expect(unlocked.contactCount).toBeGreaterThan(0);
  });

  it('sin abrirla, restaurar una copia de otra clave da copia necesita contraseña', async () => {
    const { database, context, view } = await setUpOther();

    const result = await restoreCopyHandler(context, { id: view.id });

    expect(errorCodeOf(result)).toBe('restore-copy-needs-secret');
    expect(database.open).toBe(true);
    expect(calls.restarts).toBe(0);
  });

  it('una contraseña equivocada da secreto equivocado y la correcta sigue funcionando después', async () => {
    const { context, view } = await setUpOther();

    const wrong = await unlockRestoreCopyHandler(context, {
      id: view.id,
      secret: 'una-contrasena-casi-igual',
    });

    expect(errorCodeOf(wrong)).toBe('restore-wrong-secret');
    const right = await unlockRestoreCopyHandler(context, { id: view.id, secret: OTHER_PASSWORD });
    expect(right.ok).toBe(true);
  });

  it('al quinto fallo seguido pide esperar y ni la contraseña correcta se prueba', async () => {
    let now = 1_000_000;
    const { context, view } = await setUpOther();
    const limited = { ...context, attempts: new AttemptLimiter(() => now) };
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const wrong = await unlockRestoreCopyHandler(limited, {
        id: view.id,
        secret: 'otra-clave-mal',
      });
      expect(errorCodeOf(wrong)).toBe('restore-wrong-secret');
    }

    const blocked = await unlockRestoreCopyHandler(limited, {
      id: view.id,
      secret: OTHER_PASSWORD,
    });

    expect(errorCodeOf(blocked)).toBe('restore-too-many-attempts');
    expect(blocked.ok ? '' : blocked.errors[0]?.message).toMatch(/30 segundos/);
    now += 31_000;
    expect(
      (await unlockRestoreCopyHandler(limited, { id: view.id, secret: OTHER_PASSWORD })).ok,
    ).toBe(true);
  });

  it('los fallos del arranque y de las copias cuentan en el mismo límite', async () => {
    const { context, view } = await setUpOther();
    const shared = new AttemptLimiter();
    const sharedContext = { ...context, attempts: shared };
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await shared
        .run(async () => {
          throw new SecurityError('wrong-password', 'simulado');
        })
        .catch(() => undefined);
    }

    const result = await unlockRestoreCopyHandler(sharedContext, {
      id: view.id,
      secret: OTHER_PASSWORD,
    });

    expect(errorCodeOf(result)).toBe('restore-too-many-attempts');
  });

  it.each([
    ['vacío', ''],
    ['un número', 12345],
    ['nulo', null],
    ['demasiado largo', 'x'.repeat(600)],
    ['sin el campo', undefined],
  ])('un secreto %s es dato inválido y no cuenta como intento', async (_name, secret) => {
    const { context, view } = await setUpOther();
    const limiter = new AttemptLimiter();
    const run = vi.spyOn(limiter, 'run');
    const limited = { ...context, attempts: limiter };

    const result = await unlockRestoreCopyHandler(limited, { id: view.id, secret });

    expect(errorCodeOf(result)).toBe('restore-secret-invalid');
    expect(run).not.toHaveBeenCalled();
  });

  it('un token desconocido se rechaza antes de pedir nada', async () => {
    const { context } = await setUpOther();

    const result = await unlockRestoreCopyHandler(context, {
      id: 'no-existe',
      secret: OTHER_PASSWORD,
    });

    expect(errorCodeOf(result)).toBe('restore-id-invalid');
  });

  it('sin clave o sin límite de intentos el canal se rechaza con un error fijo', async () => {
    const { context, view } = await setUpOther();

    const withoutKey = await unlockRestoreCopyHandler(
      { ...context, key: undefined },
      { id: view.id, secret: OTHER_PASSWORD },
    );
    const withoutLimiter = await unlockRestoreCopyHandler(
      { ...context, attempts: undefined },
      { id: view.id, secret: OTHER_PASSWORD },
    );

    expect(errorCodeOf(withoutKey)).toBe('restore-unlock-unavailable');
    expect(errorCodeOf(withoutLimiter)).toBe('restore-unlock-unavailable');
  });

  it('con datos ficticios no se puede abrir ninguna copia', async () => {
    const { context, view } = await setUpOther();

    const result = await unlockRestoreCopyHandler(
      { ...context, usesFictitiousData: true },
      { id: view.id, secret: OTHER_PASSWORD },
    );

    expect(errorCodeOf(result)).toBe('restore-disabled-fictitious');
  });

  it('una copia de esta instalación no pide nada: devuelve sus cantidades sin gastar intentos', async () => {
    const { db } = seedCurrent();
    const context = contextFor(db);
    const limiter = new AttemptLimiter();
    const run = vi.spyOn(limiter, 'run');
    const view = viewByDate(valueOfOk(listRestoreCopiesHandler(context)), '2026-12-10');

    const result = valueOfOk(
      await unlockRestoreCopyHandler(
        { ...context, attempts: limiter },
        { id: view.id, secret: 'cualquiera-valida' },
      ),
    );

    expect(result.contactCount).toBeGreaterThan(0);
    expect(run).not.toHaveBeenCalled();
  });

  it('una copia sin su .clave no se puede abrir', async () => {
    await seedOtherInstallationCopy('2026-12-08', { withKeyFile: false });
    const database = openInstallation(current);
    const context = contextFor(database);
    const view = viewByDate(valueOfOk(listRestoreCopiesHandler(context)), '2026-12-08');

    const result = await unlockRestoreCopyHandler(context, { id: view.id, secret: OTHER_PASSWORD });

    expect(errorCodeOf(result)).toBe('restore-copy-missing-key-file');
  });

  it('un .clave dañado da copia inválida y no gasta intentos', async () => {
    const { path } = await seedOtherInstallationCopy('2026-12-08');
    writeFileSync(`${path}.clave`, '{"esto no es un archivo de clave"');
    const database = openInstallation(current);
    const limiter = new AttemptLimiter();
    const context = { ...contextFor(database), attempts: limiter };
    const view = viewByDate(valueOfOk(listRestoreCopiesHandler(context)), '2026-12-08');

    for (let attempt = 0; attempt < 6; attempt += 1) {
      const result = await unlockRestoreCopyHandler(context, {
        id: view.id,
        secret: OTHER_PASSWORD,
      });
      expect(errorCodeOf(result)).toBe('restore-copy-invalid');
    }

    expect(limiter.waitSeconds()).toBe(0);
  });

  it('un .clave de otra copia abre con su contraseña pero no abre esta copia: copia inválida', async () => {
    const first = await seedOtherInstallationCopy('2026-12-08');
    const second = await seedOtherInstallationCopy('2026-12-07');
    writeFileSync(`${first.path}.clave`, readFileSync(`${second.path}.clave`));
    const database = openInstallation(current);
    const context = contextFor(database);
    const view = viewByDate(valueOfOk(listRestoreCopiesHandler(context)), '2026-12-08');

    const result = await unlockRestoreCopyHandler(context, { id: view.id, secret: OTHER_PASSWORD });

    expect(errorCodeOf(result)).toBe('restore-copy-invalid');
    expect(database.open).toBe(true);
  });

  it('la clave de la copia se olvida con el token', async () => {
    const { context, view } = await setUpOther();
    await unlockRestoreCopyHandler(context, { id: view.id, secret: OTHER_PASSWORD });
    const copyKey = context.tokens.copyKeyOf(view.id);
    expect(copyKey).toBeDefined();
    expect([...(copyKey ?? [])].some((byte) => byte !== 0)).toBe(true);

    context.tokens.clear();

    expect(context.tokens.copyKeyOf(view.id)).toBeUndefined();
    expect([...(copyKey ?? [])].every((byte) => byte === 0)).toBe(true);
  });

  it('si la lista se reemplaza mientras se abre, no responde bien y borra la clave', async () => {
    const { context, view } = await setUpOther();
    const setCopyKey = vi.spyOn(context.tokens, 'setCopyKey');

    const pending = unlockRestoreCopyHandler(context, { id: view.id, secret: OTHER_PASSWORD });
    valueOfOk(listRestoreCopiesHandler(context));
    const result = await pending;

    expect(errorCodeOf(result)).toBe('restore-id-invalid');
    const derivedKey = setCopyKey.mock.calls[0]?.[1];
    expect(derivedKey).toBeDefined();
    expect([...(derivedKey ?? [])].every((byte) => byte === 0)).toBe(true);
  });

  it('ni la interfaz ve rutas ni ningún secreto aparece en las respuestas ni en la consola', async () => {
    const warn = vi.spyOn(console, 'warn');
    const log = vi.spyOn(console, 'log');
    const error = vi.spyOn(console, 'error');
    const { context, view, installation } = await setUpOther();
    const answers = [
      view,
      await unlockRestoreCopyHandler(context, { id: view.id, secret: 'secreto-equivocado-largo' }),
      await unlockRestoreCopyHandler(context, { id: view.id, secret: OTHER_PASSWORD }),
      await unlockRestoreCopyHandler(context, { id: view.id, secret: OTHER_CODE }),
      await restoreCopyHandler(context, { id: 'otro' }),
    ];

    const everything =
      JSON.stringify(answers) + JSON.stringify([warn.mock.calls, log.mock.calls, error.mock.calls]);

    const keyHex = Buffer.from(installation.key).toString('hex');
    for (const secret of [OTHER_PASSWORD, OTHER_CODE, 'secreto-equivocado-largo', keyHex]) {
      expect(everything).not.toContain(secret);
    }
    expect(everything).not.toMatch(
      /[A-Za-z]:\\|coachdesk-restaurar|datos\.db|\.bak|\.clave|respaldo-2026/,
    );
  });
});

describe('restaurar desde un archivo externo con clave', () => {
  it('el .clave de una copia externa es el que está a su lado con el mismo nombre', async () => {
    const { path } = await seedOtherInstallationCopy('2026-12-08');
    const database = openInstallation(current);
    const externalFolder = join(root, 'usb');
    mkdirSync(externalFolder);
    const externalPath = join(externalFolder, 'copia-externa.db');
    writeFileSync(externalPath, readFileSync(path));
    writeFileSync(`${externalPath}.clave`, readFileSync(`${path}.clave`));
    const context = contextFor(database, { pickFile: async () => externalPath });

    const chosen = valueOfOk(await chooseRestoreFileHandler(context));
    expect(chosen).toMatchObject({ kind: 'external', protection: 'needs-secret' });

    const unlocked = valueOfOk(
      await unlockRestoreCopyHandler(context, { id: chosen.id, secret: OTHER_CODE }),
    );
    expect(unlocked).toMatchObject({ kind: 'external', date: null });
    expect(unlocked.contactCount).toBeGreaterThan(0);
  });
});
