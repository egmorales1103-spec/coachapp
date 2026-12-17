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
import {
  backUpThenGenerateCharges,
  latestDailyBackupResult,
  runDailyBackup,
} from '../src/main/backup/daily';
import { dailyBackupName } from '../src/main/backup/rules';
import { BACKUP_SETTINGS_FILE, saveBackupFolder } from '../src/main/backup/settings';
import { createDayWatcher } from '../src/main/charge-generation/day-watcher';
import { localToday } from '../src/main/clock';
import type { Migration } from '../src/main/db/migrate';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { createPremigrationCopy } from '../src/main/db/premigration-copy';
import { loadFictitiousData } from '../src/main/dev/fictitious-data';
import { logError } from '../src/main/error-log/error-log';
import type { IsoDate } from '../src/shared/rules/date';

const lockedFiles = vi.hoisted(() => new Set<string>());

vi.mock('../src/main/error-log/error-log', { spy: true });

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  const rmSyncUnlessLocked: typeof real.rmSync = (path, options) => {
    if (lockedFiles.has(String(path))) {
      throw Object.assign(new Error('simulado'), { code: 'EBUSY' });
    }
    real.rmSync(path, options);
  };
  return { ...real, rmSync: rmSyncUnlessLocked };
});

const TODAY = '2026-12-11';
const TODAY_COPY = 'coachapp-respaldo-2026-12-11.db';

let root: string;
let dataFolder: string;
let backupFolder: string;
let opened: Database.Database[];

const settingsPath = () => join(dataFolder, BACKUP_SETTINGS_FILE);
const inBackup = (name: string) => join(backupFolder, name);
const filesIn = (folder: string) => readdirSync(folder).sort();
const dayName = (day: number) =>
  dailyBackupName(`2026-12-${String(day).padStart(2, '0')}` as IsoDate);

const track = <T extends Database.Database>(db: T): T => {
  opened.push(db);
  return db;
};

function openData(): AppDatabase {
  const db = track(openDatabase(join(dataFolder, 'datos.db')));
  loadFictitiousData(db, () => TODAY);
  return db;
}

const backUp = (db: AppDatabase, today = TODAY, isDevelopment = false) =>
  runDailyBackup(db, { settingsPath: settingsPath(), dataFolder, today, isDevelopment });

function writeOldBackups(count: number): string[] {
  const names = Array.from({ length: count }, (_unused, index) => dayName(index + 1));
  for (const name of names) writeFileSync(inBackup(name), `copia ${name}`);
  return names;
}

const rowsOf = (db: Database.Database, table: string) =>
  db.prepare(`SELECT * FROM ${table} ORDER BY id`).all();

function replaceVacuum(behavior: (target: string) => void): void {
  const realPrepare = Database.prototype.prepare;
  vi.spyOn(Database.prototype, 'prepare').mockImplementation(function (
    this: Database.Database,
    source: string,
  ) {
    if (source.startsWith('VACUUM INTO')) {
      return { run: (target: string) => behavior(target) } as unknown as Database.Statement;
    }
    return realPrepare.call(this, source);
  });
}

function failWith(code: string): (target: string) => void {
  return (target) => {
    writeFileSync(target, 'a medias');
    throw Object.assign(new Error('simulado'), { code });
  };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'coachdesk-respaldo-'));
  dataFolder = join(root, 'datos');
  backupFolder = join(root, 'respaldo');
  mkdirSync(dataFolder);
  mkdirSync(backupFolder);
  saveBackupFolder(settingsPath(), backupFolder);
  opened = [];
});

afterEach(() => {
  lockedFiles.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
  for (const db of opened) if (db.open) db.close();
  rmSync(root, { recursive: true, force: true });
});

