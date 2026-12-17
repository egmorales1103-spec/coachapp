import {
  copyFileSync,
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
import { MIGRATIONS } from '../src/main/db/migrations';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { loadFictitiousData } from '../src/main/dev/fictitious-data';
import { logError } from '../src/main/error-log/error-log';
import { listRestoreCandidates, MAX_INSPECTABLE_COPY_BYTES } from '../src/main/restore/inspect';
import { type RestoreOptions, restoreFromCopy } from '../src/main/restore/restore';

const failures = vi.hoisted(() => ({
  renameInto: null as string | null,
  copyFileInto: null as string | null,
  removeNames: new Set<string>(),
  unreadableName: null as string | null,
  readPaths: [] as string[],
}));

vi.mock('../src/main/error-log/error-log', { spy: true });

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  const busy = () => Object.assign(new Error('simulado'), { code: 'EBUSY' });
  return {
    ...real,
    renameSync: (from: string, to: string) => {
      if (failures.renameInto !== null && String(to).endsWith(failures.renameInto)) throw busy();
      real.renameSync(from, to);
    },
    copyFileSync: (from: string, to: string) => {
      if (failures.copyFileInto !== null && String(to).endsWith(failures.copyFileInto)) {
        real.writeFileSync(to, 'a medias');
        throw Object.assign(new Error('simulado'), { code: 'ENOSPC' });
      }
      real.copyFileSync(from, to);
    },
    readFileSync: (path: string, ...rest: unknown[]) => {
      failures.readPaths.push(String(path));
      if (failures.unreadableName !== null && String(path).endsWith(failures.unreadableName)) {
        throw busy();
      }
      return (real.readFileSync as (...args: unknown[]) => unknown)(path, ...rest);
    },
    rmSync: (path: string, options?: Parameters<typeof real.rmSync>[1]) => {
      if ([...failures.removeNames].some((name) => String(path).endsWith(name))) throw busy();
      real.rmSync(path, options);
    },
  };
});

const TODAY = '2026-12-11';
const TABLES = [
  'contacts',
  'contact_stage_changes',
  'follow_ups',
  'plans',
  'memberships',
  'charges',
  'charge_events',
] as const;

let root: string;
let dataFolder: string;
let backupFolder: string;
let dataFile: string;
let opened: Database.Database[];

const track = (db: AppDatabase): AppDatabase => {
  opened.push(db);
  return db;
};
const filesIn = (folder: string) => readdirSync(folder).sort();
const tablesOf = (path: string) => {
  const db = new Database(path, { readonly: true });
  try {
    return TABLES.map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all());
  } finally {
    db.close();
  }
};
const countIn = (path: string, table: string) => {
  const db = new Database(path, { readonly: true });
  try {
    return db.prepare<[], number>(`SELECT COUNT(*) FROM ${table}`).pluck().get();
  } finally {
    db.close();
  }
};

function makeBackupOf(db: AppDatabase, name: string): string {
  const path = join(backupFolder, name);
  db.prepare('VACUUM INTO ?').run(path);
  return path;
}

function openData(): AppDatabase {
  return track(openDatabase(dataFile));
}

function optionsFor(copyPath: string, overrides: Partial<RestoreOptions> = {}): RestoreOptions {
  return {
    copyPath,
    dataFilePath: dataFile,
    today: TODAY,
    isDevelopment: false,
    usesFictitiousData: false,
    ...overrides,
  };
}

function expectError(result: ReturnType<typeof restoreFromCopy>, code: string) {
  expect(result).toMatchObject({ ok: false, code });
  if (!result.ok) {
    expect(result.message).not.toMatch(/[A-Za-z]:\\|coachdesk-restaurar|datos\.db|\.bak/);
  }
}

