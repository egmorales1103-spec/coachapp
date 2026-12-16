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
} from '../src/main/restore/handlers';
import {
  CHECKING_FOLDER_NAME,
  inspectEncryptedCopy,
  listRestoreCandidates,
} from '../src/main/restore/inspect';
import { type RestoreOptions, restoreFromCopy } from '../src/main/restore/restore';
import {
  createKeyMaterial,
  type KdfParams,
  KEY_FILE_NAME,
  writeKeyFile,
} from '../src/main/security/key-file';
import type { RestoreCandidateView } from '../src/shared/restore';
import type { Result } from '../src/shared/result';

const faults = vi.hoisted(() => ({
  renameInto: null as string | null,
  beforeRename: null as null | ((from: string, to: string) => void),
  writeInto: null as string | null,
  copyInto: null as string | null,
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
      if (faults.copyInto !== null && String(to).endsWith(faults.copyInto)) throw full();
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

  it('una copia sin su .clave no se puede restaurar', async () => {
    const { path } = await seedOtherInstallationCopy('2026-12-08', { withKeyFile: false });
    const database = openInstallation(current);

    const result = restoreFromCopy(database, optionsFor(path));

    expect(result).toMatchObject({ ok: false, code: 'restore-copy-missing-key-file' });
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
  });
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

    expect(migrated.pragma('user_version', { simple: true })).toBe(4);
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

describe('restaurar desde un archivo externo con clave', () => {
  it('el .clave de una copia externa es el que está a su lado con el mismo nombre', async () => {
    const { path } = await seedOtherInstallationCopy('2026-12-08');
    const database = openInstallation(current);
    const externalPath = copyToExternalFolder(path);
    const context = contextFor(database, { pickFile: async () => externalPath });

    const chosen = valueOfOk(await chooseRestoreFileHandler(context));

    expect(chosen).toMatchObject({ kind: 'external', protection: 'needs-secret' });
  });

  it('restaurar por el canal una copia de otra clave da copia necesita contraseña', async () => {
    await seedOtherInstallationCopy('2026-12-08');
    const database = openInstallation(current);
    const context = contextFor(database);
    const view = viewByDate(valueOfOk(listRestoreCopiesHandler(context)), '2026-12-08');

    const result = await restoreCopyHandler(context, { id: view.id });

    expect(errorCodeOf(result)).toBe('restore-copy-needs-secret');
    expect(database.open).toBe(true);
    expect(calls.restarts).toBe(0);
  });
});

function copyToExternalFolder(path: string): string {
  const externalFolder = join(root, 'usb');
  mkdirSync(externalFolder);
  const externalPath = join(externalFolder, 'copia-externa.db');
  writeFileSync(externalPath, readFileSync(path));
  writeFileSync(`${externalPath}.clave`, readFileSync(`${path}.clave`));
  return externalPath;
}
