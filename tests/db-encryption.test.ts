import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  type DatabaseKey,
  InvalidDatabaseKeyError,
  parseDatabaseKey,
  toRawKeyPragma,
  WrongKeyOrCorruptError,
} from '../src/main/db/database-key';
import type { MigrationError } from '../src/main/db/migrate';
import { MIGRATIONS } from '../src/main/db/migrations';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { describeStartupError } from '../src/main/db/startup-error';

const INVENTED_NAME = 'Zulema Pruebalandia';

let folder: string;
let opened: AppDatabase[];
let key: DatabaseKey;

function newKey(): DatabaseKey {
  return parseDatabaseKey(randomBytes(32));
}

function openWith(name: string, withKey: DatabaseKey | undefined): AppDatabase {
  const db = openDatabase(join(folder, name), MIGRATIONS, { isDevelopment: true, key: withKey });
  opened.push(db);
  return db;
}

function openWithKey(name: string, withKey: DatabaseKey = key): AppDatabase {
  return openWith(name, withKey);
}

function openPlain(name: string): AppDatabase {
  return openWith(name, undefined);
}

function insertContact(db: AppDatabase, name: string): void {
  db.prepare("INSERT INTO contacts (name, stage, created_on) VALUES (?, 'lead', '2026-12-12')").run(
    name,
  );
}

function contactNames(db: AppDatabase): string[] {
  return db.prepare('SELECT name FROM contacts').pluck().all() as string[];
}

function openRaw(name: string, rawKey?: DatabaseKey): Database.Database {
  const db = new Database(join(folder, name));
  opened.push(db);
  if (rawKey) {
    db.pragma("cipher = 'sqlcipher'");
    db.pragma('legacy = 4');
    db.pragma(toRawKeyPragma(rawKey));
  }
  return db;
}

function catchError(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba un error y no hubo ninguno.');
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachapp-cifrado-'));
  opened = [];
  key = newKey();
});

afterEach(() => {
  for (const db of opened) {
    if (db.open) db.close();
  }
  rmSync(folder, { recursive: true, force: true });
});

describe('base nueva con clave: caso normal', () => {
  it('se crea, se migra hasta la última versión, se escribe y se reabre con la misma clave', () => {
    const db = openWithKey('datos.db');
    expect(db.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length);
    insertContact(db, INVENTED_NAME);
    db.close();

    const reopened = openWithKey('datos.db');
    expect(contactNames(reopened)).toEqual([INVENTED_NAME]);
  });

  it('el archivo no se abre con SQLite sin cifrar y no guarda los textos en claro', () => {
    const db = openWithKey('datos.db');
    insertContact(db, INVENTED_NAME);
    db.close();

    const bytes = readFileSync(join(folder, 'datos.db'));
    expect(bytes.includes(INVENTED_NAME)).toBe(false);
    expect(bytes.subarray(0, 15).toString('latin1')).not.toBe('SQLite format 3');
    const plain = openRaw('datos.db');
    expect(() => plain.prepare('SELECT COUNT(*) FROM sqlite_master').get()).toThrow(
      /not a database/,
    );
  });

  it('con WAL activo, los cambios que están solo en el WAL se leen al reabrir', () => {
    const db = openWithKey('datos.db');
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    insertContact(db, INVENTED_NAME);
    expect(statSync(join(folder, 'datos.db-wal')).size).toBeGreaterThan(0);

    const second = openWithKey('datos.db');
    expect(contactNames(second)).toEqual([INVENTED_NAME]);
  });

  it('VACUUM INTO de una base cifrada da una copia que solo abre con la misma clave', () => {
    const db = openWithKey('datos.db');
    insertContact(db, INVENTED_NAME);
    const copyPath = join(folder, 'copia.db');
    db.prepare('VACUUM INTO ?').run(copyPath);
    db.close();

    expect(readFileSync(copyPath).includes(INVENTED_NAME)).toBe(false);
    const withKey = openRaw('copia.db', key);
    expect(withKey.prepare('SELECT name FROM contacts').pluck().all()).toEqual([INVENTED_NAME]);
    withKey.close();
    expect(() => openRaw('copia.db').prepare('SELECT 1 FROM sqlite_master').get()).toThrow(
      /not a database/,
    );
    expect(() =>
      openRaw('copia.db', newKey()).prepare('SELECT 1 FROM sqlite_master').get(),
    ).toThrow(/not a database/);
  });

  it('una base sin clave se sigue abriendo igual', () => {
    const db = openPlain('datos.db');
    insertContact(db, INVENTED_NAME);
    db.close();
    expect(readFileSync(join(folder, 'datos.db')).subarray(0, 15).toString('latin1')).toBe(
      'SQLite format 3',
    );
    expect(contactNames(openPlain('datos.db'))).toEqual([INVENTED_NAME]);
  });
});