function seededDatabaseWithBackup(copyName = 'coachapp-respaldo-2026-12-10.db') {
  const db = openData();
  loadFictitiousData(db, () => TODAY);
  const copyPath = makeBackupOf(db, copyName);
  const copyTables = tablesOf(copyPath);
  db.prepare("UPDATE contacts SET name = 'Cambiado después de la copia'").run();
  return { db, copyPath, copyTables };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'coachdesk-restaurar-'));
  dataFolder = join(root, 'datos');
  backupFolder = join(root, 'respaldo');
  mkdirSync(dataFolder);
  mkdirSync(backupFolder);
  dataFile = join(dataFolder, 'datos.db');
  opened = [];
  failures.renameInto = null;
  failures.copyFileInto = null;
  failures.removeNames.clear();
  failures.unreadableName = null;
  failures.readPaths = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const db of opened) if (db.open) db.close();
  rmSync(root, { recursive: true, force: true });
});

describe('restaurar: caso normal', () => {
  it('deja los datos iguales a la copia y guarda antes los datos de antes', () => {
    const { db, copyPath, copyTables } = seededDatabaseWithBackup();
    const beforeRestore = join(root, 'antes.db');
    db.prepare('VACUUM INTO ?').run(beforeRestore);
    const tablesBefore = tablesOf(beforeRestore);

    const result = restoreFromCopy(db, optionsFor(copyPath));

    expect(result).toEqual({
      ok: true,
      restoredFrom: 'coachapp-respaldo-2026-12-10.db',
      preRestoreCopy: 'datos.db.antes-de-restaurar-2026-12-11.bak',
      databaseClosed: true,
    });
    expect(db.open).toBe(false);
    expect(tablesOf(dataFile)).toEqual(copyTables);
    expect(tablesOf(join(dataFolder, 'datos.db.antes-de-restaurar-2026-12-11.bak'))).toEqual(
      tablesBefore,
    );
    expect(filesIn(dataFolder)).toEqual(['datos.db', 'datos.db.antes-de-restaurar-2026-12-11.bak']);
  });

  it('criterio 4: sin archivo de datos, una base nueva y la copia devuelven todo', () => {
    const original = openData();
    loadFictitiousData(original, () => TODAY);
    const copyPath = makeBackupOf(original, 'coachapp-respaldo-2026-12-10.db');
    const copyTables = tablesOf(copyPath);
    original.close();
    rmSync(dataFile);
    rmSync(`${dataFile}-wal`, { force: true });
    rmSync(`${dataFile}-shm`, { force: true });

    const fresh = openData();
    expect(restoreFromCopy(fresh, optionsFor(copyPath))).toMatchObject({ ok: true });

    expect(tablesOf(dataFile)).toEqual(copyTables);
    expect(countIn(dataFile, 'contacts')).toBeGreaterThan(0);
    expect(countIn(dataFile, 'charge_events')).toBeGreaterThan(0);
  });

  it('una copia de una versión anterior se migra al reabrir y no pierde nada', () => {
    const old = track(
      openDatabase(join(backupFolder, 'coachapp-respaldo-2026-12-01.db'), MIGRATIONS.slice(0, 3)),
    );
    old.exec("INSERT INTO contacts (name, created_on) VALUES ('Persona de prueba', '2026-11-01')");
    old.pragma('journal_mode = DELETE');
    old.close();
    const db = openData();

    const result = restoreFromCopy(
      db,
      optionsFor(join(backupFolder, 'coachapp-respaldo-2026-12-01.db')),
    );
    expect(result).toMatchObject({ ok: true });

    const reopened = openData();
    expect(reopened.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length);
    expect(reopened.prepare('SELECT name FROM contacts').pluck().all()).toEqual([
      'Persona de prueba',
    ]);
    expect(filesIn(dataFolder).filter((name) => name.includes('.desde-v3-'))).toHaveLength(1);
  });

  it('varias restauraciones el mismo día siguen la numeración y quedan tres copias previas', () => {
    let db = openData();
    loadFictitiousData(db, () => TODAY);
    const copyPath = makeBackupOf(db, 'coachapp-respaldo-2026-12-10.db');
    for (let attempt = 0; attempt < 4; attempt += 1) {
      expect(restoreFromCopy(db, optionsFor(copyPath))).toMatchObject({ ok: true });
      db = openData();
    }

    expect(filesIn(dataFolder)).toEqual([
      'datos.db',
      'datos.db.antes-de-restaurar-2026-12-11-2.bak',
      'datos.db.antes-de-restaurar-2026-12-11-3.bak',
      'datos.db.antes-de-restaurar-2026-12-11-4.bak',
    ]);
  });

  it('no deja registros viejos ni el archivo preparado de un intento cortado', () => {
    const { db, copyPath, copyTables } = seededDatabaseWithBackup();
    writeFileSync(`${dataFile}.restaurando`, 'resto de un intento cortado');

    expect(restoreFromCopy(db, optionsFor(copyPath))).toMatchObject({ ok: true });

    expect(existsSync(`${dataFile}.restaurando`)).toBe(false);
    expect(existsSync(`${dataFile}-wal`)).toBe(false);
    expect(existsSync(`${dataFile}-shm`)).toBe(false);
    expect(tablesOf(dataFile)).toEqual(copyTables);
  });

  it('una falla al quitar una copia previa vieja no invalida la restauración', () => {
    const { db, copyPath } = seededDatabaseWithBackup();
    for (const sequence of ['', '-2', '-3']) {
      writeFileSync(join(dataFolder, `datos.db.antes-de-restaurar-2026-12-10${sequence}.bak`), 'x');
    }
    failures.removeNames.add('antes-de-restaurar-2026-12-10.bak');
    vi.mocked(logError).mockClear();

    expect(restoreFromCopy(db, optionsFor(copyPath))).toMatchObject({ ok: true });
    expect(vi.mocked(logError).mock.calls).toEqual([
      ['restore', 'prerestore-prune-failed', expect.any(AggregateError)],
    ]);
  });
});

