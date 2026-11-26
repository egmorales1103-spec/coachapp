import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Migration, MigrationError } from '../src/main/db/migrate';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { PremigrationCopyError } from '../src/main/db/premigration-copy';
import { describeStartupError } from '../src/main/db/startup-error';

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
const brokenHalfway: Migration = {
  version: 2,
  description: 'falla a la mitad',
  up: (db) => {
    db.exec('ALTER TABLE nota ADD COLUMN color TEXT');
    db.exec('ESTO NO ES SQL');
  },
};

let folder: string;
let opened: AppDatabase[];

const path = (name = 'datos.db') => join(folder, name);

function open(migrations: readonly Migration[], name = 'datos.db'): AppDatabase {
  const db = openDatabase(path(name), migrations);
  opened.push(db);
  return db;
}

/** Crea una base ya existente en la versión 1 con una nota guardada. */
function seedVersionOne(name = 'datos.db'): void {
  const db = open([createNote], name);
  db.prepare('INSERT INTO nota (texto) VALUES (?)').run('guardada');
  db.close();
}

const copies = () => readdirSync(folder).filter((file) => file.includes('.bak'));
const version = (db: AppDatabase) => db.pragma('user_version', { simple: true });

/** Abre un archivo cualquiera solo para mirarlo. */
function inspect(file: string): AppDatabase {
  const db = new Database(file, { readonly: true });
  opened.push(db);
  return db;
}

function catchError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba un error y no ocurrió');
}

/** Hace que VACUUM INTO falle o produzca algo distinto, sin tocar el resto de la base. */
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

function sqliteError(code: string): Error {
  return Object.assign(new Error('simulado'), { code });
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachapp-'));
  opened = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const db of opened) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('copia previa a migrar: caso normal', () => {
  it('con migraciones pendientes guarda la copia en la versión de origen y recién migra', () => {
    seedVersionOne();
    const db = open([createNote, addColor]);
    expect(version(db)).toBe(2);

    expect(copies()).toHaveLength(1);
    const [copyName] = copies();
    expect(copyName).toMatch(/^datos\.db\.desde-v1-\d{4}-\d{2}-\d{2}\.bak$/);
    const copy = inspect(join(folder, copyName ?? ''));
    expect(version(copy)).toBe(1);
    expect(copy.prepare('SELECT texto FROM nota').pluck().all()).toEqual(['guardada']);
    expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
  });

  it('no deja archivos temporales después de copiar', () => {
    seedVersionOne();
    open([createNote, addColor]);
    expect(readdirSync(folder).filter((file) => file.endsWith('.parcial'))).toEqual([]);
  });

  it('una base nueva (versión 0) no genera copia', () => {
    open([createNote, addColor]);
    expect(copies()).toEqual([]);
  });

  it('una base al día no genera copia ni cambia el archivo', () => {
    open([createNote, addColor]).close();
    const before = readFileSync(path());
    open([createNote, addColor]).close();
    expect(copies()).toEqual([]);
    expect(readFileSync(path()).equals(before)).toBe(true);
  });

  it('abrir dos veces seguidas deja una sola copia', () => {
    seedVersionOne();
    open([createNote, addColor]).close();
    open([createNote, addColor]).close();
    expect(copies()).toHaveLength(1);
  });

  it('copia también lo que aún está en el archivo WAL de otra conexión abierta', () => {
    const first = open([createNote]);
    first.prepare('INSERT INTO nota (texto) VALUES (?)').run('solo en el WAL');
    open([createNote, addColor]);

    const [copyName] = copies();
    const copy = inspect(join(folder, copyName ?? ''));
    expect(copy.prepare('SELECT texto FROM nota').pluck().all()).toEqual(['solo en el WAL']);
  });
});

describe('copia previa a migrar: vuelta atrás', () => {
  it('si la migración falla, la base sigue en la versión de origen y la copia tiene los datos de antes', () => {
    seedVersionOne();
    const error = catchError(() => open([createNote, brokenHalfway]));
    expect(error).toBeInstanceOf(MigrationError);

    // La base no avanzó.
    const original = open([createNote]);
    expect(version(original)).toBe(1);
    expect(original.prepare('SELECT texto FROM nota').pluck().all()).toEqual(['guardada']);
    // La copia sigue ahí, utilizable e idéntica en datos.
    expect(copies()).toHaveLength(1);
    const copy = inspect(join(folder, copies()[0] ?? ''));
    expect(version(copy)).toBe(1);
    expect(copy.prepare('SELECT texto FROM nota').pluck().all()).toEqual(['guardada']);
    expect(copy.pragma('table_info(nota)')).toHaveLength(1);
  });

  it('el mensaje menciona la copia sin mostrar la ruta', () => {
    seedVersionOne();
    const message = describeStartupError(catchError(() => open([createNote, brokenHalfway])));
    expect(message).toMatch(/versión 2.*se deshizo/);
    expect(message).toMatch(/copia de seguridad/);
    expect(message).not.toContain(folder);
    expect(message).not.toContain('.bak');
  });

  it('reintentar tras el fallo no pisa la copia anterior', () => {
    seedVersionOne();
    catchError(() => open([createNote, brokenHalfway]));
    const [firstName] = copies();
    const firstBytes = readFileSync(join(folder, firstName ?? ''));

    catchError(() => open([createNote, brokenHalfway]));
    expect(copies()).toHaveLength(2);
    expect(readFileSync(join(folder, firstName ?? '')).equals(firstBytes)).toBe(true);
  });
});