describe('base con clave: dato inválido o faltante', () => {
  function createEncrypted(): { before: Buffer; modifiedAt: number } {
    const db = openWithKey('datos.db');
    insertContact(db, INVENTED_NAME);
    db.close();
    const path = join(folder, 'datos.db');
    return { before: readFileSync(path), modifiedAt: statSync(path).mtimeMs };
  }

  it('una clave incorrecta da wrong-key-or-corrupt y no modifica el archivo', () => {
    const { before, modifiedAt } = createEncrypted();
    const nearlyEqual = Uint8Array.from(key);
    nearlyEqual[31] = (nearlyEqual[31] ?? 0) ^ 1;

    const error = catchError(() => openWithKey('datos.db', parseDatabaseKey(nearlyEqual)));
    expect(error).toBeInstanceOf(WrongKeyOrCorruptError);
    expect((error as WrongKeyOrCorruptError).kind).toBe('wrong-key-or-corrupt');
    const path = join(folder, 'datos.db');
    expect(readFileSync(path).equals(before)).toBe(true);
    expect(statSync(path).mtimeMs).toBe(modifiedAt);
    expect(readdirSync(folder)).toEqual(['datos.db']);
  });

  it('una base cifrada abierta sin clave da el error crudo de SQLite y no se modifica', () => {
    const { before, modifiedAt } = createEncrypted();
    const error = catchError(() => openPlain('datos.db'));
    expect(error).not.toBeInstanceOf(WrongKeyOrCorruptError);
    expect((error as Error).message).toMatch(/not a database/);
    expect(describeStartupError(error)).toMatch(/No se pudo abrir el archivo de datos/);
    const path = join(folder, 'datos.db');
    expect(readFileSync(path).equals(before)).toBe(true);
    expect(statSync(path).mtimeMs).toBe(modifiedAt);
  });

  it('el mensaje está en español y no lleva la ruta ni la clave', () => {
    createEncrypted();
    const error = catchError(() => openWithKey('datos.db', newKey()));
    const message = describeStartupError(error);
    expect(message).toMatch(/clave no corresponde/);
    expect(message).not.toContain(folder);
    const keyHex = Buffer.from(key).toString('hex');
    expect(message).not.toContain(keyHex);
    expect(String((error as Error).stack)).not.toContain(keyHex);
  });

  it.each([
    ['vacía', new Uint8Array(0)],
    ['de 31 bytes', new Uint8Array(31)],
    ['de 33 bytes', new Uint8Array(33)],
    ['de texto', 'a'.repeat(32)],
    ['nula', null],
    ['un número', 32],
  ])('una clave %s se rechaza antes de tocar el archivo', (_label, badKey) => {
    const path = join(folder, 'nueva.db');
    const error = catchError(() =>
      openDatabase(path, MIGRATIONS, {
        isDevelopment: true,
        key: badKey as unknown as DatabaseKey,
      }),
    );
    expect(error).toBeInstanceOf(InvalidDatabaseKeyError);
    expect(readdirSync(folder)).toEqual([]);
  });

  it('un archivo que no es una base se rechaza sin cambiarlo: error crudo sin clave y wrong-key-or-corrupt con clave', () => {
    const path = join(folder, 'rota.db');
    writeFileSync(path, 'esto no es una base de datos '.repeat(100));
    const before = readFileSync(path);
    expect((catchError(() => openPlain('rota.db')) as Error).message).toMatch(/not a database/);
    expect(catchError(() => openWithKey('rota.db'))).toBeInstanceOf(WrongKeyOrCorruptError);
    expect(readFileSync(path).equals(before)).toBe(true);
  });

  it('una base de una versión más nueva que la app se rechaza con y sin clave sin tocarla', () => {
    const futureWithKey = openRaw('futura-cifrada.db', key);
    futureWithKey.pragma(`user_version = ${MIGRATIONS.length + 5}`);
    futureWithKey.close();
    const futurePlain = openRaw('futura.db');
    futurePlain.pragma(`user_version = ${MIGRATIONS.length + 5}`);
    futurePlain.close();
    const beforeEncrypted = readFileSync(join(folder, 'futura-cifrada.db'));
    const beforePlain = readFileSync(join(folder, 'futura.db'));

    const encryptedError = catchError(() => openWithKey('futura-cifrada.db'));
    const plainError = catchError(() => openPlain('futura.db'));
    expect((encryptedError as MigrationError).kind).toBe('newer-database');
    expect((plainError as MigrationError).kind).toBe('newer-database');
    expect(readFileSync(join(folder, 'futura-cifrada.db')).equals(beforeEncrypted)).toBe(true);
    expect(readFileSync(join(folder, 'futura.db')).equals(beforePlain)).toBe(true);
  });
});