describe('copia diaria: caso normal', () => {
  it('crea la copia de hoy, completa, íntegra y sin archivos de más', () => {
    const db = openData();

    expect(backUp(db)).toEqual({ outcome: 'created', pruneFailed: false });

    expect(filesIn(backupFolder)).toEqual([TODAY_COPY]);
    const copy = track(new Database(inBackup(TODAY_COPY), { readonly: true }));
    expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(rowsOf(copy, 'contacts')).toEqual(rowsOf(db, 'contacts'));
    expect(rowsOf(copy, 'charges')).toEqual(rowsOf(db, 'charges'));
    expect(rowsOf(copy, 'contacts').length).toBeGreaterThan(0);
  });

  it('la segunda vez en el día no escribe nada', () => {
    const db = openData();
    backUp(db);
    const before = statSync(inBackup(TODAY_COPY)).mtimeMs;
    writeOldBackups(10);

    expect(backUp(db)).toEqual({ outcome: 'already-today' });

    expect(filesIn(backupFolder)).toHaveLength(11);
    expect(statSync(inBackup(TODAY_COPY)).mtimeMs).toBe(before);
  });

  it('con 10 copias anteriores quedan 10: se quita solo la más vieja', () => {
    const old = writeOldBackups(10);

    expect(backUp(openData())).toEqual({ outcome: 'created', pruneFailed: false });

    expect(filesIn(backupFolder)).toEqual([...old.slice(1), TODAY_COPY]);
  });

  it('en desarrollo, con 15 copias, no se quita ninguna', () => {
    const names = Array.from({ length: 15 }, (_unused, index) => dayName(index + 1));
    for (const name of names) writeFileSync(inBackup(name), name);

    backUp(openData(), '2026-12-20', true);

    expect(filesIn(backupFolder)).toHaveLength(16);
  });

  it('con el reloj atrasado hace la copia y no quita ninguna', () => {
    writeOldBackups(10);

    expect(backUp(openData(), '2026-11-01')).toEqual({ outcome: 'created', pruneFailed: false });

    expect(filesIn(backupFolder)).toHaveLength(11);
  });

  it('no toca archivos ajenos, carpetas ni lo que hay dentro de subcarpetas', () => {
    writeOldBackups(10);
    const foreign = [
      'foto.jpg',
      'coachapp-respaldo-2026-02-30.db',
      'Coachapp-respaldo-2026-01-01.db',
    ];
    for (const name of foreign) writeFileSync(inBackup(name), name);
    const folderLikeACopy = inBackup('coachapp-respaldo-2026-01-02.db');
    mkdirSync(folderLikeACopy);
    mkdirSync(inBackup('sub'));
    writeFileSync(inBackup(join('sub', dayName(1))), 'dentro');

    expect(backUp(openData())).toEqual({ outcome: 'created', pruneFailed: false });

    for (const name of foreign) expect(readFileSync(inBackup(name), 'utf8')).toBe(name);
    expect(existsSync(folderLikeACopy)).toBe(true);
    expect(readFileSync(inBackup(join('sub', dayName(1))), 'utf8')).toBe('dentro');
    expect(existsSync(inBackup(dayName(1)))).toBe(false);
    expect(existsSync(inBackup(dayName(2)))).toBe(true);
  });
});

describe('copia diaria: dato inválido o faltante', () => {
  it('sin carpeta elegida responde no-folder', () => {
    rmSync(settingsPath());

    expect(backUp(openData())).toMatchObject({ outcome: 'no-folder' });
  });

  it('con el ajuste dañado responde no-folder sin sobrescribirlo', () => {
    writeFileSync(settingsPath(), '{ roto');

    expect(backUp(openData())).toMatchObject({ outcome: 'no-folder' });
    expect(readFileSync(settingsPath(), 'utf8')).toBe('{ roto');
  });

  it('una fecha de hoy inválida no escribe ni quita nada', () => {
    const old = writeOldBackups(10);

    expect(backUp(openData(), '2026-02-30').outcome).toBe('backup-failed');
    expect(filesIn(backupFolder)).toEqual(old);
  });

  it('un archivo con el nombre de hoy en otras mayúsculas no se pisa', () => {
    const shouting = 'COACHAPP-RESPALDO-2026-12-11.DB';
    writeFileSync(inBackup(shouting), 'del coach');

    expect(backUp(openData()).outcome).toBe('backup-failed');

    expect(filesIn(backupFolder)).toEqual([shouting]);
    expect(readFileSync(inBackup(shouting), 'utf8')).toBe('del coach');
  });
});