describe('restaurar: dato inválido o faltante', () => {
  function expectUntouched(db: AppDatabase, before: Buffer, namesBefore: string[]) {
    expect(db.open).toBe(true);
    expect(readFileSync(dataFile).length).toBeGreaterThan(0);
    expect(
      filesIn(dataFolder).filter((name) => !name.endsWith('-wal') && !name.endsWith('-shm')),
    ).toEqual(namesBefore.filter((name) => !name.endsWith('-wal') && !name.endsWith('-shm')));
    expect(before.length).toBeGreaterThan(0);
  }

  function invalidCopies(): Record<string, string> {
    const { copyPath } = seededDatabaseWithBackup('coachapp-respaldo-2026-12-10.db');
    const empty = join(backupFolder, 'vacia.db');
    writeFileSync(empty, '');
    const text = join(backupFolder, 'texto.db');
    writeFileSync(text, 'hola, esto no es una base de datos');
    const noTables = join(backupFolder, 'sin-tablas.db');
    const bare = new Database(noTables);
    bare.exec('CREATE TABLE otra (id INTEGER)');
    bare.pragma('user_version = 1');
    bare.close();
    const altered = join(backupFolder, 'alterada.db');
    copyFileSync(copyPath, altered);
    const bytes = readFileSync(altered);
    bytes.fill(0xab, 4096, bytes.length);
    writeFileSync(altered, bytes);
    return { empty, text, noTables, altered };
  }

  it('rechaza copias vacías, de texto, sin las tablas esperadas o alteradas sin tocar nada', () => {
    const copies = invalidCopies();
    const db = openData();
    const before = readFileSync(dataFile);
    const namesBefore = filesIn(dataFolder);

    for (const copyPath of Object.values(copies)) {
      expectError(restoreFromCopy(db, optionsFor(copyPath)), 'restore-copy-invalid');
      expectUntouched(db, before, namesBefore);
    }
  });

  it('rechaza una copia de una versión más nueva que la app', () => {
    const db = openData();
    const future = join(backupFolder, 'coachapp-respaldo-2026-12-10.db');
    db.prepare('VACUUM INTO ?').run(future);
    const copy = new Database(future);
    copy.pragma(`user_version = ${MIGRATIONS.length + 1}`);
    copy.close();
    const namesBefore = filesIn(dataFolder);

    expectError(restoreFromCopy(db, optionsFor(future)), 'restore-copy-newer-version');
    expectUntouched(db, readFileSync(dataFile), namesBefore);
  });

  it('rechaza restaurar el propio archivo de datos', () => {
    const db = openData();
    const namesBefore = filesIn(dataFolder);

    expectError(restoreFromCopy(db, optionsFor(dataFile)), 'restore-copy-invalid');
    expectUntouched(db, readFileSync(dataFile), namesBefore);
  });

  it('avisa cuando la copia ya no está', () => {
    const db = openData();
    const namesBefore = filesIn(dataFolder);

    expectError(
      restoreFromCopy(db, optionsFor(join(backupFolder, 'coachapp-respaldo-2026-12-10.db'))),
      'restore-copy-not-found',
    );
    expectUntouched(db, readFileSync(dataFile), namesBefore);
  });

  it('rechaza una carpeta en lugar de un archivo', () => {
    const db = openData();
    expectError(restoreFromCopy(db, optionsFor(backupFolder)), 'restore-copy-invalid');
    expect(db.open).toBe(true);
  });

  it('con el conjunto ficticio no restaura', () => {
    const { db, copyPath } = seededDatabaseWithBackup();

    expectError(
      restoreFromCopy(db, optionsFor(copyPath, { usesFictitiousData: true })),
      'restore-disabled-fictitious',
    );
    expect(db.open).toBe(true);
  });

  it('una fecha inválida no toca nada', () => {
    const { db, copyPath } = seededDatabaseWithBackup();
    const namesBefore = filesIn(dataFolder);

    expectError(
      restoreFromCopy(db, optionsFor(copyPath, { today: '2026-13-45' })),
      'restore-failed',
    );
    expectUntouched(db, readFileSync(dataFile), namesBefore);
  });

  it('una segunda restauración sobre la misma conexión recibe restore-in-progress', () => {
    const { db, copyPath } = seededDatabaseWithBackup();
    expect(restoreFromCopy(db, optionsFor(copyPath))).toMatchObject({ ok: true });

    expectError(restoreFromCopy(db, optionsFor(copyPath)), 'restore-in-progress');
  });
});

