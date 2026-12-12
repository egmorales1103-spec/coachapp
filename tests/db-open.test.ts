import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WrongKeyOrCorruptError } from '../src/main/db/database-key';
import { type AppDatabase, getSqliteVersion, openDatabase } from '../src/main/db/open';
import { describeStartupError } from '../src/main/db/startup-error';
import { DATABASE_BUSY_TIMEOUT_MS } from '../src/shared/app-config';

// Las tablas de estas pruebas son inventadas: el modelo de datos real es de la etapa 4.
let folder: string;
let opened: AppDatabase[];

function open(name: string): AppDatabase {
  const db = openDatabase(join(folder, name));
  opened.push(db);
  return db;
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachapp-'));
  opened = [];
});

afterEach(() => {
  for (const db of opened) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('openDatabase', () => {
  it('abre la base y responde con la versión de SQLite', () => {
    expect(getSqliteVersion(open('datos.db'))).toMatch(/^3\.\d+/);
  });

  it('activa WAL y las claves foráneas', () => {
    const db = open('datos.db');
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });

  it('rechaza una referencia a un registro que no existe', () => {
    const db = open('datos.db');
    db.exec(
      'CREATE TABLE padre (id INTEGER PRIMARY KEY); CREATE TABLE hijo (padre_id INTEGER NOT NULL REFERENCES padre(id));',
    );
    expect(() => db.prepare('INSERT INTO hijo VALUES (?)').run(99)).toThrow(/FOREIGN KEY/);
  });

  it('deshace toda la operación si falla a la mitad', () => {
    const db = open('datos.db');
    db.exec('CREATE TABLE nota (texto TEXT NOT NULL)');
    const insertTwo = db.transaction(() => {
      db.prepare('INSERT INTO nota VALUES (?)').run('primera');
      db.prepare('INSERT INTO nota VALUES (?)').run(null);
    });
    expect(insertTwo).toThrow(/NOT NULL/);
    expect(db.prepare('SELECT COUNT(*) FROM nota').pluck().get()).toBe(0);
  });

  it('restaura los datos desde una copia hecha con la base abierta', () => {
    const db = open('datos.db');
    db.exec("CREATE TABLE nota (texto TEXT NOT NULL); INSERT INTO nota VALUES ('guardada')");
    // VACUUM INTO y no db.backup(): este último falla con la base cifrada (spike S2, ADR 0002).
    db.prepare('VACUUM INTO ?').run(join(folder, 'copia.db'));
    db.exec('DELETE FROM nota');
    expect(open('copia.db').prepare('SELECT texto FROM nota').pluck().all()).toEqual(['guardada']);
  });

  it('falla con un error claro si el archivo no es una base de datos', () => {
    writeFileSync(join(folder, 'rota.db'), 'esto no es una base de datos '.repeat(100));
    expect(() => openDatabase(join(folder, 'rota.db'))).toThrow(WrongKeyOrCorruptError);
  });

  it('falla si la carpeta no existe', () => {
    expect(() => openDatabase(join(folder, 'no-existe', 'datos.db'))).toThrow(/directory/);
  });
});

describe('openDatabase con el archivo tomado por otro programa', () => {
  it('espera como máximo el tiempo configurado a que se libere el archivo', () => {
    const db = open('datos.db');
    expect(DATABASE_BUSY_TIMEOUT_MS).toBeGreaterThan(0);
    expect(DATABASE_BUSY_TIMEOUT_MS).toBeLessThan(1000);
    expect(db.pragma('busy_timeout', { simple: true })).toBe(DATABASE_BUSY_TIMEOUT_MS);
  });

  it('sin migraciones pendientes se rinde enseguida con el mensaje de archivo bloqueado y no cambia nada', () => {
    const path = join(folder, 'bloqueada.db');
    const locker = new Database(path);
    opened.push(locker);
    locker.exec('BEGIN EXCLUSIVE');

    let openingError: unknown;
    try {
      opened.push(openDatabase(path, []));
    } catch (error) {
      openingError = error;
    }
    expect(describeStartupError(openingError)).toMatch(/otro programa/);
    expect(describeStartupError(openingError)).not.toContain(folder);

    locker.exec('ROLLBACK');
    expect(locker.pragma('journal_mode', { simple: true })).toBe('delete');
    expect(locker.pragma('user_version', { simple: true })).toBe(0);
  });
});