describe('copia diaria: carpeta, disco o archivo con problemas', () => {
  it('no borra un .parcial que no creó', () => {
    const foreign = `${TODAY_COPY.toUpperCase()}.PARCIAL`;
    writeFileSync(inBackup(foreign), 'del coach');

    expect(backUp(openData()).outcome).toBe('backup-failed');

    expect(filesIn(backupFolder)).toEqual([foreign]);
    expect(readFileSync(inBackup(foreign), 'utf8')).toBe('del coach');
  });

  it('sin la carpeta responde folder-missing y al volver hace la copia', () => {
    const db = openData();
    rmSync(backupFolder, { recursive: true });

    expect(backUp(db)).toMatchObject({ outcome: 'folder-missing' });
    expect(existsSync(backupFolder)).toBe(false);

    mkdirSync(backupFolder);
    expect(backUp(db).outcome).toBe('created');
  });

  it('si la carpeta es un archivo responde folder-missing', () => {
    rmSync(backupFolder, { recursive: true });
    writeFileSync(backupFolder, 'no soy carpeta');

    expect(backUp(openData())).toMatchObject({ outcome: 'folder-missing' });
  });

  it.each([
    ['disco lleno', failWith('SQLITE_FULL')],
    ['carpeta de solo lectura', failWith('SQLITE_READONLY')],
    ['copia que no pasa la comprobación', (target: string) => writeFileSync(target, '')],
    ['copia dañada', (target: string) => writeFileSync(target, 'no es una base'.repeat(80))],
  ])('con %s no deja temporales y conserva todas las anteriores', (_name, behavior) => {
    const db = openData();
    const old = writeOldBackups(10);
    replaceVacuum(behavior);

    const result = backUp(db);

    expect(result.outcome).toBe('backup-failed');
    const message = result.outcome === 'backup-failed' ? result.message : '';
    expect(message).toMatch(/espacio en el disco.*permisos.*abierto en otro programa/);
    expect(message).not.toContain(root);
    expect(filesIn(backupFolder)).toEqual(old);
  });

  it('si no puede borrar una copia vieja, la nueva vale y lo avisa', () => {
    const old = writeOldBackups(10);
    lockedFiles.add(inBackup(old[0] ?? ''));

    expect(backUp(openData())).toEqual({ outcome: 'created', pruneFailed: true });

    expect(filesIn(backupFolder)).toEqual([...old, TODAY_COPY]);
  });

  it('reemplaza el .parcial de hoy que dejó un corte de luz y no toca los de otros días', () => {
    writeFileSync(inBackup(`${TODAY_COPY}.parcial`), 'a medias');
    writeFileSync(inBackup(`${dayName(1)}.parcial`), 'otro día');

    expect(backUp(openData()).outcome).toBe('created');

    expect(filesIn(backupFolder)).toEqual([`${dayName(1)}.parcial`, TODAY_COPY]);
  });

  it('si el .parcial de hoy está bloqueado responde backup-failed y lo deja', () => {
    const leftover = inBackup(`${TODAY_COPY}.parcial`);
    writeFileSync(leftover, 'a medias');
    lockedFiles.add(leftover);

    expect(backUp(openData()).outcome).toBe('backup-failed');
    expect(readFileSync(leftover, 'utf8')).toBe('a medias');
  });
});