describe('restaurar: fallas del entorno', () => {
  it('sin espacio libre suficiente no toca nada', () => {
    const { db, copyPath } = seededDatabaseWithBackup();
    const namesBefore = filesIn(dataFolder);
    const requested: string[] = [];

    const result = restoreFromCopy(
      db,
      optionsFor(copyPath, {
        freeBytesIn: (folder) => {
          requested.push(folder);
          return 1;
        },
      }),
    );

    expectError(result, 'restore-not-enough-space');
    expect(requested).toEqual([dataFolder]);
    expect(db.open).toBe(true);
    expect(filesIn(dataFolder)).toEqual(namesBefore);
  });

  it('pide al menos tres veces el tamaño de la base', () => {
    const { db, copyPath } = seededDatabaseWithBackup();
    const pages = db.pragma('page_count', { simple: true }) as number;
    const pageSize = db.pragma('page_size', { simple: true }) as number;
    const needed = pages * pageSize * 3;

    expectError(
      restoreFromCopy(db, optionsFor(copyPath, { freeBytesIn: () => needed - 1 })),
      'restore-not-enough-space',
    );
    expect(
      restoreFromCopy(db, optionsFor(copyPath, { freeBytesIn: () => needed * 2 })),
    ).toMatchObject({
      ok: true,
    });
  });

  it('una copia tomada por otro programa se informa y no cambia nada', () => {
    const { db, copyPath } = seededDatabaseWithBackup();
    failures.unreadableName = 'coachapp-respaldo-2026-12-10.db';
    const namesBefore = filesIn(dataFolder);

    expectError(restoreFromCopy(db, optionsFor(copyPath)), 'restore-copy-unreadable');
    expect(db.open).toBe(true);
    expect(filesIn(dataFolder)).toEqual(namesBefore);
  });

  it('si falla la copia previa no se reemplaza nada y no queda un archivo a medias', () => {
    const { db, copyPath } = seededDatabaseWithBackup();
    const realPrepare = Database.prototype.prepare;
    vi.spyOn(Database.prototype, 'prepare').mockImplementation(function (
      this: Database.Database,
      source: string,
    ) {
      if (source.startsWith('VACUUM INTO')) {
        return {
          run: (target: string) => {
            writeFileSync(target, 'a medias');
            throw Object.assign(new Error('simulado'), { code: 'SQLITE_FULL' });
          },
        } as unknown as Database.Statement;
      }
      return realPrepare.call(this, source);
    });
    const namesBefore = filesIn(dataFolder);

    expectError(restoreFromCopy(db, optionsFor(copyPath)), 'restore-pre-copy-failed');
    expect(db.open).toBe(true);
    expect(filesIn(dataFolder)).toEqual(namesBefore);
  });

  it('si el disco se llena al preparar el archivo nuevo, los datos siguen enteros', () => {
    const { db, copyPath } = seededDatabaseWithBackup();
    const before = readFileSync(dataFile);
    failures.copyFileInto = 'datos.db.restaurando';

    const result = restoreFromCopy(db, optionsFor(copyPath));

    expectError(result, 'restore-failed');
    expect(result.ok === false && result.databaseClosed).toBe(false);
    expect(db.open).toBe(true);
    expect(existsSync(`${dataFile}.restaurando`)).toBe(false);
    expect(readFileSync(dataFile).equals(before)).toBe(true);
  });

  it('si el reemplazo falla con la base cerrada, el archivo original queda intacto y se reabre', () => {
    const { db, copyPath } = seededDatabaseWithBackup();
    db.pragma('wal_checkpoint(TRUNCATE)');
    const dataBefore = tablesOf(dataFile);
    failures.renameInto = 'datos.db';

    const result = restoreFromCopy(db, optionsFor(copyPath));

    expectError(result, 'restore-replace-failed');
    expect(result.ok === false && result.databaseClosed).toBe(true);
    expect(db.open).toBe(false);
    expect(existsSync(`${dataFile}.restaurando`)).toBe(false);
    expect(tablesOf(dataFile)).toEqual(dataBefore);
    expect(filesIn(dataFolder)).toContain('datos.db.antes-de-restaurar-2026-12-11.bak');
    const reopened = openData();
    expect(reopened.prepare('SELECT name FROM contacts LIMIT 1').pluck().get()).toBe(
      'Cambiado después de la copia',
    );
  });

  it('tras una falla con la base cerrada no se acepta otra restauración con esa conexión', () => {
    const { db, copyPath } = seededDatabaseWithBackup();
    failures.renameInto = 'datos.db';
    restoreFromCopy(db, optionsFor(copyPath));
    failures.renameInto = null;

    expectError(restoreFromCopy(db, optionsFor(copyPath)), 'restore-in-progress');
  });
});