describe('copia previa a migrar: dato inválido', () => {
  it('con una copia vacía no migra, avisa y no deja la copia', () => {
    seedVersionOne();
    replaceVacuum((target) => writeFileSync(target, ''));

    const error = catchError(() => open([createNote, addColor]));
    expect(error).toBeInstanceOf(PremigrationCopyError);
    expect((error as PremigrationCopyError).kind).toBe('copy-invalid');
    expect(describeStartupError(error)).toMatch(/no pasó la comprobación.*no se cambió nada/);
    expect(copies()).toEqual([]);
    expect(readdirSync(folder).filter((file) => file.endsWith('.parcial'))).toEqual([]);

    vi.restoreAllMocks();
    expect(version(open([createNote]))).toBe(1);
  });

  it('con una copia dañada o truncada no migra', () => {
    seedVersionOne();
    replaceVacuum((target) => writeFileSync(target, 'esto no es una base de datos'.repeat(40)));

    const error = catchError(() => open([createNote, addColor]));
    expect((error as PremigrationCopyError).kind).toBe('copy-invalid');
    expect(describeStartupError(error)).not.toContain(folder);
    expect(copies()).toEqual([]);

    vi.restoreAllMocks();
    expect(version(open([createNote]))).toBe(1);
  });

  it('con una base de versión futura no copia ni toca nada', () => {
    const future = new Database(path('futura.db'));
    future.pragma('user_version = 7');
    future.close();
    const before = readFileSync(path('futura.db'));

    const error = catchError(() => open([createNote], 'futura.db'));
    expect((error as MigrationError).kind).toBe('newer-database');
    expect(copies()).toEqual([]);
    expect(readFileSync(path('futura.db')).equals(before)).toBe(true);
  });

  it('con numeración inválida no copia', () => {
    seedVersionOne();
    const error = catchError(() => open([createNote, { ...addColor, version: 3 }]));
    expect((error as MigrationError).kind).toBe('invalid-list');
    expect(copies()).toEqual([]);
  });

  it('con una versión negativa no copia ni toca nada', () => {
    const negative = new Database(path('negativa.db'));
    negative.pragma('user_version = -1');
    negative.close();

    const error = catchError(() => open([createNote, addColor], 'negativa.db'));
    expect((error as MigrationError).kind).toBe('invalid-database');
    expect(copies()).toEqual([]);
  });
});

describe('copia previa a migrar: disco y archivo con problemas', () => {
  it.each([
    ['disco lleno', 'SQLITE_FULL'],
    ['carpeta de solo lectura', 'SQLITE_READONLY'],
    ['error de entrada/salida', 'SQLITE_IOERR'],
  ])('con %s no migra, no cambia el original y no revela la ruta', (_name, code) => {
    seedVersionOne();
    const before = readFileSync(path());
    replaceVacuum(() => {
      throw sqliteError(code);
    });

    const error = catchError(() => open([createNote, addColor]));
    expect((error as PremigrationCopyError).kind).toBe('copy-failed');
    const message = describeStartupError(error);
    expect(message).toMatch(/copia de seguridad.*no se cambió nada/);
    expect(message).not.toContain(folder);
    expect(copies()).toEqual([]);
    expect(readFileSync(path()).equals(before)).toBe(true);

    vi.restoreAllMocks();
    expect(version(open([createNote]))).toBe(1);
  });

  it('con el archivo bloqueado por otra conexión no migra y no cambia nada', () => {
    // Base creada a mano, sin WAL: en WAL un bloqueo exclusivo no impide leer y la copia sí se haría.
    const locker = new Database(path());
    opened.push(locker);
    createNote.up(locker);
    locker.pragma('user_version = 1');
    locker.exec('BEGIN EXCLUSIVE');

    const error = catchError(() => open([createNote, addColor]));
    expect(describeStartupError(error)).toMatch(/no se cambió nada|no se modificó/);
    expect(describeStartupError(error)).not.toContain(folder);
    expect(copies()).toEqual([]);

    locker.exec('ROLLBACK');
    expect(version(locker)).toBe(1);
    // better-sqlite3 espera 5 s a que se libere el archivo antes de rendirse.
  }, 15_000);

  it('si el nombre de la copia ya existe, no lo pisa y usa otro', () => {
    seedVersionOne();
    const date = new Date();
    const stamp = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const existing = path(`datos.db.desde-v1-${stamp}.bak`);
    writeFileSync(existing, 'copia anterior distinta');

    open([createNote, addColor]);

    expect(readFileSync(existing, 'utf8')).toBe('copia anterior distinta');
    expect(copies()).toHaveLength(2);
  });
});