describe('respaldo antes de generar los cobros', () => {
  const options = (today: () => string, usesFictitiousData = false) => ({
    settingsPath: settingsPath(),
    dataFolder,
    isDevelopment: false,
    usesFictitiousData,
    today,
  });
  const chargeCount = (db: Database.Database) =>
    db.prepare<[], number>('SELECT count(*) FROM charges').pluck().get() ?? 0;
  const chargesInCopy = (name: string) =>
    chargeCount(track(new Database(inBackup(name), { readonly: true })));

  it('la copia guarda lo que había antes de generar y recuerda el resultado', () => {
    const db = openData();
    const before = chargeCount(db);

    const report = backUpThenGenerateCharges(
      db,
      options(() => TODAY),
    );

    expect(report.outcome).toBe('generated');
    expect(chargeCount(db)).toBeGreaterThan(before);
    expect(chargesInCopy(TODAY_COPY)).toBe(before);
    expect(latestDailyBackupResult()).toEqual({ outcome: 'created', pruneFailed: false });
  });

  it('al cambiar el día con la app abierta copia antes de generar los cobros nuevos', () => {
    vi.useFakeTimers();
    let today = TODAY;
    const db = openData();
    const generate = () =>
      backUpThenGenerateCharges(
        db,
        options(() => today),
      );
    const watcher = createDayWatcher({
      initialReport: generate(),
      generate,
      onReport: () => {},
      today: () => today,
    });
    const beforeNewDay = chargeCount(db);

    today = '2027-01-11';
    watcher.check();
    watcher.stop();

    expect(chargeCount(db)).toBeGreaterThan(beforeNewDay);
    expect(chargesInCopy('coachapp-respaldo-2027-01-11.db')).toBe(beforeNewDay);
  });

  it('una falla del respaldo no impide generar los cobros', () => {
    const db = openData();
    replaceVacuum(failWith('SQLITE_FULL'));

    expect(
      backUpThenGenerateCharges(
        db,
        options(() => TODAY),
      ).outcome,
    ).toBe('generated');
    expect(latestDailyBackupResult()?.outcome).toBe('backup-failed');
  });

  it('con datos ficticios no respalda', () => {
    const db = openData();

    backUpThenGenerateCharges(
      db,
      options(() => TODAY, true),
    );

    expect(latestDailyBackupResult()).toEqual({ outcome: 'disabled-fictitious' });
    expect(filesIn(backupFolder)).toEqual([]);
  });
});