describe('restaurar: copia cruda en modo WAL y conexión', () => {
  function rawWalCopy(name: string): { path: string; tables: unknown[] } {
    const source = join(root, 'origen.db');
    const db = new Database(source);
    db.pragma('journal_mode = WAL');
    db.close();
    const sourceDb = openDatabase(source);
    loadFictitiousData(sourceDb, () => TODAY);
    sourceDb.pragma('wal_checkpoint(TRUNCATE)');
    sourceDb.close();
    const tables = tablesOf(source);
    rmSync(`${source}-wal`, { force: true });
    rmSync(`${source}-shm`, { force: true });
    const path = join(backupFolder, name);
    copyFileSync(source, path);
    expect(readFileSync(path)[18]).toBe(2);
    return { path, tables };
  }

  it('listar y restaurar una copia cruda en WAL no deja archivos auxiliares junto a ella', () => {
    const raw = rawWalCopy('coachapp-respaldo-2026-12-10.db');
    expect(listRestoreCandidates({ dataFolder, backupFolder })[0]).toMatchObject({
      problem: null,
      kind: 'daily',
    });
    expect(filesIn(backupFolder)).toEqual(['coachapp-respaldo-2026-12-10.db']);
    const db = openData();

    expect(restoreFromCopy(db, optionsFor(raw.path))).toMatchObject({ ok: true });

    expect(filesIn(backupFolder)).toEqual(['coachapp-respaldo-2026-12-10.db']);
    expect(tablesOf(dataFile)).toEqual(raw.tables);
    expect(filesIn(dataFolder).filter((name) => name.includes('restaurando'))).toEqual([]);
  });

  it('borra los auxiliares del archivo de preparación, con éxito y con falla', () => {
    const raw = rawWalCopy('coachapp-respaldo-2026-12-10.db');
    const staleFiles = ['-wal', '-shm'].map((suffix) => `${dataFile}.restaurando${suffix}`);
    for (const stale of staleFiles) writeFileSync(stale, 'resto');
    const db = openData();
    failures.renameInto = 'datos.db';

    expectError(restoreFromCopy(db, optionsFor(raw.path)), 'restore-replace-failed');
    expect(filesIn(dataFolder).filter((name) => name.includes('restaurando'))).toEqual([]);

    for (const stale of staleFiles) writeFileSync(stale, 'resto');
    failures.renameInto = null;
    const next = openData();
    expect(restoreFromCopy(next, optionsFor(raw.path))).toMatchObject({ ok: true });
    expect(filesIn(dataFolder).filter((name) => name.includes('restaurando'))).toEqual([]);
  });

  it('rechaza un dataFilePath distinto del archivo de la conexión', () => {
    const { db, copyPath } = seededDatabaseWithBackup();
    const otherFile = join(dataFolder, 'otro.db');
    writeFileSync(otherFile, 'no es la conexión');
    const namesBefore = filesIn(dataFolder);

    expectError(
      restoreFromCopy(db, optionsFor(copyPath, { dataFilePath: otherFile })),
      'restore-failed',
    );
    expect(db.open).toBe(true);
    expect(filesIn(dataFolder)).toEqual(namesBefore);
    expect(readFileSync(otherFile, 'utf8')).toBe('no es la conexión');
  });

  it('rechaza una conexión en memoria', () => {
    const { copyPath } = seededDatabaseWithBackup();
    const memory = track(openDatabase(':memory:'));

    expectError(restoreFromCopy(memory, optionsFor(copyPath)), 'restore-failed');
    expect(memory.open).toBe(true);
  });
});