describe('base con clave: servicio externo caído', () => {
  it.each([
    ['sin clave', undefined],
    ['con clave', 'key' as const],
  ])(
    'un archivo bloqueado por otro programa (%s) se rinde con el mensaje de siempre',
    (_label, mode) => {
      const lockKey = mode === 'key' ? key : undefined;
      const name = 'bloqueada.db';
      const locker = openRaw(name, lockKey);
      locker.exec('BEGIN EXCLUSIVE');

      const error = catchError(() =>
        openDatabase(join(folder, name), [], { isDevelopment: true, key: lockKey }),
      );
      expect(describeStartupError(error)).toMatch(/otro programa/);
      expect(describeStartupError(error)).not.toContain(folder);
      locker.exec('ROLLBACK');
    },
  );

  it('una carpeta que no existe da el error de siempre y no deja archivos', () => {
    const missing = join(folder, 'no-existe', 'datos.db');
    expect(() => openDatabase(missing, MIGRATIONS, { isDevelopment: true, key })).toThrow(
      /directory/,
    );
    expect(readdirSync(folder)).toEqual([]);
  });
});

describe('el binario nativo no carga', () => {
  it.each([
    ['MODULE_NOT_FOUND', "Cannot find module 'C:\\Users\\coach\\app\\better_sqlite3.node'"],
    [
      'ERR_DLOPEN_FAILED',
      'C:\\Users\\coach\\app\\better_sqlite3.node is not a valid Win32 application',
    ],
  ])('%s da el mensaje de no se pudo abrir, sin rutas', (code, message) => {
    const error = Object.assign(new Error(message), { code });
    const described = describeStartupError(error);
    expect(described).toMatch(/No se pudo abrir el archivo de datos/);
    expect(described).not.toContain('coach');
    expect(described).not.toContain('.node');
  });
});

describe('claves', () => {
  it('acepta exactamente 32 bytes', () => {
    expect(parseDatabaseKey(randomBytes(32)).byteLength).toBe(32);
    expect(() => parseDatabaseKey(randomBytes(16))).toThrow(InvalidDatabaseKeyError);
  });

  it('el error de clave inválida no incluye el valor recibido', () => {
    const secretLooking = Buffer.from('clave-que-no-debe-aparecer');
    const error = catchError(() => parseDatabaseKey(secretLooking));
    expect((error as Error).message).not.toContain('clave-que-no-debe-aparecer');
  });
});
