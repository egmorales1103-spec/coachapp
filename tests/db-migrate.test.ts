import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Migration, MigrationError } from '../src/main/db/migrate';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { describeStartupError } from '../src/main/db/startup-error';
import { type LockHolder, startLockHolder } from './support/lock-holder';

// Las tablas son inventadas: la primera migración real es T-07.
const createNote: Migration = {
  version: 1,
  description: 'tabla de prueba',
  up: (db) => db.exec('CREATE TABLE nota (texto TEXT NOT NULL)'),
};
const addColor: Migration = {
  version: 2,
  description: 'columna de prueba',
  up: (db) => db.exec('ALTER TABLE nota ADD COLUMN color TEXT'),
};

let folder: string;
let opened: AppDatabase[];
let lockHolders: LockHolder[];

function open(migrations: readonly Migration[], name = 'datos.db'): AppDatabase {
  const db = openDatabase(join(folder, name), migrations);
  opened.push(db);
  return db;
}

const version = (db: AppDatabase) => db.pragma('user_version', { simple: true });
const columns = (db: AppDatabase) =>
  db.prepare('SELECT name FROM pragma_table_info(?)').pluck().all('nota');

function catchError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba un error y no ocurrió');
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachapp-'));
  opened = [];
  lockHolders = [];
});