describe('restaurar: tope de tamaño de la copia', () => {
  function copyWithSize() {
    const { db, copyPath, copyTables } = seededDatabaseWithBackup();
    return { db, copyPath, copyTables, size: statSync(copyPath).size };
  }

  it('acepta una copia justo en el tope y la lista sin problema', () => {
    const { db, copyPath, copyTables, size } = copyWithSize();

    expect(
      listRestoreCandidates({ dataFolder, backupFolder, maxInspectableBytes: size })[0]?.problem,
    ).toBeNull();
    expect(restoreFromCopy(db, optionsFor(copyPath, { maxInspectableBytes: size }))).toMatchObject({
      ok: true,
    });
    expect(tablesOf(dataFile)).toEqual(copyTables);
  });

  it('una copia un byte sobre el tope sale too-large en el listado', () => {
    const { size } = copyWithSize();

    expect(
      listRestoreCandidates({ dataFolder, backupFolder, maxInspectableBytes: size - 1 })[0],
    ).toMatchObject({ problem: 'too-large', schemaVersion: null, contactCount: null });
  });

  it('una copia sobre el tope no se restaura: datos intactos, sin copia previa ni lectura a memoria', () => {
    const { db, copyPath, size } = copyWithSize();
    const before = readFileSync(dataFile);
    const namesBefore = filesIn(dataFolder);

    const result = restoreFromCopy(db, optionsFor(copyPath, { maxInspectableBytes: size - 1 }));

    expectError(result, 'restore-copy-too-large');
    expect(failures.readPaths).not.toContain(copyPath);
    expect(db.open).toBe(true);
    expect(filesIn(dataFolder)).toEqual(namesBefore);
    expect(readFileSync(dataFile).equals(before)).toBe(true);
  });

  it('el tope por defecto es de 200 MB', () => {
    expect(MAX_INSPECTABLE_COPY_BYTES).toBe(200 * 1024 * 1024);
  });
});
