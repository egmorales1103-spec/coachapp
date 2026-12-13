import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type DatabaseKey, parseDatabaseKey, toRawKeyPragma } from '../src/main/db/database-key';
import {
  exportToEncryptedFile,
  fingerprintOf,
  openEncryptedReadOnly,
} from '../src/main/db/encrypted-export';
import { isPlainSqliteFile } from '../src/main/db/file-header';

const INVENTED_NAME = 'Zulema Pruebalandia';
const keyFilledWith = (byte: number): DatabaseKey =>
  parseDatabaseKey(new Uint8Array(32).fill(byte));
const FIRST_KEY = keyFilledWith(7);
const SECOND_KEY = keyFilledWith(9);

let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachapp-exportar-'));
});

afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

function createDatabase(name: string, key: DatabaseKey | null, rows = 3): string {
  const path = join(folder, name);
  const db = new Database(path);
  if (key !== null) {
    db.pragma("cipher = 'sqlcipher'");
    db.pragma('legacy = 4');
    db.pragma(toRawKeyPragma(key));
  }
  db.exec('CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT NOT NULL)');
  db.exec('CREATE TABLE empty_table (id INTEGER PRIMARY KEY)');
  const insert = db.prepare('INSERT INTO people (name) VALUES (?)');
  for (let index = 0; index < rows; index += 1) insert.run(`${INVENTED_NAME} ${index}`);
  db.pragma('user_version = 4');
  db.close();
  return path;
}

function opensWith(path: string, key: DatabaseKey | null): boolean {
  const db = new Database(path, { readonly: true });
  try {
    if (key !== null) {
      db.pragma("cipher = 'sqlcipher'");
      db.pragma('legacy = 4');
      db.pragma(toRawKeyPragma(key));
    }
    db.prepare('SELECT COUNT(*) FROM sqlite_master').pluck().get();
    return true;
  } catch {
    return false;
  } finally {
    db.close();
  }
}

describe('exporting a plain database to an encrypted file', () => {
  it('leaves an encrypted copy with the same rows and the source untouched', () => {
    const source = createDatabase('datos.db', null, 5);
    const before = readFileSync(source);
    const target = join(folder, 'datos.db.cifrando');

    exportToEncryptedFile(source, null, target, FIRST_KEY);

    expect(readFileSync(source).equals(before)).toBe(true);
    expect(isPlainSqliteFile(target)).toBe(false);
    expect(readFileSync(target).includes(Buffer.from(INVENTED_NAME))).toBe(false);
    expect(opensWith(target, null)).toBe(false);
    expect(opensWith(target, SECOND_KEY)).toBe(false);
    const opened = openEncryptedReadOnly(target, FIRST_KEY);
    const plain = new Database(source, { readonly: true });
    try {
      expect(fingerprintOf(opened)).toEqual(fingerprintOf(plain));
      expect(fingerprintOf(opened).rowCounts).toEqual({ empty_table: 0, people: 5 });
      expect(fingerprintOf(opened).userVersion).toBe(4);
    } finally {
      opened.close();
      plain.close();
    }
  });

  it('keeps working with an empty table database and with zero rows', () => {
    const source = createDatabase('datos.db', null, 0);
    const target = join(folder, 'destino.db');
    exportToEncryptedFile(source, null, target, FIRST_KEY);
    const opened = openEncryptedReadOnly(target, FIRST_KEY);
    try {
      expect(fingerprintOf(opened).rowCounts).toEqual({ empty_table: 0, people: 0 });
    } finally {
      opened.close();
    }
  });
});

describe('failures while exporting', () => {
  it('fails without touching the source when it does not exist', () => {
    expect(() =>
      exportToEncryptedFile(join(folder, 'no-existe.db'), null, join(folder, 'x.db'), FIRST_KEY),
    ).toThrow();
  });

  it('fails and leaves the source intact when the target already exists', () => {
    const source = createDatabase('datos.db', null);
    const before = readFileSync(source);
    const target = join(folder, 'ya-existe.db');
    writeFileSync(target, 'otro archivo');
    expect(() => exportToEncryptedFile(source, null, target, FIRST_KEY)).toThrow();
    expect(readFileSync(source).equals(before)).toBe(true);
    expect(readFileSync(target, 'utf8')).toBe('otro archivo');
  });

  it('fails when the source key is wrong and writes no target', () => {
    const source = createDatabase('cifrada.db', FIRST_KEY);
    const target = join(folder, 'destino.db');
    expect(() => exportToEncryptedFile(source, SECOND_KEY, target, SECOND_KEY)).toThrow();
    expect(opensWith(source, FIRST_KEY)).toBe(true);
  });
});

describe('re-encrypting an encrypted database with another key (needed by T-46b)', () => {
  it('leaves the target opening only with the new key and the same rows', () => {
    const source = createDatabase('cifrada.db', FIRST_KEY, 4);
    const before = readFileSync(source);
    const target = join(folder, 'recifrada.db');

    exportToEncryptedFile(source, FIRST_KEY, target, SECOND_KEY);

    expect(readFileSync(source).equals(before)).toBe(true);
    expect(opensWith(target, SECOND_KEY)).toBe(true);
    expect(opensWith(target, FIRST_KEY)).toBe(false);
    expect(opensWith(target, null)).toBe(false);
    const recrypted = openEncryptedReadOnly(target, SECOND_KEY);
    const original = openEncryptedReadOnly(source, FIRST_KEY);
    try {
      expect(fingerprintOf(recrypted)).toEqual(fingerprintOf(original));
      expect(fingerprintOf(recrypted).rowCounts.people).toBe(4);
    } finally {
      recrypted.close();
      original.close();
    }
  });

  it('VACUUM INTO from an encrypted database keeps the source key until the rekey', () => {
    const source = createDatabase('cifrada.db', FIRST_KEY);
    const raw = join(folder, 'solo-vacuum.db');
    const db = openEncryptedReadOnly(source, FIRST_KEY);
    try {
      db.prepare('VACUUM INTO ?').run(raw);
    } finally {
      db.close();
    }
    expect(opensWith(raw, FIRST_KEY)).toBe(true);
    expect(opensWith(raw, SECOND_KEY)).toBe(false);
  });
});