describe('copias previas a migrar: numeración y limpieza', () => {
  const migrations: Migration[] = [1, 2].map((version) => ({
    version,
    description: 'prueba',
    up: (db) => db.exec(`CREATE TABLE nota_${version} (texto TEXT)`),
  }));
  const COPY_DATE = new Date(2026, 11, 11);
  const inData = (name: string) => join(dataFolder, name);
  const copies = () => filesIn(dataFolder).filter((name) => name.includes('.bak'));
  const dataFile = () => inData('datos.db');
  const oldCopy = (day: number) => `datos.db.desde-v1-2026-01-0${day}.bak`;

  const extraMigration = (version: number): Migration => ({
    version,
    description: 'prueba',
    up: (db) => db.exec(`CREATE TABLE nota_${version} (texto TEXT)`),
  });

  function assertFailure(): never {
    throw new Error('migración rota a propósito');
  }

  function seedVersionOne(): void {
    track(openDatabase(dataFile(), migrations.slice(0, 1))).close();
  }

  function copyOnDate(): string {
    const db = track(new Database(dataFile()));
    return createPremigrationCopy(db, dataFile(), 1, COPY_DATE);
  }

  it.each([
    ['queda un hueco', ['datos.db.desde-v1-2026-12-11-3.bak'], '-4'],
    ['solo queda un .parcial', ['datos.db.desde-v1-2026-12-11-5.bak.parcial'], '-6'],
    [
      'hay números de dos cifras',
      ['datos.db.desde-v1-2026-12-11-9.bak', 'datos.db.desde-v1-2026-12-11-10.bak'],
      '-11',
    ],
    ['difiere en mayúsculas', ['DATOS.DB.desde-v1-2026-12-11.BAK'], '-2'],
    [
      'son de otra versión o fecha',
      ['datos.db.desde-v2-2026-12-11-7.bak', 'datos.db.desde-v1-2026-12-10-7.bak'],
      '',
    ],
  ])('numera con el más alto del día más 1 cuando %s', (_name, existing, suffix) => {
    seedVersionOne();
    for (const name of existing) writeFileSync(inData(name), name);

    expect(copyOnDate()).toBe(`datos.db.desde-v1-2026-12-11${suffix}.bak`);

    for (const name of existing) expect(readFileSync(inData(name), 'utf8')).toBe(name);
  });

  const copyOf = (version: number, stamp = '2026-01-01', suffix = '') =>
    `datos.db.desde-v${version}-${stamp}${suffix}.bak`;
  const writeCopies = (names: string[]) => {
    for (const name of names) writeFileSync(inData(name), 'vieja');
  };
  const failingThird = { ...extraMigration(3), up: () => assertFailure() };
  const startFailing = () =>
    expect(() =>
      openDatabase(dataFile(), [...migrations, failingThird], { isDevelopment: false }),
    ).toThrow(/versión 3/);

  it('conserva la más reciente de cada una de las últimas 3 versiones y la nueva', () => {
    const upToFour = [...migrations, extraMigration(3), extraMigration(4)];
    track(openDatabase(dataFile(), upToFour)).close();
    writeCopies([copyOf(1), copyOf(2), copyOf(3), copyOf(3, '2026-01-02'), 'foto.jpg']);

    track(openDatabase(dataFile(), [...upToFour, extraMigration(5)], { isDevelopment: false }));

    expect(copies()).toEqual([
      copyOf(2),
      copyOf(3, '2026-01-02'),
      `datos.db.desde-v4-${localToday()}.bak`,
    ]);
    expect(existsSync(inData('foto.jpg'))).toBe(true);
  });

  it('con una migración que falla no quita ninguna, ni tras 4 arranques', () => {
    seedVersionOne();

    for (let start = 1; start <= 4; start++) {
      startFailing();
      expect(copies().filter((name) => name.includes('.desde-v1-'))).toHaveLength(1);
    }

    expect(copies()).toHaveLength(4);
  });

  it('tras esos arranques fallidos, una migración que funciona conserva desde-v1', () => {
    seedVersionOne();
    for (let start = 1; start <= 4; start++) startFailing();

    track(openDatabase(dataFile(), [...migrations, extraMigration(3)], { isDevelopment: false }));

    const stamp = localToday();
    expect(copies()).toEqual([
      `datos.db.desde-v1-${stamp}.bak`,
      `datos.db.desde-v2-${stamp}-4.bak`,
    ]);
  });

  it('sin migraciones pendientes no quita nada', () => {
    seedVersionOne();
    writeCopies([1, 2, 3, 4, 5].map((day) => oldCopy(day)));

    track(openDatabase(dataFile(), migrations.slice(0, 1), { isDevelopment: false }));

    expect(copies()).toHaveLength(5);
  });

  it('en desarrollo no quita ninguna', () => {
    seedVersionOne();
    for (const stamp of ['desde-v1-2026-01-01', 'desde-v1-2026-01-02', 'desde-v1-2026-01-03']) {
      writeFileSync(inData(`datos.db.${stamp}.bak`), 'vieja');
    }

    track(openDatabase(dataFile(), migrations));

    expect(copies()).toHaveLength(4);
  });

  it('si no puede borrar la vieja, la apertura sigue y el aviso no lleva la ruta', () => {
    seedVersionOne();
    writeCopies([oldCopy(1), oldCopy(2)]);
    lockedFiles.add(inData(oldCopy(1)));
    vi.mocked(logError).mockClear();

    const db = track(openDatabase(dataFile(), migrations, { isDevelopment: false }));

    expect(db.pragma('user_version', { simple: true })).toBe(2);
    expect(copies()).toHaveLength(2);
    expect(existsSync(inData(oldCopy(1)))).toBe(true);
    expect(vi.mocked(logError).mock.calls).toEqual([
      ['startup', 'premigration-prune-failed', expect.any(AggregateError)],
    ]);
  });
});