afterEach(async () => {
  await Promise.all(lockHolders.map((holder) => holder.stop()));
  for (const db of opened) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('migraciones al abrir', () => {
  it('lleva una base nueva a la última versión', () => {
    const db = open([createNote, addColor]);
    expect(version(db)).toBe(2);
    expect(columns(db)).toEqual(['texto', 'color']);
  });

  it('no repite migraciones al abrir una base que ya está al día', () => {
    open([createNote, addColor]).close();
    // Si repitiera la 1, CREATE TABLE fallaría porque la tabla ya existe.
    expect(version(open([createNote, addColor]))).toBe(2);
  });

  it('aplica solo las que faltan, conservando los datos', () => {
    const first = open([createNote]);
    first.prepare('INSERT INTO nota (texto) VALUES (?)').run('guardada');
    first.close();
    const db = open([createNote, addColor]);
    expect(version(db)).toBe(2);
    expect(db.prepare('SELECT texto FROM nota').pluck().all()).toEqual(['guardada']);
  });

  it('aplica en orden, de la versión actual a la última', () => {
    const order: number[] = [];
    const track = (m: Migration): Migration => ({
      ...m,
      up: (db) => {
        order.push(m.version);
        m.up(db);
      },
    });
    open([track(createNote), track(addColor)]);
    expect(order).toEqual([1, 2]);
  });

  it('deshace todo si una migración falla a la mitad y no cambia la versión', () => {
    const broken: Migration = {
      version: 2,
      description: 'falla a la mitad',
      up: (db) => {
        db.exec('ALTER TABLE nota ADD COLUMN color TEXT');
        db.exec('ESTO NO ES SQL');
      },
    };
    open([createNote]).close();
    expect(() => open([createNote, broken])).toThrow(MigrationError);

    const db = open([createNote]);
    expect(version(db)).toBe(1);
    expect(columns(db)).toEqual(['texto']);
  });

  it('muestra un mensaje claro cuando una migración falla', () => {
    const broken: Migration = {
      version: 1,
      description: 'falla',
      up: (db) => db.exec('ESTO NO ES SQL'),
    };
    const error = catchError(() => open([broken]));
    expect(describeStartupError(error)).toMatch(/versión 1.*se deshizo/);
  });

  it('no toca una base de versión futura y explica qué hacer', () => {
    const path = join(folder, 'futura.db');
    const future = new Database(path);
    future.pragma('user_version = 7');
    future.close();

    const error = catchError(() => open([createNote], 'futura.db'));
    expect((error as MigrationError).kind).toBe('newer-database');
    expect(describeStartupError(error)).toMatch(/versión más reciente/);

    const check = new Database(path);
    opened.push(check);
    expect(version(check)).toBe(7);
    // Ni siquiera se pasó a WAL: el archivo quedó como estaba.
    expect(check.pragma('journal_mode', { simple: true })).not.toBe('wal');
  });

  it('rechaza un user_version negativo sin aplicar ninguna migración', () => {
    // La 3 es independiente de las otras: con un recorte desde el final correría sola.
    const createExtra: Migration = {
      version: 3,
      description: 'tabla independiente',
      up: (db) => db.exec('CREATE TABLE extra (id INTEGER)'),
    };
    const path = join(folder, 'negativa.db');
    const negative = new Database(path);
    negative.pragma('user_version = -1');
    negative.close();

    const error = catchError(() => open([createNote, addColor, createExtra], 'negativa.db'));
    expect(error).toBeInstanceOf(MigrationError);
    expect(describeStartupError(error)).toMatch(/avisá al soporte/);
    expect(describeStartupError(error)).not.toContain(folder);

    const check = new Database(path);
    opened.push(check);
    expect(version(check)).toBe(-1);
    expect(check.prepare('SELECT COUNT(*) FROM sqlite_master').pluck().get()).toBe(0);
  });

  it('trata una versión entera enorme como base más nueva', () => {
    const path = join(folder, 'enorme.db');
    const huge = new Database(path);
    huge.pragma('user_version = 2147483647');
    huge.close();

    const error = catchError(() => open([createNote], 'enorme.db'));
    expect((error as MigrationError).kind).toBe('newer-database');
  });

  it('rechaza una migración asíncrona y no sube la versión', () => {
    const asynchronous: Migration = {
      version: 1,
      description: 'asíncrona',
      up: async () => {},
    };
    const error = catchError(() => open([asynchronous], 'asincrona.db'));
    expect(error).toBeInstanceOf(MigrationError);
    expect((error as MigrationError).kind).toBe('failed');
    expect(describeStartupError(error)).toMatch(/asíncrona/);

    const db = open([], 'asincrona.db');
    expect(version(db)).toBe(0);
  });

  it('detecta migraciones repetidas o con huecos sin aplicar ninguna', () => {
    const gap: Migration = { ...addColor, version: 3 };
    const repeated: Migration = { ...createNote, description: 'repetida' };
    for (const list of [
      [createNote, gap],
      [createNote, repeated],
    ]) {
      const error = catchError(() => open(list, 'mal.db'));
      expect((error as MigrationError).kind).toBe('invalid-list');
      expect(describeStartupError(error)).toMatch(/mal numeradas/);
    }
    const db = new Database(join(folder, 'mal.db'));
    opened.push(db);
    expect(version(db)).toBe(0);
  });
});

describe('archivo con problemas', () => {
  it('con el archivo bloqueado por otra conexión, falla claro y no cambia nada', () => {
    const path = join(folder, 'bloqueada.db');
    const locker = new Database(path);
    opened.push(locker);
    locker.exec('BEGIN EXCLUSIVE');

    const error = catchError(() => open([createNote], 'bloqueada.db'));
    expect(describeStartupError(error)).toMatch(/otro programa/);

    locker.exec('ROLLBACK');
    expect(version(locker)).toBe(0);
  });

  it('con un lector activo al pasar a WAL, falla claro, no cambia los datos y el siguiente arranque queda en WAL', () => {
    const path = join(folder, 'datos.db');
    const seed = open([createNote]);
    seed.prepare('INSERT INTO nota (texto) VALUES (?)').run('guardada');
    seed.pragma('journal_mode = DELETE');
    seed.close();
    const reader = new Database(path);
    opened.push(reader);
    reader.exec('BEGIN');
    reader.prepare('SELECT COUNT(*) FROM nota').get();

    const message = describeStartupError(catchError(() => open([createNote])));
    expect(message).toMatch(/otro programa/);
    expect(message).not.toContain(folder);

    reader.exec('ROLLBACK');
    expect(reader.pragma('journal_mode', { simple: true })).toBe('delete');
    reader.close();
    const db = open([createNote]);
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(version(db)).toBe(1);
    expect(db.prepare('SELECT texto FROM nota').pluck().all()).toEqual(['guardada']);
  });

  it('un bloqueo exclusivo que otro programa suelta a los 50 ms no impide arrancar con una migración pendiente', async () => {
    const path = join(folder, 'datos.db');
    new Database(path).close();
    const holder = startLockHolder(path, 'EXCLUSIVE', 50);
    lockHolders.push(holder);
    await holder.locked;
    const db = open([createNote, addColor]);
    expect(await holder.exitCode).toBe(0);
    expect(version(db)).toBe(2);
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
  });

  it('con el archivo de solo lectura, falla claro y no cambia la versión', () => {
    const path = join(folder, 'lectura.db');
    open([createNote], 'lectura.db').close();
    chmodSync(path, 0o444);
    try {
      const error = catchError(() => open([createNote, addColor], 'lectura.db'));
      expect(describeStartupError(error)).toMatch(/otro programa/);
    } finally {
      chmodSync(path, 0o666);
    }
    expect(version(open([createNote], 'lectura.db'))).toBe(1);
  });

  it('con un error desconocido no revela la ruta del archivo', () => {
    const message = describeStartupError(new Error(`falló ${join(folder, 'datos.db')}`));
    expect(message).not.toContain(folder);
  });
});
