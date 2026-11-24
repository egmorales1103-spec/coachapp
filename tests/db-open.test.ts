import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type AppDatabase, getSqliteVersion, openDatabase } from '../src/main/db/open';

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
    expect(() => openDatabase(join(folder, 'rota.db'))).toThrow(/not a database/);
  });

  it('falla si la carpeta no existe', () => {
    expect(() => openDatabase(join(folder, 'no-existe', 'datos.db'))).toThrow(/directory/);
  });
});
